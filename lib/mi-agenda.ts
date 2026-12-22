import { calendarioDeTrabajo } from "./calendario-trabajo.ts";
import { db } from "./db.ts";
import { HORARIO_BASE, porQueNo, type Bloqueo, type Horario, type Ocupada } from "./horario-citas.ts";
import type { Fechado } from "./agenda-estado.ts";
import { ErrorTarea } from "./tareas.ts";

// La agenda (rediseño del 21-dic-2026): en una sola lista, lo que cada persona tiene con fecha: sus pendientes, sus citas y los pasos y
// entregas de sus trámites y solicitudes. Son datos de la firma: se leen con la conexión dueña filtrando por firma y por empresas visibles.

export type Entrada = Fechado & {
  id: string; clase: "tarea" | "cita" | "trabajo" | "cobro"; titulo: string; empresaId: string | null; cliente: string | null;
  hora: string | null; fin: string | null; personaId: string | null; persona: string | null; creadoPor: string | null; creador: string | null;
  contacto: string | null; telefono: string | null; detalle: string | null; comentario: string | null; enlace: string | null;
  tipo: string; estadoBase: string; lugar: string | null; recordatorio: string | null; descartada: boolean;
};

const vacia = { hecha: null, enEspera: false, empresaId: null, cliente: null, hora: null, fin: null, personaId: null, persona: null, creadoPor: null,
  creador: null, contacto: null, telefono: null, detalle: null, comentario: null, enlace: null, lugar: null, recordatorio: null, descartada: false };

// `persona` null = todo el equipo (Calendario general). Lo hecho se trae solo entre `desde` y `hasta`.
export async function entradasDeAgenda(q: { firmaId: string; persona: string | null; empresas: string[]; desde: string; hasta: string }): Promise<Entrada[]> {
  const { firmaId, persona, empresas, desde, hasta } = q;
  const sql = db();
  const [tareas, citas, trabajo] = await Promise.all([
    sql<(Omit<Entrada, "clase" | "enEspera" | "fin" | "lugar" | "recordatorio" | "estadoBase"> & { estado: string; solicitud_id: string | null })[]>`
      SELECT t.id, t.titulo, t.tipo, t.estado, t.solicitud_id, t.descartada, to_char(t.desde, 'YYYY-MM-DD') AS desde, to_char(t.hasta, 'YYYY-MM-DD') AS hasta,
             to_char(t.hecha_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS hecha, to_char(t.hora, 'HH24:MI') AS hora,
             t.empresa_id AS "empresaId", e.nombre AS cliente, t.responsable_id AS "personaId", r.nombre AS persona, t.creado_por AS "creadoPor",
             c.nombre AS creador, t.contacto_nombre AS contacto, t.contacto_telefono AS telefono, t.detalle, t.comentario, t.enlace
        FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios r ON r.id = t.responsable_id LEFT JOIN usuarios c ON c.id = t.creado_por
       WHERE t.firma_id = ${firmaId} AND NOT t.cancelada AND (${persona}::uuid IS NULL OR t.responsable_id = ${persona}::uuid)
         AND (t.tipo <> 'cronograma' OR t.desde <= ${hasta}::date)
         AND (t.estado <> 'hecha' OR (t.hecha_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${desde}::date AND ${hasta}::date)
         AND t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta)`,
    sql<{ id: string; fecha: string; hora: string; fin: string; titulo: string; cliente: string; empresa_id: string; estado: string; lugar: string | null; modalidad: string;
          asistentes: string[]; nombres: string | null; creado_por: string; creador: string | null; contacto: string | null; telefono: string | null; notas: string | null; recordatorio: string | null }[]>`
      SELECT c.id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora, 'HH24:MI') AS hora,
             to_char(c.hora + make_interval(mins => c.duracion_min), 'HH24:MI') AS fin, c.titulo, e.nombre AS cliente, c.empresa_id, c.estado, c.lugar, c.modalidad,
             c.asistentes::text[] AS asistentes, (SELECT string_agg(u.nombre, ', ') FROM usuarios u WHERE u.id = ANY (c.asistentes)) AS nombres,
             c.creado_por, p.nombre AS creador, c.contacto_nombre AS contacto, c.contacto_telefono AS telefono, c.notas,
             to_char(c.recordatorio_enviado AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI') AS recordatorio
        FROM citas c JOIN empresas e ON e.id = c.empresa_id LEFT JOIN usuarios p ON p.id = c.creado_por
       WHERE c.empresa_id = ANY (${empresas}::uuid[]) AND c.estado <> 'cancelada'
         AND (c.estado = 'programada' OR c.fecha BETWEEN ${desde}::date AND ${hasta}::date)
         AND (${persona}::uuid IS NULL OR ${persona}::uuid = ANY (c.asistentes) OR (cardinality(c.asistentes) = 0 AND c.creado_por = ${persona}::uuid))`,
    calendarioDeTrabajo(firmaId, empresas, persona),
  ]);
  // Una solicitud con su pendiente abierto no sale dos veces.
  const conTarea = new Set(tareas.filter((t) => !t.hecha && t.solicitud_id).map((t) => `s${t.solicitud_id}`));
  return [
    ...tareas.map(({ estado, solicitud_id: _s, ...t }): Entrada => ({ ...t, clase: "tarea", estadoBase: estado, enEspera: estado === "en_espera",
      hecha: estado === "hecha" ? t.hecha : null, fin: null, lugar: null, recordatorio: null })),
    ...citas.map((c): Entrada => ({ ...vacia, id: c.id, clase: "cita", tipo: "cita", estadoBase: c.estado, titulo: c.titulo, desde: c.fecha, hasta: c.fecha,
      hecha: c.estado === "realizada" ? c.fecha : null, hora: c.hora, fin: c.fin, empresaId: c.empresa_id, cliente: c.cliente,
      personaId: c.asistentes[0] ?? null, persona: c.nombres, creadoPor: c.creado_por, creador: c.creador, contacto: c.contacto, telefono: c.telefono,
      detalle: c.notas, lugar: [MODALIDAD_CITA[c.modalidad], c.lugar].filter(Boolean).join(" · "), recordatorio: c.recordatorio })),
    ...trabajo.filter((e) => !conTarea.has(e.clave)).map((e): Entrada => ({ ...vacia, id: e.clave, clase: "trabajo", tipo: e.que, estadoBase: "pendiente",
      titulo: `${e.que}: ${e.titulo}`, desde: e.fecha, hasta: e.fecha, cliente: e.cliente, persona: e.responsable, enlace: e.enlace })),
  ].sort((a, b) => a.hasta.localeCompare(b.hasta) || (a.hora ?? "99").localeCompare(b.hora ?? "99") || a.titulo.localeCompare(b.titulo));
}

export const MODALIDAD_CITA: Record<string, string> = { presencial: "En la oficina", visita: "Visita", virtual: "Virtual", llamada: "Llamada" };

// ───── Historial de cada pendiente ─────

export type Suceso = { tareaId: string; creado: Date; quien: string | null; que: string; comentario: string | null; de: string | null; a: string | null };

export async function historialDe(firmaId: string, ids: string[]): Promise<Map<string, Suceso[]>> {
  const filas = ids.length ? await db()<Suceso[]>`
    SELECT m.tarea_id AS "tareaId", m.creado, u.nombre AS quien, m.que, m.comentario,
           to_char(m.hasta_antes, 'YYYY-MM-DD') AS de, to_char(m.hasta, 'YYYY-MM-DD') AS a
      FROM tarea_movimientos m LEFT JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.firma_id = ${firmaId} AND m.tarea_id = ANY (${ids}::uuid[])
    UNION ALL
    SELECT a.tarea_id, a.creado, u.nombre, 'archivo', a.nombre, NULL, NULL
      FROM adjuntos_agenda a LEFT JOIN usuarios u ON u.id = a.usuario_id
     WHERE a.firma_id = ${firmaId} AND a.tarea_id = ANY (${ids}::uuid[])
    UNION ALL
    SELECT t.id, t.creado, u.nombre, 'creada', NULL, NULL, NULL
      FROM tareas t LEFT JOIN usuarios u ON u.id = t.creado_por
     WHERE t.firma_id = ${firmaId} AND t.id = ANY (${ids}::uuid[])
     ORDER BY 2` : [];
  const mapa = new Map<string, Suceso[]>();
  for (const f of filas) mapa.set(f.tareaId, [...(mapa.get(f.tareaId) ?? []), f]);
  return mapa;
}

// Lo que se pasó a otra fecha: en el día viejo queda «Reprogramado para el…».
export const reprogramados = (firmaId: string, persona: string, desde: string, hasta: string) => db()<{ id: string; de: string; a: string; titulo: string; cliente: string | null }[]>`
  SELECT m.id, to_char(m.hasta_antes, 'YYYY-MM-DD') AS de, to_char(m.hasta, 'YYYY-MM-DD') AS a, t.titulo, e.nombre AS cliente
    FROM tarea_movimientos m JOIN tareas t ON t.id = m.tarea_id LEFT JOIN empresas e ON e.id = t.empresa_id
   WHERE m.firma_id = ${firmaId} AND m.que = 'movida' AND t.responsable_id = ${persona} AND NOT t.cancelada
     AND m.hasta_antes BETWEEN ${desde}::date AND ${hasta}::date
   ORDER BY m.creado`;

// Lo que la persona le asignó a otra y sigue sin hacer.
export const loQueAsigne = (firmaId: string, personaId: string) => db()<{ id: string; fecha: string; titulo: string; para: string; para_id: string; estado: string }[]>`
  SELECT t.id, to_char(t.hasta, 'YYYY-MM-DD') AS fecha, t.titulo, u.nombre AS para, t.responsable_id AS para_id, t.estado
    FROM tareas t JOIN usuarios u ON u.id = t.responsable_id
   WHERE t.firma_id = ${firmaId} AND t.creado_por = ${personaId} AND t.responsable_id <> ${personaId} AND t.estado <> 'hecha' AND t.tipo <> 'cronograma'
   ORDER BY t.hasta, t.creado`;

// ───── Horario de citas ─────

export type HorarioFirma = { persona: { id: string; nombre: string } | null; dias: Horario; bloqueos: (Bloqueo & { id: string })[] };

export async function horarioDe(firmaId: string): Promise<HorarioFirma> {
  const sql = db();
  const [[persona], dias, bloqueos] = await Promise.all([
    sql<{ id: string; nombre: string }[]>`SELECT u.id, u.nombre FROM firmas f JOIN usuarios u ON u.id = f.citas_de WHERE f.id = ${firmaId}`,
    sql<{ dia: number; desde: string; hasta: string }[]>`SELECT dia, to_char(desde, 'HH24:MI') AS desde, to_char(hasta, 'HH24:MI') AS hasta FROM horario_citas WHERE firma_id = ${firmaId}`,
    sql<(Bloqueo & { id: string })[]>`SELECT id, to_char(desde, 'YYYY-MM-DD') AS desde, to_char(hasta, 'YYYY-MM-DD') AS hasta, motivo
                                        FROM citas_no_disponible WHERE firma_id = ${firmaId} AND hasta >= current_date - 1 ORDER BY desde`,
  ]);
  return { persona: persona ?? null, dias: dias.length ? Object.fromEntries(dias.map((d) => [d.dia, { desde: d.desde, hasta: d.hasta }])) : HORARIO_BASE, bloqueos: [...bloqueos] };
}

// Las citas ya puestas a una persona ese día (solo las horas: quien agenda no ve el detalle).
export const ocupadas = (firmaId: string, personaId: string, fecha: string, menos: string | null = null) => db()<Ocupada[]>`
  SELECT to_char(c.hora, 'HH24:MI') AS hora, c.duracion_min AS duracion FROM citas c JOIN empresas e ON e.id = c.empresa_id
   WHERE e.firma_id = ${firmaId} AND c.fecha = ${fecha} AND c.estado = 'programada' AND ${personaId}::uuid = ANY (c.asistentes)
     AND (${menos}::uuid IS NULL OR c.id <> ${menos}::uuid)`;

// El horario solo rige para las citas de la persona elegida en «Horario de citas».
export async function revisarHorario(firmaId: string, d: { asistentes: string[]; fecha: string; hora: string; duracion: number; citaId?: string }) {
  const h = await horarioDe(firmaId);
  if (!h.persona || !d.asistentes.includes(h.persona.id)) return;
  const no = porQueNo(h.dias, d.fecha, d.hora, d.duracion, await ocupadas(firmaId, h.persona.id, d.fecha, d.citaId ?? null), h.bloqueos);
  if (no) throw new ErrorTarea(no);
}
