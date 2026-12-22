"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { guardarAdjuntos } from "@/lib/adjuntos-agenda";
import { anotarPendiente, type Accion } from "@/lib/agenda-auxiliar";
import { conUsuario, mensajeError } from "@/lib/db";
import { ErrorExpediente, leerArchivos } from "@/lib/expediente";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { auxiliarDe } from "@/lib/responsables";
import { ErrorSubida } from "@/lib/subidas";
import { crearTareaSuelta, ErrorTarea, veTarea } from "@/lib/tareas";
import type { Estado } from "../acciones-cuenta";

// Reconstrucción 5a: la agenda de la auxiliar. La usa el equipo de la firma; una administradora carga y ve la de cualquiera.

async function delEquipo(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) throw new ErrorTarea("La agenda es del equipo de la firma.");
  return { usuario, firma };
}

const fallo = (e: unknown): Estado => {
  if (e && typeof e === "object" && "digest" in e) throw e; // redirecciones de permisos
  return { error: e instanceof ErrorTarea || e instanceof ErrorExpediente || e instanceof ErrorSubida ? e.message : mensajeError(e) };
};

// A quién le llega: cualquiera del equipo puede asignar a cualquiera (rediseño del 21-dic-2026). Sin elegir: la administradora, a la
// auxiliar; las demás personas, a sí mismas.
async function destinatario(firmaId: string, usuarioId: string, administrador: boolean, elegido: string): Promise<string> {
  if (elegido) {
    if (!esUuid(elegido) || !(await equipoDe(firmaId)).some((p) => p.id === elegido)) throw new ErrorTarea("Elige a alguien del equipo.");
    return elegido;
  }
  return administrador ? (await auxiliarDe(firmaId))?.id ?? usuarioId : usuarioId;
}

const texto = (fd: FormData, campo: string, max: number) => String(fd.get(campo) ?? "").trim().slice(0, max) || null;

export async function cargarPendienteAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  let para = "", fecha = "";
  try {
    const { usuario, firma } = await delEquipo(firmaId);
    const empresa = String(fd.get("empresa") ?? "");
    fecha = String(fd.get("fecha") ?? "");
    if (fecha < hoyISO()) return { error: "La fecha tiene que ser de hoy en adelante." };
    if (esUuid(empresa)) await exigirPermiso(empresa, "ver"); // solo de un cliente que la persona ve
    para = await destinatario(firmaId, usuario.id, firma.administrador, String(fd.get("persona") ?? ""));
    const archivos = await leerArchivos(fd, "archivo");
    const id = await conUsuario(usuario.id, async (tx) => {
      const id = await crearTareaSuelta(tx, {
        firmaId, tipo: para === usuario.id ? "recordatorio" : "asignada", titulo: String(fd.get("que") ?? ""), fecha,
        hora: String(fd.get("hora") ?? "") || null, responsableId: para, empresaId: esUuid(empresa) ? empresa : null, creadoPor: usuario.id,
      });
      await tx`UPDATE tareas SET contacto_nombre = ${texto(fd, "contacto", 120)}, contacto_telefono = ${texto(fd, "telefono", 40)}, detalle = ${texto(fd, "detalle", 2000)} WHERE id = ${id}`;
      return id;
    });
    if (archivos.length) {
      await guardarAdjuntos({ firmaId, usuarioId: usuario.id, administrador: firma.administrador, empresas: [] }, { tipo: "tarea", id }, archivos);
    }
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: `Cargado en la agenda para el ${verFecha(fecha)}.` };
}

const HECHO: Record<Accion, string> = {
  hecha: "Marcado como realizado.", en_proceso: "Queda en proceso.", en_espera: "Queda en espera.", mover: "Pasado a la otra fecha.", pendiente: "Vuelve a quedar pendiente.", comentar: "Comentario guardado.", cancelar: "Cancelado.", descartar: "Descartado por el cliente.", modificar: "Cambios guardados.",
};

export async function anotarPendienteAccion(firmaId: string, tareaId: string, accion: Accion, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, firma } = await delEquipo(firmaId);
    if (!esUuid(tareaId) || !(accion in HECHO)) return { error: "Ese pendiente no existe." };
    // Un comentario con fecha nueva mueve el pendiente (cambio de fecha con comentario).
    let fecha = String(fd.get("fecha") ?? "") || null;
    let que: Accion = accion;
    if (accion === "comentar" && fecha) que = "mover";
    if (que === "cancelar" && !firma.administrador) throw new ErrorTarea("Solo la administradora puede cancelar. Si el cliente desistió, usa «Descartado por el cliente».");
    // Al modificar también se puede cambiar de persona, de cliente, el contacto y el detalle.
    const completo = que === "modificar" && fd.has("persona");
    const empresa = String(fd.get("empresa") ?? "");
    if (completo && esUuid(empresa)) await exigirPermiso(empresa, "ver");
    const para = completo ? await destinatario(firmaId, usuario.id, firma.administrador, String(fd.get("persona") ?? "")) : null;
    await conUsuario(usuario.id, async (tx) => {
      const [t] = await tx<{ responsable_id: string | null; creado_por: string | null }[]>`
        SELECT responsable_id, creado_por FROM tareas WHERE id = ${tareaId} AND firma_id = ${firmaId}`;
      if (!t || !veTarea(t, usuario.id, firma.administrador)) throw new ErrorTarea("Ese pendiente no está en tu agenda.");
      await anotarPendiente(tx, {
        firmaId, tareaId, usuarioId: usuario.id, accion: que, fecha,
        comentario: String(fd.get("comentario") ?? ""), hoy: hoyISO(), titulo: String(fd.get("titulo") ?? ""), hora: String(fd.get("hora") ?? "") || null,
      });
      if (para) {
        await tx`UPDATE tareas SET responsable_id = ${para}, empresa_id = ${esUuid(empresa) ? empresa : null}, contacto_nombre = ${texto(fd, "contacto", 120)},
                        contacto_telefono = ${texto(fd, "telefono", 40)}, detalle = ${texto(fd, "detalle", 2000)} WHERE id = ${tareaId}`;
      }
      fecha = null;
    });
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: HECHO[accion] };
}

// «Cualquier nota con fecha cae sola en la agenda»: desde una solicitud, un trámite o el resumen de un cliente.
export type OrigenNota = "solicitud" | "tramite" | "cliente";

export async function anotarConFechaAccion(firmaId: string, empresaId: string, origen: OrigenNota, origenId: string, _: Estado, fd: FormData): Promise<Estado> {
  let fecha = "";
  try {
    const { usuario, firma } = await delEquipo(firmaId);
    if (!esUuid(empresaId) || !esUuid(origenId)) return { error: "No se pudo anotar aquí." };
    await exigirPermiso(empresaId, "ver");
    fecha = String(fd.get("fecha") ?? "");
    if (fecha < hoyISO()) return { error: "La fecha tiene que ser de hoy en adelante." };
    const enlace = origen === "solicitud" ? `/e/${empresaId}/solicitudes/${origenId}`
      : origen === "tramite" ? `/firma/${firmaId}/tramites/${empresaId}/${origenId}` : `/e/${empresaId}`;
    const para = await destinatario(firmaId, usuario.id, firma.administrador, String(fd.get("persona") ?? ""));
    await conUsuario(usuario.id, (tx) => crearTareaSuelta(tx, {
      firmaId, tipo: "nota", titulo: String(fd.get("que") ?? ""), fecha, hora: null, responsableId: para, empresaId, creadoPor: usuario.id, enlace,
    }));
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: `Anotado: saldrá en la agenda el ${verFecha(fecha)}.` };
}
