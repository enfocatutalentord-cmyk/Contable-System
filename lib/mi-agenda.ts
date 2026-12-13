import { calendarioDeTrabajo } from "./calendario-trabajo.ts";
import { db } from "./db.ts";

// «Mi agenda» (correcciones del 12-dic-2026, entrega 2): en un solo calendario, lo que cada persona tiene con fecha: sus pendientes, los
// pasos y entregas de sus trámites y solicitudes, y las citas donde va.

export type Item = { clave: string; fecha: string; clase: "tarea" | "trabajo" | "cita"; titulo: string; detalle: string; enlace: string };

export async function miAgenda(firmaId: string, personaId: string, empresas: string[]): Promise<Item[]> {
  const sql = db();
  const [tareas, trabajo, citas] = await Promise.all([
    sql<{ id: string; fecha: string; hora: string | null; titulo: string; cliente: string | null; creador: string | null }[]>`
      SELECT t.id, to_char(t.hasta, 'YYYY-MM-DD') AS fecha, to_char(t.hora, 'HH24:MI') AS hora, t.titulo, e.nombre AS cliente,
             CASE WHEN t.creado_por <> t.responsable_id THEN u.nombre END AS creador
        FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios u ON u.id = t.creado_por
       WHERE t.firma_id = ${firmaId} AND t.responsable_id = ${personaId} AND t.estado <> 'hecha'
         AND t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta)`,
    calendarioDeTrabajo(firmaId, empresas, personaId),
    sql<{ id: string; fecha: string; hora: string; titulo: string; cliente: string; empresa_id: string }[]>`
      SELECT c.id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora, 'HH24:MI') AS hora, c.titulo, e.nombre AS cliente, c.empresa_id
        FROM citas c JOIN empresas e ON e.id = c.empresa_id
       WHERE c.estado = 'programada' AND c.empresa_id = ANY (${empresas}::uuid[]) AND ${personaId}::uuid = ANY (c.asistentes)`,
  ]);
  const unir = (...t: (string | null | false)[]) => t.filter(Boolean).join(" · ");
  return [
    ...tareas.map((t): Item => ({ clave: `t${t.id}`, fecha: t.fecha, clase: "tarea", titulo: unir(t.hora, t.titulo),
      detalle: unir(t.cliente, t.creador && `lo asignó ${t.creador}`), enlace: `/firma/${firmaId}/auxiliar?persona=${personaId}&dia=${t.fecha}` })),
    ...trabajo.map((e): Item => ({ clave: e.clave, fecha: e.fecha, clase: "trabajo", titulo: `${e.que}: ${e.titulo}`, detalle: e.cliente, enlace: e.enlace })),
    ...citas.map((c): Item => ({ clave: `c${c.id}`, fecha: c.fecha, clase: "cita", titulo: `${c.hora} · Cita: ${c.titulo}`, detalle: c.cliente,
      enlace: `/firma/${firmaId}/agenda?dia=${c.fecha}` })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha) || a.titulo.localeCompare(b.titulo));
}

// Lo que la persona dio por hecho en un mes (punto 8 del 12-dic): sus pendientes y las citas donde fue.
export type Hecho = { id: string; clase: "tarea" | "cita"; fecha: string; titulo: string; cliente: string | null; responsable_id: string | null; creado_por: string | null };
export const hechoEnElMes = (firmaId: string, personaId: string, empresas: string[], mes: string) => db()<Hecho[]>`
  SELECT t.id, 'tarea' AS clase, to_char(t.hecha_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha, t.titulo, e.nombre AS cliente, t.responsable_id, t.creado_por
    FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id
   WHERE t.firma_id = ${firmaId} AND t.estado = 'hecha' AND NOT t.cancelada AND COALESCE(t.hecha_por, t.responsable_id) = ${personaId}
     AND to_char(t.hecha_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM') = ${mes}
  UNION ALL
  SELECT c.id, 'cita', to_char(c.fecha, 'YYYY-MM-DD'), c.titulo, e.nombre, NULL, NULL
    FROM citas c JOIN empresas e ON e.id = c.empresa_id
   WHERE c.estado = 'realizada' AND c.empresa_id = ANY (${empresas}::uuid[]) AND ${personaId}::uuid = ANY (c.asistentes) AND to_char(c.fecha, 'YYYY-MM') = ${mes}
  ORDER BY 3 DESC, 4`;

// Lo que la persona le asignó a otra y sigue sin hacer.
export const loQueAsigne = (firmaId: string, personaId: string) => db()<{ id: string; fecha: string; titulo: string; para: string; para_id: string; estado: string }[]>`
  SELECT t.id, to_char(t.hasta, 'YYYY-MM-DD') AS fecha, t.titulo, u.nombre AS para, t.responsable_id AS para_id, t.estado
    FROM tareas t JOIN usuarios u ON u.id = t.responsable_id
   WHERE t.firma_id = ${firmaId} AND t.creado_por = ${personaId} AND t.responsable_id <> ${personaId} AND t.estado <> 'hecha' AND t.tipo <> 'cronograma'
   ORDER BY t.hasta, t.creado`;

// A quién puede cargarle algo cada quien: una administradora, a cualquiera; las demás personas, a sí mismas o a una administradora.
export async function paraQuienes(firmaId: string, usuarioId: string, administrador: boolean): Promise<{ id: string; nombre: string }[]> {
  return db()<{ id: string; nombre: string }[]>`
    SELECT u.id, u.nombre FROM miembros_firma m JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.firma_id = ${firmaId} AND (${administrador} OR m.administrador OR m.usuario_id = ${usuarioId})
     ORDER BY (m.usuario_id = ${usuarioId}) DESC, u.nombre`;
}
