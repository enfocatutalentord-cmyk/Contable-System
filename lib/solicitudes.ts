import { db, type Tx } from "./db.ts";
import { guardarTipo, tiposDe, type TipoSolicitud } from "./tipos-solicitud.ts";

// Rediseño de la firma, entrega 4: lo que la solicitud suma a lo que ya tenía (tiempo dedicado, cambios, cierre con motivo, tipos que se
// crean solos al escribirlos). Las funciones con `tx` corren en la empresa del cliente.

export class ErrorSolicitud extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

export type TonoSolicitud = "neutro" | "ok" | "aviso" | "info" | "espera" | "dorado";
export const TONO_SOLICITUD: Record<string, TonoSolicitud> = {
  recibida: "aviso", en_proceso: "info", esperando: "espera", cotizada: "dorado", completada: "aviso", entregada: "ok", descartada: "neutro", cancelada: "neutro",
};

// «3 de 5 recibidos»: lo que no aplica no cuenta.
export function avance(requisitos: { estado: string }[]): { recibidos: number; total: number } {
  const cuentan = requisitos.filter((r) => r.estado !== "no_aplica");
  return { recibidos: cuentan.filter((r) => r.estado === "recibido").length, total: cuentan.length };
}

// El servicio se escribe la primera vez y queda como tipo de solicitud; las próximas sale en la lista.
export async function tipoPorNombre(firmaId: string, usuarioId: string, texto: string): Promise<TipoSolicitud | null> {
  const nombre = texto.trim().replace(/\s+/g, " ").slice(0, 120);
  if (nombre.length < 3) return null;
  const buscar = async () => (await tiposDe(firmaId)).find((t) => t.nombre.toLowerCase() === nombre.toLowerCase()) ?? null;
  const hay = await buscar();
  if (hay) return hay;
  try {
    await guardarTipo(firmaId, usuarioId, null, { nombre, responsableId: null, servicioId: null, plantillaId: null, requisitos: [], mensaje: null });
  } catch (e) {
    if (!/Ya hay un tipo/.test((e as Error).message)) throw e; // otra persona lo creó a la vez
  }
  return buscar();
}

export type Cambios = {
  servicio: string | null; descripcion: string; fecha: string | null; prioridad: string; responsableId: string;
  contacto: string | null; telefono: string | null; notas: string | null;
};

export function leerCambios(fd: FormData): Cambios {
  const v = (k: string, n: number) => String(fd.get(k) ?? "").trim().slice(0, n) || null;
  const descripcion = v("descripcion", 2000), fecha = v("fecha_requerida", 10), prioridad = v("prioridad", 10) ?? "media", responsableId = v("responsable", 36);
  if (!descripcion) throw new ErrorSolicitud("Describe lo que pide el cliente.");
  if (fecha && (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`)))) throw new ErrorSolicitud("La fecha no es válida.");
  if (!["alta", "media", "baja"].includes(prioridad)) throw new ErrorSolicitud("Revisa la prioridad.");
  if (!responsableId) throw new ErrorSolicitud("Elige el responsable.");
  return { servicio: v("servicio", 200), descripcion, fecha, prioridad, responsableId, contacto: v("contacto", 120), telefono: v("telefono", 40), notas: v("notas", 2000) };
}

export async function modificarSolicitud(tx: Tx, id: string, c: Cambios) {
  const r = await tx`
    UPDATE solicitudes SET servicio = ${c.servicio}, descripcion = ${c.descripcion}, fecha_requerida = ${c.fecha}, prioridad = ${c.prioridad},
           responsable_id = ${c.responsableId}, contacto_nombre = ${c.contacto}, contacto_telefono = ${c.telefono}, notas = ${c.notas}
     WHERE id = ${id} AND estado NOT IN ('entregada', 'descartada', 'cancelada')`;
  if (!r.count) throw new ErrorSolicitud("Solo se modifica una solicitud abierta.");
}

// Descartada por el cliente o cancelada por la firma: queda con su motivo en el historial.
export async function cerrarSolicitud(tx: Tx, id: string, como: "descartada" | "cancelada", motivo: string) {
  const texto = motivo.trim().replace(/\s+/g, " ").slice(0, 500);
  if (texto.length < 3) throw new ErrorSolicitud("Escribe el motivo.");
  const r = await tx`
    UPDATE solicitudes SET estado = ${como}, cerrada_motivo = ${texto}, entregada_en = NULL, completada_en = NULL
     WHERE id = ${id} AND estado NOT IN ('entregada', 'descartada', 'cancelada')`;
  if (!r.count) throw new ErrorSolicitud("Esa solicitud ya está cerrada.");
}

// Cuando ya no falta nada de lo que se le pidió, deja de estar «esperando al cliente».
export const retomarSiLlegoTodo = (tx: Tx, id: string) => tx`
  UPDATE solicitudes s SET estado = 'en_proceso' WHERE s.id = ${id} AND s.estado = 'esperando'
     AND NOT EXISTS (SELECT 1 FROM requisitos_solicitud r WHERE r.solicitud_id = s.id AND r.obligatorio AND r.estado = 'pendiente')`;

// ───── Tiempo dedicado ─────
export type Tiempo = { id: string; usuario_id: string; quien: string; fecha: string; dias: number; minutos_dia: number };

export const tiemposDe = (tx: Tx, solicitudId: string) => tx<Tiempo[]>`
  SELECT t.id, t.usuario_id, u.nombre AS quien, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.dias, t.minutos_dia
    FROM tiempos_solicitud t JOIN usuarios u ON u.id = t.usuario_id
   WHERE t.solicitud_id = ${solicitudId} AND NOT t.anulado ORDER BY t.creado`;

export const tiemposDeTramite = (tx: Tx, tramiteId: string) => tx<Tiempo[]>`
  SELECT t.id, t.usuario_id, u.nombre AS quien, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.dias, t.minutos_dia
    FROM tiempos_solicitud t JOIN usuarios u ON u.id = t.usuario_id
   WHERE t.tramite_id = ${tramiteId} AND NOT t.anulado ORDER BY t.creado`;

export const minutosDe = (t: { dias: number; minutos_dia: number }[]) => t.reduce((s, x) => s + x.dias * x.minutos_dia, 0);
export const enHoras = (minutos: number) => `${Math.floor(minutos / 60)} h${minutos % 60 ? ` ${minutos % 60} min` : ""}`;

// Días trabajados y horas por día (2, 1.5 o 1:30).
export function leerTiempo(fd: FormData): { usuarioId: string; dias: number; minutosDia: number } {
  const usuarioId = String(fd.get("persona") ?? "");
  const dias = Number(String(fd.get("dias") ?? "").trim() || "1");
  const texto = String(fd.get("horas") ?? "").trim().replace(",", ".");
  const reloj = /^(\d{1,2}):([0-5]\d)$/.exec(texto);
  const minutosDia = reloj ? Number(reloj[1]) * 60 + Number(reloj[2]) : /^\d{1,2}(\.\d{1,2})?$/.test(texto) ? Math.round(Number(texto) * 60) : 0;
  if (!/^[0-9a-f-]{36}$/i.test(usuarioId)) throw new ErrorSolicitud("Elige quién trabajó.");
  if (!Number.isInteger(dias) || dias < 1 || dias > 365) throw new ErrorSolicitud("Los días trabajados van de 1 a 365.");
  if (minutosDia < 1 || minutosDia > 1440) throw new ErrorSolicitud("Escribe las horas por día (por ejemplo, 2 o 1:30).");
  return { usuarioId, dias, minutosDia };
}

// ───── Configuración: unir dos tipos ─────
// Las solicitudes del que sobra pasan al que se queda; el que sobra se quita. Son solicitudes de varios clientes: `enCada` recorre.
export async function unirTipos(firmaId: string, sobra: string, queda: string, enCada: (hacer: (tx: Tx) => Promise<unknown>) => Promise<void>) {
  if (sobra === queda) throw new ErrorSolicitud("Elige dos tipos distintos.");
  const tipos = await tiposDe(firmaId, true);
  const a = tipos.find((t) => t.id === sobra), b = tipos.find((t) => t.id === queda && t.activo);
  if (!a || !b) throw new ErrorSolicitud("Ese tipo ya no está.");
  await enCada((tx) => tx`UPDATE solicitudes SET tipo_solicitud_id = ${queda} WHERE tipo_solicitud_id = ${sobra}`);
  await db()`UPDATE tipos_solicitud SET activo = false WHERE id = ${sobra} AND firma_id = ${firmaId}`;
}
