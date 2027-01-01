import { antesDelArranque } from "./arranque.ts";
import type { Tx } from "./db";
import { hoyISO } from "./montos.ts";

// Bloque 3, entrega 3b: el cronograma operativo de la firma (Documento maestro, sección 9). Cada plantilla genera sus tareas del
// mes al abrir la pantalla (como los trabajos recurrentes de Karbon y TaxDome); las de un cliente, al hacerse, van a su bitácora.
// Son de la firma, no de un cliente: se leen con la conexión de la firma y siempre filtradas por firma_id.

export const ALCANCES: Record<string, string> = {
  firma: "Una para la firma", todos: "Una por cliente activo", tss: "Una por cliente con TSS", iguala: "Una por cliente con iguala", cliente: "Un cliente en particular",
};
export const CATEGORIAS_TAREA: Record<string, string> = { igualas: "Igualas", facturas: "Facturas del mes", impuestos: "Impuestos", otras: "Otras" };
// Dónde se ven las tareas (rediseño R2): las de igualas y cobros, en Contabilidad Empire; las demás, en la Firma.
export type SeccionTarea = "firma" | "empire";
export const SECCIONES_TAREA: Record<SeccionTarea, string> = { firma: "Firma (trabajo a los clientes)", empire: "Contabilidad Empire (igualas y cobros)" };
export const DIAS_SEMANA = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];

export type Plantilla = {
  id: string; orden: number; titulo: string; dia_desde: number | null; dia_hasta: number | null; dia_semana: number | null; alcance: string; activa: boolean; seccion: SeccionTarea;
  responsable_id: string | null; responsable: string | null; // «Responsable de» (rediseño por menú, entrega D)
  empresa_id: string | null; cliente: string | null; detalle: string | null; categoria: string; desde_fecha: string | null;
};

const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// Las fechas de una plantilla en un mes (AAAA-MM): un rango (desde, hasta) o, si es semanal, un día por semana.
export function fechasDe(p: Pick<Plantilla, "dia_desde" | "dia_hasta" | "dia_semana">, mes: string): { desde: string; hasta: string; periodo: string }[] {
  const a = Number(mes.slice(0, 4)), m = Number(mes.slice(5, 7));
  const fin = ultimoDia(a, m);
  if (p.dia_semana) {
    const fechas = [];
    for (let d = 1; d <= fin; d++) {
      const dow = new Date(Date.UTC(a, m - 1, d)).getUTCDay() || 7; // 1 = lunes … 7 = domingo
      if (dow === p.dia_semana) fechas.push({ desde: iso(a, m, d), hasta: iso(a, m, d), periodo: iso(a, m, d) });
    }
    return fechas;
  }
  return [{ desde: iso(a, m, Math.min(p.dia_desde!, fin)), hasta: iso(a, m, Math.min(p.dia_hasta!, fin)), periodo: mes }];
}

export const listarPlantillas = (tx: Tx, firmaId: string, seccion: SeccionTarea | null = null) => tx<Plantilla[]>`
  SELECT p.id, p.orden, p.titulo, p.dia_desde, p.dia_hasta, p.dia_semana, p.alcance, p.activa, p.seccion, p.responsable_id, u.nombre AS responsable,
         p.empresa_id, e.nombre AS cliente, p.detalle, p.categoria, to_char(p.desde_fecha, 'YYYY-MM-DD') AS desde_fecha
    FROM plantillas_tarea p LEFT JOIN usuarios u ON u.id = p.responsable_id LEFT JOIN empresas e ON e.id = p.empresa_id
   WHERE p.firma_id = ${firmaId} AND (${seccion}::text IS NULL OR p.seccion = ${seccion}) ORDER BY p.orden, p.titulo`;

// Crea las tareas del mes que falten (no repite: una por plantilla, cliente y período). Cada una le cae a quien es responsable de ese renglón;
// sin nadie, las de un cliente van a quien es responsable del cliente. Devuelve cuántas creó.
export async function generarTareas(tx: Tx, firmaId: string, mes: string): Promise<number> {
  const plantillas = (await listarPlantillas(tx, firmaId)).filter((p) => p.activa);
  if (!plantillas.length) return 0;
  // No se crean las tareas que terminaban antes de la fecha de arranque de la firma.
  const [firma] = await tx<{ arranque: string | null }[]>`SELECT to_char(fecha_arranque, 'YYYY-MM-DD') AS arranque FROM firmas WHERE id = ${firmaId}`;
  const equipo = new Set((await tx<{ usuario_id: string }[]>`SELECT usuario_id FROM miembros_firma WHERE firma_id = ${firmaId}`).map((m) => m.usuario_id));
  const delEquipo = (id: string | null | undefined) => (id && equipo.has(id) ? id : null);
  const clientes = await tx<{ id: string; tiene_tss: boolean | null; tipo_cliente: string | null; responsable_id: string | null }[]>`
    SELECT e.id, e.tiene_tss, e.tipo_cliente, e.responsable_id FROM empresas e JOIN firmas f ON f.id = e.firma_id
     WHERE e.firma_id = ${firmaId} AND e.activa AND NOT e.contabilidad_propia
       AND e.estado_cliente NOT IN ('retirado', 'prospecto')`;
  let creadas = 0;
  for (const p of plantillas) {
    const para = p.alcance === "firma" ? [null]
      : clientes.filter((c) => p.alcance === "todos" || (p.alcance === "cliente" && c.id === p.empresa_id) || (p.alcance === "tss" && c.tiene_tss) || (p.alcance === "iguala" && c.tipo_cliente === "iguala")).map((c) => c.id);
    for (const f of fechasDe(p, mes).filter((x) => !antesDelArranque(x.hasta, firma?.arranque ?? null) && (!p.desde_fecha || x.hasta >= p.desde_fecha))) {
      for (const empresaId of para) {
        const responsable = delEquipo(p.responsable_id) ?? delEquipo(clientes.find((c) => c.id === empresaId)?.responsable_id);
        const r = await tx`
          INSERT INTO tareas (firma_id, plantilla_id, empresa_id, titulo, desde, hasta, periodo, responsable_id)
          VALUES (${firmaId}, ${p.id}, ${empresaId}, ${p.titulo}, ${f.desde}, ${f.hasta}, ${f.periodo}, ${responsable})
          ON CONFLICT (plantilla_id, COALESCE(empresa_id, '00000000-0000-0000-0000-000000000000'::uuid), periodo) WHERE plantilla_id IS NOT NULL DO NOTHING`;
        creadas += r.count;
      }
    }
  }
  return creadas;
}

export type Tarea = {
  id: string; titulo: string; desde: string; hasta: string; estado: string; empresa_id: string | null; cliente: string | null;
  responsable_id: string | null; responsable: string | null; hecha_por: string | null; hecha_en: Date | null;
  tipo: string; hora: string | null; creado_por: string | null; tramite_id: string | null; solicitud_id?: string | null;
};

// Tareas del mes (rediseño, entrega 8): solo las fijas que salen del cronograma; lo del día a día va en la agenda.
export type TareaFija = Tarea & { plantilla_id: string | null; detalle: string | null; categoria: string };

// Las del mes. Con «arrastrar», además, las que quedaron sin hacer de meses anteriores.
export const tareasDelMes = (tx: Tx, firmaId: string, mes: string, seccion: SeccionTarea, arrastrar = false) => tx<TareaFija[]>`
  SELECT t.id, t.titulo, to_char(t.desde, 'YYYY-MM-DD') AS desde, to_char(t.hasta, 'YYYY-MM-DD') AS hasta, t.estado, t.empresa_id,
         e.nombre AS cliente, t.responsable_id, r.nombre AS responsable, h.nombre AS hecha_por, t.hecha_en,
         t.tipo, to_char(t.hora, 'HH24:MI') AS hora, t.creado_por, t.tramite_id, t.plantilla_id, p.detalle,
         CASE WHEN t.obligacion IS NOT NULL THEN 'impuestos' ELSE COALESCE(p.categoria, 'otras') END AS categoria
    FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios r ON r.id = t.responsable_id LEFT JOIN usuarios h ON h.id = t.hecha_por
    LEFT JOIN plantillas_tarea p ON p.id = t.plantilla_id
   WHERE t.firma_id = ${firmaId} AND t.tipo = 'cronograma' AND NOT t.cancelada
     AND (to_char(t.desde, 'YYYY-MM') = ${mes} OR (${arrastrar} AND t.estado <> 'hecha' AND to_char(t.desde, 'YYYY-MM') < ${mes}))
     AND t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta)
     AND COALESCE(p.seccion, 'firma') = ${seccion}
   ORDER BY t.hasta, t.desde, t.titulo, e.nombre NULLS FIRST`;

export const CUADROS_TAREA = {
  atrasadas: "Atrasadas", hoy: "Para hoy", semana: "Esta semana", proceso: "En proceso", hechas: "Hechas", nadie: "Sin responsable",
} as const;
export type CuadroTarea = keyof typeof CUADROS_TAREA;

const masDias = (f: string, n: number) => new Date(Date.parse(`${f}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

export function enCuadro(t: Pick<Tarea, "desde" | "hasta" | "estado" | "responsable_id">, cuadro: CuadroTarea, hoy: string): boolean {
  const hecha = t.estado === "hecha";
  if (cuadro === "hechas") return hecha;
  if (hecha) return false;
  if (cuadro === "atrasadas") return t.hasta < hoy;
  if (cuadro === "hoy") return t.desde <= hoy && t.hasta >= hoy;
  if (cuadro === "proceso") return t.estado === "en_proceso";
  if (cuadro === "nadie") return !t.responsable_id;
  const lunes = masDias(hoy, -((new Date(`${hoy}T00:00:00Z`).getUTCDay() + 6) % 7));
  return t.desde <= masDias(lunes, 6) && t.hasta >= lunes;
}

// Qué ve cada quien (entrega D): la administradora, todo; las demás personas, lo suyo, lo que no tiene responsable (para que no se quede
// sin hacer) y lo que ellas mismas anotaron.
export const veTarea = (t: Pick<Tarea, "responsable_id" | "creado_por">, usuarioId: string, administrador: boolean) =>
  administrador || !t.responsable_id || t.responsable_id === usuarioId || t.creado_por === usuarioId;

// Cuántas tareas suyas tiene alguien para hoy o atrasadas (para el Inicio de la firma). Sin persona: las de todo el equipo (5c).
export async function misPendientes(tx: Tx, firmaId: string, usuarioId: string | null, hoy: string): Promise<number> {
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT count(*)::int AS n FROM tareas t
     WHERE t.firma_id = ${firmaId} AND (${usuarioId}::uuid IS NULL OR t.responsable_id = ${usuarioId}) AND t.estado <> 'hecha' AND t.desde <= ${hoy}
       AND (t.tipo <> 'cronograma' OR t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta))`;
  return n;
}

export class ErrorTarea extends Error {}

// Asignar algo a alguien, anotar un recordatorio o una nota con fecha. La persona tiene que ser del equipo. «enlace»: de qué pantalla salió.
export async function crearTareaSuelta(tx: Tx, d: {
  firmaId: string; tipo: "asignada" | "recordatorio" | "nota"; titulo: string; fecha: string; hora: string | null; responsableId: string; empresaId: string | null; creadoPor: string;
  enlace?: string | null;
}): Promise<string> {
  const titulo = d.titulo.trim().replace(/\s+/g, " ");
  if (!titulo || titulo.length > 200) throw new ErrorTarea("Escribe qué hay que hacer (hasta 200 letras).");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) || Number.isNaN(Date.parse(`${d.fecha}T00:00:00Z`))) throw new ErrorTarea("Escribe la fecha.");
  if (d.hora !== null && !/^([01]\d|2[0-3]):[0-5]\d$/.test(d.hora)) throw new ErrorTarea("Revisa la hora.");
  const [m] = await tx`SELECT 1 FROM miembros_firma WHERE firma_id = ${d.firmaId} AND usuario_id = ${d.responsableId}`;
  if (!m) throw new ErrorTarea("Elige a alguien del equipo.");
  if (d.empresaId) {
    const [e] = await tx`SELECT 1 FROM empresas WHERE id = ${d.empresaId} AND firma_id = ${d.firmaId}`;
    if (!e) throw new ErrorTarea("Ese cliente no es de la firma.");
  }
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO tareas (firma_id, empresa_id, titulo, desde, hasta, periodo, responsable_id, tipo, hora, creado_por, enlace)
    VALUES (${d.firmaId}, ${d.empresaId}, ${titulo}, ${d.fecha}, ${d.fecha}, ${d.fecha}, ${d.responsableId}, ${d.tipo}, ${d.hora}, ${d.creadoPor}, ${d.enlace ?? null}) RETURNING id`;
  return id;
}

// Los recordatorios de la agenda entre dos fechas.
export const recordatoriosEntre = (tx: Tx, firmaId: string, desde: string, hasta: string) => tx<Tarea[]>`
  SELECT t.id, t.titulo, to_char(t.desde, 'YYYY-MM-DD') AS desde, to_char(t.hasta, 'YYYY-MM-DD') AS hasta, t.estado, t.empresa_id,
         e.nombre AS cliente, t.responsable_id, r.nombre AS responsable, NULL AS hecha_por, t.hecha_en,
         t.tipo, to_char(t.hora, 'HH24:MI') AS hora, t.creado_por, t.tramite_id
    FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios r ON r.id = t.responsable_id
   WHERE t.firma_id = ${firmaId} AND t.tipo = 'recordatorio' AND t.desde BETWEEN ${desde}::date AND ${hasta}::date
   ORDER BY t.desde, t.hora NULLS LAST, t.titulo`;

const DE_TAREA: Record<string, string> = { cronograma: "Tarea del cronograma", asignada: "Tarea asignada", recordatorio: "Recordatorio", entrega: "Entrega", nota: "Nota" };

// Deja en el historial lo que pasó con una tarea (agenda de la auxiliar): cómo estaba y para cuándo quedó.
export async function guardarMovimiento(tx: Tx, d: {
  firmaId: string; tareaId: string; que: "hecha" | "en_proceso" | "en_espera" | "movida" | "pendiente" | "comentario"; antes: { estado: string; desde: string; hasta: string };
  hasta: string; comentario: string | null; usuarioId: string; hoy: string;
}) {
  await tx`
    INSERT INTO tarea_movimientos (tarea_id, firma_id, fecha, que, estado_antes, desde_antes, hasta_antes, hasta, comentario, usuario_id)
    VALUES (${d.tareaId}, ${d.firmaId}, ${d.hoy}, ${d.que}, ${d.antes.estado}, ${d.antes.desde}, ${d.antes.hasta}, ${d.hasta}, ${d.comentario}, ${d.usuarioId})`;
}

// Marca una tarea hecha (o la reabre). La de un cliente, al hacerse, queda en su bitácora (sin el comentario, que es del equipo).
export async function marcarTarea(tx: Tx, d: { firmaId: string; tareaId: string; hecha: boolean; usuarioId: string; comentario?: string | null; hoy?: string }) {
  const [t] = await tx<{ empresa_id: string | null; titulo: string; estado: string; tipo: string; desde: string; hasta: string; solicitud_id: string | null }[]>`
    SELECT empresa_id, titulo, estado, tipo, solicitud_id, to_char(desde, 'YYYY-MM-DD') AS desde, to_char(hasta, 'YYYY-MM-DD') AS hasta
      FROM tareas WHERE id = ${d.tareaId} AND firma_id = ${d.firmaId} FOR UPDATE`;
  if (!t) throw new Error("La tarea no existe");
  if (d.hecha === (t.estado === "hecha")) return;
  const hoy = d.hoy ?? hoyISO(), comentario = d.comentario ?? null;
  await guardarMovimiento(tx, { firmaId: d.firmaId, tareaId: d.tareaId, que: d.hecha ? "hecha" : "pendiente", antes: t, hasta: t.hasta, comentario, usuarioId: d.usuarioId, hoy });
  if (d.hecha) {
    await tx`UPDATE tareas SET estado = 'hecha', hecha_por = ${d.usuarioId}, hecha_en = now(), comentario = COALESCE(${comentario}, comentario) WHERE id = ${d.tareaId}`;
    // La de una solicitud no se anota: la solicitud ya deja lo suyo en la bitácora.
    if (t.empresa_id && !t.solicitud_id) {
      await tx`SELECT set_config('app.empresa_id', ${t.empresa_id}, true), set_config('app.usuario_id', ${d.usuarioId}, true)`;
      const texto = `${DE_TAREA[t.tipo] ?? "Tarea"}: ${t.titulo}`.slice(0, 1000);
      // Reabrir y volver a marcar el mismo día no la repite en el reporte del cliente.
      await tx`INSERT INTO gestiones (empresa_id, tipo, descripcion, responsable_id, estado, creado_por)
               SELECT ${t.empresa_id}, 'otro', ${texto}, ${d.usuarioId}, 'hecha', ${d.usuarioId}
                WHERE NOT EXISTS (SELECT 1 FROM gestiones WHERE empresa_id = ${t.empresa_id} AND origen = 'manual' AND descripcion = ${texto} AND fecha = current_date)`;
    }
  } else {
    await tx`UPDATE tareas SET estado = 'pendiente', cancelada = false, descartada = false, hecha_por = NULL, hecha_en = NULL, comentario = COALESCE(${comentario}, comentario) WHERE id = ${d.tareaId}`;
  }
}
