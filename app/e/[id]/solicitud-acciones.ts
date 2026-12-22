"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { conEmpresa, db, mensajeError } from "@/lib/db";
import { ErrorExpediente, guardarArchivos, leerArchivos } from "@/lib/expediente";
import { hoyISO } from "@/lib/montos";
import { cerrarSolicitud, ErrorSolicitud, leerCambios, leerTiempo, modificarSolicitud } from "@/lib/solicitudes";
import { traerSubidas } from "@/lib/subidas";
import type { Estado } from "../../acciones-cuenta";

// La ficha de la solicitud (rediseño, entrega 4): modificar, adjuntar lo del cliente, cerrar con motivo y el tiempo dedicado.

const fallo = (e: unknown): Estado => ({ error: e instanceof ErrorSolicitud || e instanceof ErrorExpediente ? e.message : mensajeError(e) });

async function permiso(empresaId: string, id: string) {
  const a = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(id)) throw new ErrorSolicitud("Esa solicitud no existe.");
  return a;
}
const refrescar = (empresaId: string, firmaId: string) => { revalidatePath(`/e/${empresaId}`, "layout"); revalidatePath(`/firma/${firmaId}`, "layout"); };

const delEquipo = async (firmaId: string, id: string) =>
  esUuid(id) && (await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${id}`).length > 0;

export async function modificarSolicitudAccion(empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { empresa } = await permiso(empresaId, id);
  try {
    const c = leerCambios(fd);
    if (!(await delEquipo(empresa.firma_id, c.responsableId))) return { error: "Elige el responsable de la lista." };
    await conEmpresa(empresaId, (tx) => modificarSolicitud(tx, id, c));
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresaId, empresa.firma_id);
  return { ok: "Cambios guardados." };
}

export async function cerrarSolicitudAccion(empresaId: string, id: string, como: "descartada" | "cancelada", _: Estado, fd: FormData): Promise<Estado> {
  const { empresa, adminFirma } = await permiso(empresaId, id);
  if (como !== "descartada" && como !== "cancelada") return { error: "Datos no válidos." };
  if (como === "cancelada" && !adminFirma) return { error: "Solo la administradora puede cancelar. Si el cliente desistió, usa «Descartada por el cliente»." };
  try {
    await conEmpresa(empresaId, (tx) => cerrarSolicitud(tx, id, como, String(fd.get("motivo") ?? "")));
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresaId, empresa.firma_id);
  return { ok: como === "descartada" ? "Quedó descartada por el cliente." : "Quedó cancelada." };
}

export async function adjuntarSolicitudAccion(empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await permiso(empresaId, id);
  try {
    await traerSubidas(fd, usuario.id);
    const archivos = await leerArchivos(fd, "adjunto", 5);
    if (!archivos.length) return { error: "Elige el archivo." };
    await conEmpresa(empresaId, async (tx) => {
      const [hay] = await tx`SELECT 1 FROM solicitudes WHERE id = ${id}`;
      if (!hay) throw new ErrorSolicitud("Esa solicitud no existe.");
      await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos, entidad: "solicitud_adjunto", entidadId: id, carpeta: null, anio: null, descripcion: "Lo que mandó el cliente" });
    });
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresaId, empresa.firma_id);
  return { ok: "Archivo guardado." };
}

export async function anotarTiempoAccion(empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await permiso(empresaId, id);
  try {
    const t = leerTiempo(fd);
    if (!(await delEquipo(empresa.firma_id, t.usuarioId))) return { error: "Elige a alguien del equipo." };
    await conEmpresa(empresaId, (tx) => tx`
      INSERT INTO tiempos_solicitud (empresa_id, solicitud_id, usuario_id, fecha, dias, minutos_dia, creado_por)
      VALUES (${empresaId}, ${id}, ${t.usuarioId}, ${hoyISO()}, ${t.dias}, ${t.minutosDia}, ${usuario.id})`);
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresaId, empresa.firma_id);
  return { ok: "Tiempo anotado." };
}

export async function quitarTiempoAccion(empresaId: string, id: string, tiempoId: string, _: Estado): Promise<Estado> {
  const { empresa } = await permiso(empresaId, id);
  if (!esUuid(tiempoId)) return { error: "Datos no válidos." };
  await conEmpresa(empresaId, (tx) => tx`UPDATE tiempos_solicitud SET anulado = true WHERE id = ${tiempoId} AND solicitud_id = ${id}`);
  refrescar(empresaId, empresa.firma_id);
  return { ok: "Quitado." };
}
