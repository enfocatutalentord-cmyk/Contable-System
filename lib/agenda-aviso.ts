import { db } from "./db.ts";

// Aviso en vivo de la agenda (pendientes del 10-dic-2026, voz de Patricia): cuando alguien le asigna algo a una persona del equipo, a ella le
// sale el aviso sin refrescar. Esta consulta es barata (dos conteos con índice) para poder pedirla cada pocos segundos.

export type NuevaAsignacion = { id: string; titulo: string; cliente: string | null; quien: string | null; fecha: string };
export type AvisoAgenda = { ahora: string; nuevas: NuevaAsignacion[]; abiertas: number };

const TIPOS = ["asignada", "recordatorio", "entrega"];

// `desde` es el momento (de la hora del servidor) hasta el que la persona ya fue avisada. Solo cuenta lo que le asignó otra persona: lo que
// uno se carga a sí mismo no necesita aviso.
export async function avisoDeAgenda(firmaId: string, usuarioId: string, desde: Date, hoy: string): Promise<AvisoAgenda> {
  const sql = db();
  const [{ ahora }] = await sql<{ ahora: Date }[]>`SELECT now() AS ahora`;
  const nuevas = await sql<NuevaAsignacion[]>`
    SELECT t.id, t.titulo, e.nombre AS cliente, u.nombre AS quien, to_char(t.desde, 'YYYY-MM-DD') AS fecha
      FROM tareas t
      LEFT JOIN empresas e ON e.id = t.empresa_id
      LEFT JOIN usuarios u ON u.id = t.creado_por
     WHERE t.firma_id = ${firmaId} AND t.responsable_id = ${usuarioId} AND t.tipo = ANY(${TIPOS})
       AND t.creado_por IS NOT NULL AND t.creado_por <> ${usuarioId}
       AND t.estado <> 'hecha' AND t.creado > ${desde}
     ORDER BY t.creado LIMIT 5`;
  const [{ n }] = await sql<{ n: number }[]>`
    SELECT count(*)::int AS n FROM tareas
     WHERE firma_id = ${firmaId} AND responsable_id = ${usuarioId} AND tipo = ANY(${TIPOS})
       AND estado IN ('pendiente', 'en_proceso') AND desde <= ${hoy}::date`;
  return { ahora: ahora.toISOString(), nuevas: [...nuevas], abiertas: n };
}
