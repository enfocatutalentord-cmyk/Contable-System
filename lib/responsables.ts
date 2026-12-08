import { db, type Tx } from "./db.ts";

// «Responsable de» (rediseño por menú, entrega D): en Personas y accesos se elige qué trabajo cae en cada persona. Cada renglón del
// cronograma tiene a lo sumo una responsable y las tareas que se generan le caen solas. Aparte, quién envía al cliente las entregas de
// los trámites. Son datos de la firma: se leen y escriben con la conexión de la firma, siempre filtrados por firma_id.

export type Responsabilidad = { id: string; titulo: string; seccion: "firma" | "empire"; responsable_id: string | null; responsable: string | null };

export const responsabilidadesDe = (firmaId: string) => db()<Responsabilidad[]>`
  SELECT p.id, p.titulo, p.seccion, p.responsable_id, u.nombre AS responsable
    FROM plantillas_tarea p LEFT JOIN usuarios u ON u.id = p.responsable_id
   WHERE p.firma_id = ${firmaId} AND p.activa ORDER BY p.seccion DESC, p.orden, p.titulo`;

export async function responsableEntregas(firmaId: string): Promise<{ id: string; nombre: string } | null> {
  const [r] = await db()<{ id: string; nombre: string }[]>`
    SELECT u.id, u.nombre FROM firmas f JOIN miembros_firma m ON m.firma_id = f.id AND m.usuario_id = f.responsable_entregas_id
      JOIN usuarios u ON u.id = m.usuario_id WHERE f.id = ${firmaId}`;
  return r ?? null;
}

// Reconstrucción 5a: a quién le llega lo que se carga en la agenda sin elegir persona.
export async function auxiliarDe(firmaId: string): Promise<{ id: string; nombre: string } | null> {
  const [r] = await db()<{ id: string; nombre: string }[]>`
    SELECT u.id, u.nombre FROM firmas f JOIN miembros_firma m ON m.firma_id = f.id AND m.usuario_id = f.auxiliar_id
      JOIN usuarios u ON u.id = m.usuario_id WHERE f.id = ${firmaId}`;
  return r ?? null;
}

// Las tareas pendientes del mes en curso y los siguientes vuelven a repartirse según quién tenga ahora cada renglón; sin nadie, las de un
// cliente van a quien es responsable de ese cliente.
async function repartir(tx: Tx, firmaId: string, plantillas: string[], hoy: string) {
  if (!plantillas.length) return;
  await tx`
    UPDATE tareas t SET responsable_id = COALESCE(p.responsable_id,
             (SELECT e.responsable_id FROM empresas e JOIN miembros_firma m ON m.firma_id = e.firma_id AND m.usuario_id = e.responsable_id WHERE e.id = t.empresa_id))
      FROM plantillas_tarea p
     WHERE t.plantilla_id = p.id AND t.firma_id = ${firmaId} AND t.estado = 'pendiente' AND t.desde >= date_trunc('month', ${hoy}::date)
       AND p.id::text = ANY (${plantillas}::text[])`;
}

// Deja a la persona como responsable de los renglones marcados (quitándoselos a quien los tuviera) y le quita los que desmarcó.
export async function guardarResponsabilidades(tx: Tx, d: { firmaId: string; personaId: string; plantillas: string[]; entregas: boolean; hoy: string; agenda?: boolean }) {
  const [m] = await tx`SELECT 1 FROM miembros_firma WHERE firma_id = ${d.firmaId} AND usuario_id = ${d.personaId}`;
  if (!m) throw new Error("Esa persona no es del equipo de la firma");
  const quitadas = await tx<{ id: string }[]>`
    UPDATE plantillas_tarea SET responsable_id = NULL
     WHERE firma_id = ${d.firmaId} AND responsable_id = ${d.personaId} AND activa AND NOT (id::text = ANY (${d.plantillas}::text[])) RETURNING id`;
  const puestas = await tx<{ id: string }[]>`
    UPDATE plantillas_tarea SET responsable_id = ${d.personaId}
     WHERE firma_id = ${d.firmaId} AND id::text = ANY (${d.plantillas}::text[]) AND responsable_id IS DISTINCT FROM ${d.personaId} RETURNING id`;
  await repartir(tx, d.firmaId, [...quitadas, ...puestas].map((x) => x.id), d.hoy);
  if (d.entregas) await tx`UPDATE firmas SET responsable_entregas_id = ${d.personaId} WHERE id = ${d.firmaId}`;
  else await tx`UPDATE firmas SET responsable_entregas_id = NULL WHERE id = ${d.firmaId} AND responsable_entregas_id = ${d.personaId}`;
  if (d.agenda === true) await tx`UPDATE firmas SET auxiliar_id = ${d.personaId} WHERE id = ${d.firmaId}`;
  else if (d.agenda === false) await tx`UPDATE firmas SET auxiliar_id = NULL WHERE id = ${d.firmaId} AND auxiliar_id = ${d.personaId}`;
  // Las entregas por enviar pasan a quien las tenga ahora.
  await tx`UPDATE tareas SET responsable_id = (SELECT responsable_entregas_id FROM firmas WHERE id = ${d.firmaId})
            WHERE firma_id = ${d.firmaId} AND tipo = 'entrega' AND estado <> 'hecha'`;
}

// Al quitar a alguien de la firma, lo suyo queda sin responsable (para que no se quede esperando a quien ya no está).
export async function soltarResponsabilidades(tx: Tx, firmaId: string, personaId: string) {
  await tx`UPDATE plantillas_tarea SET responsable_id = NULL WHERE firma_id = ${firmaId} AND responsable_id = ${personaId}`;
  await tx`UPDATE firmas SET responsable_entregas_id = NULL WHERE id = ${firmaId} AND responsable_entregas_id = ${personaId}`;
  await tx`UPDATE firmas SET auxiliar_id = NULL WHERE id = ${firmaId} AND auxiliar_id = ${personaId}`;
  await tx`UPDATE tareas SET responsable_id = NULL WHERE firma_id = ${firmaId} AND responsable_id = ${personaId} AND estado <> 'hecha'`;
}
