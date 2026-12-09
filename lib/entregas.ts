import { enviarMensaje } from "./chat.ts";
import { db } from "./db.ts";

// Al terminar un trámite (rediseño por menú, entrega D): el equipo se entera por el chat y quien envía las entregas recibe la tarea. La tarea
// se marca hecha sola cuando la entrega sale (trigger «tramites_entrega»). Corre con la conexión de la firma, después de guardar el trámite.

export async function avisarEntregaLista(d: { firmaId: string; empresaId: string; tramiteId: string; titulo: string; cliente: string; usuarioId: string; hoy: string }): Promise<void> {
  // Un solo envío pendiente: el de este trámite o, si ya lo tiene, el de su solicitud (6a).
  const [ya] = await db()`
    SELECT 1 FROM tareas WHERE tipo = 'entrega' AND estado <> 'hecha'
       AND (tramite_id = ${d.tramiteId} OR solicitud_id = (SELECT solicitud_id FROM tramites WHERE id = ${d.tramiteId}))`;
  if (ya) return;
  const [r] = await db()<{ id: string | null }[]>`
    SELECT m.usuario_id AS id FROM firmas f LEFT JOIN miembros_firma m ON m.firma_id = f.id AND m.usuario_id = f.responsable_entregas_id WHERE f.id = ${d.firmaId}`;
  const titulo = `Enviar al cliente la entrega de «${d.titulo}»`.slice(0, 200);
  await db()`
    INSERT INTO tareas (firma_id, empresa_id, tramite_id, titulo, desde, hasta, periodo, responsable_id, tipo, creado_por)
    VALUES (${d.firmaId}, ${d.empresaId}, ${d.tramiteId}, ${titulo}, ${d.hoy}, ${d.hoy}, ${d.hoy}, ${r?.id ?? null}, 'entrega', ${d.usuarioId})`;
  await enviarMensaje(d.firmaId, d.usuarioId, `Listo para entregar: «${d.titulo}» de ${d.cliente}. Falta enviarlo por el grupo del cliente.`.slice(0, 2000),
    { empresaId: d.empresaId, enlace: `/firma/${d.firmaId}/tramites/${d.empresaId}/${d.tramiteId}` });
}
