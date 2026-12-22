import { enviarMensaje } from "./chat.ts";
import { db, type Tx } from "./db.ts";
import { cambiarSolicitud } from "./formularios.ts";

// Reconstrucción 5b: los tipos de solicitud que crea la firma (a quién le toca, qué pide, con qué mensaje y con qué formato) y lo que pasa con
// una solicitud de un tipo: se le copian sus requisitos, le cae a quien la trabaja, no se completa sin su documento y, completada, queda
// por enviar. Los tipos y las tareas son de la firma (conexión de la firma, siempre filtrando por ella); la solicitud es del cliente.

export const MAX_REQUISITOS = 30;

export class ErrorTipo extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

export type RequisitoTipo = { texto: string; obligatorio: boolean };
export type TipoSolicitud = {
  id: string; nombre: string; responsable_id: string | null; responsable: string | null; servicio_id: string | null; plantilla_id: string | null; plantilla: string | null;
  requisitos: RequisitoTipo[]; mensaje: string | null; activo: boolean;
};
export type DatosTipo = { nombre: string; responsableId: string | null; servicioId: string | null; plantillaId: string | null; requisitos: RequisitoTipo[]; mensaje: string | null };

// Un requisito por línea; «(opcional)» al final lo hace opcional. Se aceptan las viñetas que vengan pegadas de otro lado.
export function leerRequisitos(texto: string): RequisitoTipo[] {
  const r: RequisitoTipo[] = [];
  for (const linea of texto.split(/\r?\n/)) {
    let t = linea.replace(/^\s*(?:[-•*]|\d{1,2}[.)])\s+/, "").trim().replace(/\s+/g, " ");
    const opcional = /\(\s*opcional\s*\)$/i.test(t);
    if (opcional) t = t.replace(/\s*\(\s*opcional\s*\)$/i, "");
    if (t) r.push({ texto: t.slice(0, 300), obligatorio: !opcional });
  }
  if (r.length > MAX_REQUISITOS) throw new ErrorTipo(`Hasta ${MAX_REQUISITOS} requisitos por tipo.`);
  return r;
}
export const requisitosEnTexto = (r: RequisitoTipo[]) => r.map((x) => `${x.texto}${x.obligatorio ? "" : " (opcional)"}`).join("\n");

const ES_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function leerTipo(fd: FormData): DatosTipo {
  const v = (k: string) => String(fd.get(k) ?? "").trim();
  const nombre = v("nombre").replace(/\s+/g, " ");
  if (nombre.length < 3 || nombre.length > 120) throw new ErrorTipo("Escribe el nombre del tipo (por ejemplo, «Carta laboral»).");
  const mensaje = v("mensaje").replace(/\r\n?/g, "\n");
  if (mensaje.length > 2000) throw new ErrorTipo("El mensaje va hasta 2,000 letras.");
  const id = (k: string) => (ES_UUID.test(v(k)) ? v(k) : null);
  return { nombre, responsableId: id("responsable"), servicioId: id("servicio"), plantillaId: id("plantilla"), requisitos: leerRequisitos(v("requisitos")), mensaje: mensaje || null };
}

export const tiposDe = (firmaId: string, quitados = false) => db()<TipoSolicitud[]>`
  SELECT t.id, t.nombre, t.responsable_id, u.nombre AS responsable, t.servicio_id, p.id AS plantilla_id, p.nombre AS plantilla, t.requisitos, t.mensaje, t.activo
    FROM tipos_solicitud t
    LEFT JOIN miembros_firma m ON m.firma_id = t.firma_id AND m.usuario_id = t.responsable_id
    LEFT JOIN usuarios u ON u.id = m.usuario_id
    LEFT JOIN plantillas_documento p ON p.id = t.plantilla_id AND p.firma_id = t.firma_id AND p.activa
   WHERE t.firma_id = ${firmaId} AND (${quitados} OR t.activo)
   ORDER BY t.activo DESC, lower(t.nombre)`;

export const tipoDe = async (firmaId: string, id: string): Promise<TipoSolicitud | null> =>
  ES_UUID.test(id) ? (await tiposDe(firmaId, true)).find((t) => t.id === id) ?? null : null;

export async function guardarTipo(firmaId: string, usuarioId: string, id: string | null, d: DatosTipo): Promise<void> {
  if (d.responsableId) {
    const [m] = await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${d.responsableId}`;
    if (!m) throw new ErrorTipo("Elige a alguien del equipo.");
  }
  if (d.plantillaId) {
    const [p] = await db()`SELECT 1 FROM plantillas_documento WHERE id = ${d.plantillaId} AND firma_id = ${firmaId} AND activa`;
    if (!p) throw new ErrorTipo("Ese formato ya no está.");
  }
  const requisitos = db().json(d.requisitos);
  try {
    if (!id) {
      await db()`INSERT INTO tipos_solicitud (firma_id, nombre, responsable_id, servicio_id, plantilla_id, requisitos, mensaje, creado_por)
                 VALUES (${firmaId}, ${d.nombre}, ${d.responsableId}, ${d.servicioId}, ${d.plantillaId}, ${requisitos}, ${d.mensaje}, ${usuarioId})`;
      return;
    }
    const r = await db()`UPDATE tipos_solicitud SET nombre = ${d.nombre}, responsable_id = ${d.responsableId}, servicio_id = ${d.servicioId}, plantilla_id = ${d.plantillaId},
                            requisitos = ${requisitos}, mensaje = ${d.mensaje} WHERE id = ${id} AND firma_id = ${firmaId} RETURNING id`;
    if (!r.length) throw new ErrorTipo("Ese tipo ya no está.");
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ErrorTipo("Ya hay un tipo con ese nombre.");
    throw e;
  }
}

export async function cambiarActivoTipo(firmaId: string, id: string, activo: boolean): Promise<void> {
  try {
    await db()`UPDATE tipos_solicitud SET activo = ${activo} WHERE id = ${id} AND firma_id = ${firmaId}`;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ErrorTipo("Ya hay otro tipo activo con ese nombre.");
    throw e;
  }
}

// Los requisitos del tipo se copian a la solicitud; ahí se cambian sin tocar el tipo.
export async function copiarRequisitos(tx: Tx, empresaId: string, solicitudId: string, requisitos: RequisitoTipo[]): Promise<void> {
  for (const [i, r] of requisitos.entries()) {
    await tx`INSERT INTO requisitos_solicitud (empresa_id, solicitud_id, texto, obligatorio, orden) VALUES (${empresaId}, ${solicitudId}, ${r.texto}, ${r.obligatorio}, ${i})`;
  }
}

const enlaceDe = (empresaId: string, solicitudId: string) => `/e/${empresaId}/solicitudes/${solicitudId}`;

// La solicitud le cae en la agenda a quien la trabaja.
export async function encargarSolicitud(d: { firmaId: string; empresaId: string; solicitudId: string; titulo: string; responsableId: string; usuarioId: string; hoy: string; entrega?: string | null }): Promise<void> {
  const [m] = await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${d.firmaId} AND usuario_id = ${d.responsableId}`;
  if (!m) return;
  const titulo = `Solicitud: ${d.titulo}`.slice(0, 200); // el cliente lo muestran la agenda y las tareas
  // Vence el día de la entrega, si la solicitud lo dice.
  const hasta = d.entrega && d.entrega > d.hoy ? d.entrega : d.hoy;
  await db()`
    INSERT INTO tareas (firma_id, empresa_id, solicitud_id, titulo, desde, hasta, periodo, responsable_id, tipo, creado_por, enlace)
    VALUES (${d.firmaId}, ${d.empresaId}, ${d.solicitudId}, ${titulo}, ${d.hoy}, ${hasta}, ${d.hoy}, ${d.responsableId}, 'asignada', ${d.usuarioId}, ${enlaceDe(d.empresaId, d.solicitudId)})`;
}

// Ya está lista: el equipo se entera por el chat y a quien envía las entregas (o a la auxiliar) le queda el envío en su agenda.
export async function avisarSolicitudLista(d: { firmaId: string; empresaId: string; solicitudId: string; titulo: string; cliente: string; usuarioId: string; hoy: string }): Promise<void> {
  const [ya] = await db()`SELECT 1 FROM tareas WHERE solicitud_id = ${d.solicitudId} AND tipo = 'entrega' AND estado <> 'hecha'`;
  if (ya) return;
  const [r] = await db()<{ id: string | null }[]>`
    SELECT COALESCE((SELECT usuario_id FROM miembros_firma WHERE firma_id = f.id AND usuario_id = f.responsable_entregas_id),
                    (SELECT usuario_id FROM miembros_firma WHERE firma_id = f.id AND usuario_id = f.auxiliar_id)) AS id
      FROM firmas f WHERE f.id = ${d.firmaId}`;
  const titulo = `Enviar al cliente «${d.titulo}»`.slice(0, 200);
  const enlace = enlaceDe(d.empresaId, d.solicitudId);
  await db()`
    INSERT INTO tareas (firma_id, empresa_id, solicitud_id, titulo, desde, hasta, periodo, responsable_id, tipo, creado_por, enlace)
    VALUES (${d.firmaId}, ${d.empresaId}, ${d.solicitudId}, ${titulo}, ${d.hoy}, ${d.hoy}, ${d.hoy}, ${r?.id ?? null}, 'entrega', ${d.usuarioId}, ${enlace})`;
  await enviarMensaje(d.firmaId, d.usuarioId, `Listo para enviar: «${d.titulo}» de ${d.cliente}.`.slice(0, 2000), { empresaId: d.empresaId, enlace });
}

export type ResultadoCompletar = { completada: boolean; faltan: number };

// Pone el documento terminado y, si no falta ningún requisito obligatorio, la deja completada (corre en conEmpresa).
export async function ponerDocumento(tx: Tx, solicitudId: string, documentoId: string): Promise<ResultadoCompletar> {
  const [s] = await tx<{ estado: string }[]>`SELECT estado FROM solicitudes WHERE id = ${solicitudId} FOR UPDATE`;
  if (!s) throw new ErrorTipo("Esa solicitud no existe.");
  if (s.estado === "entregada") throw new ErrorTipo("Ya se le envió al cliente: pásala a «En proceso» para cambiar el documento.");
  if (s.estado === "descartada" || s.estado === "cancelada") throw new ErrorTipo("La solicitud está descartada o cancelada.");
  await tx`UPDATE solicitudes SET documento_id = ${documentoId} WHERE id = ${solicitudId}`;
  if (s.estado === "completada") return { completada: false, faltan: 0 };
  return completarSolicitud(tx, solicitudId);
}

export async function completarSolicitud(tx: Tx, solicitudId: string): Promise<ResultadoCompletar> {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM requisitos_solicitud WHERE solicitud_id = ${solicitudId} AND obligatorio AND estado = 'pendiente'`;
  if (n > 0) return { completada: false, faltan: n };
  await cambiarSolicitud(tx, solicitudId, "completada");
  return { completada: true, faltan: 0 };
}
