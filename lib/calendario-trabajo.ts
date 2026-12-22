import { db } from "./db.ts";

export type Evento = { clave: string; fecha: string; que: "Entrega" | "Paso" | "Espera" | "Solicitud"; titulo: string; cliente: string; responsable: string | null; enlace: string };

// Lo que tiene fecha en los trámites y solicitudes abiertos de los clientes que la persona ve. Con «persona», solo lo asignado a ella.
export async function calendarioDeTrabajo(firmaId: string, empresas: string[], persona: string | null): Promise<Evento[]> {
  const sql = db();
  const filas = await sql<{ clave: string; fecha: string; que: Evento["que"]; titulo: string; cliente: string; responsable: string | null; empresa_id: string; id: string }[]>`
    WITH t AS (SELECT * FROM tramites WHERE estado = 'abierto' AND empresa_id = ANY (${empresas}::uuid[]) AND (${persona}::uuid IS NULL OR responsable_id = ${persona}::uuid
                  OR EXISTS (SELECT 1 FROM pendientes_tramite p WHERE p.tramite_id = tramites.id AND NOT p.hecho AND p.responsable_id = ${persona}::uuid))),
    f AS (
      SELECT 'e' || id AS clave, plazo AS fecha, 'Entrega' AS que, tipo AS titulo, empresa_id, id, responsable_id FROM t
      UNION ALL SELECT 'w' || id, espera_hasta, 'Espera', tipo, empresa_id, id, responsable_id FROM t WHERE etapa = 'en_espera' AND espera_hasta IS NOT NULL
      UNION ALL SELECT 'p' || p.id, p.vence, 'Paso', p.texto || ' (' || t.tipo || ')', t.empresa_id, t.id, COALESCE(p.responsable_id, t.responsable_id)
                  FROM pendientes_tramite p JOIN t ON t.id = p.tramite_id
                 WHERE NOT p.hecho AND p.vence IS NOT NULL AND (${persona}::uuid IS NULL OR COALESCE(p.responsable_id, t.responsable_id) = ${persona}::uuid)
      UNION ALL SELECT 's' || id, fecha_requerida, 'Solicitud', COALESCE(NULLIF(btrim(servicio), ''), left(descripcion, 80)), empresa_id, id, responsable_id
                  FROM solicitudes WHERE estado NOT IN ('entregada', 'descartada', 'cancelada') AND fecha_requerida IS NOT NULL
                   AND empresa_id = ANY (${empresas}::uuid[]) AND (${persona}::uuid IS NULL OR responsable_id = ${persona}::uuid)
    )
    SELECT f.clave, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.que, f.titulo, e.nombre AS cliente, u.nombre AS responsable, f.empresa_id, f.id
      FROM f JOIN empresas e ON e.id = f.empresa_id LEFT JOIN usuarios u ON u.id = f.responsable_id
     ORDER BY f.fecha, e.nombre`;
  return filas.map(({ empresa_id, id, ...x }) => ({ ...x, enlace: x.que === "Solicitud" ? `/e/${empresa_id}/solicitudes/${id}` : `/firma/${firmaId}/tramites/${empresa_id}/${id}` }));
}
