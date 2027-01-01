"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { conEmpresa, db, mensajeError } from "@/lib/db";
import { cambiarVisibilidad, ErrorExpediente, esCarpeta, guardarArchivos, leerArchivos, retirarDelExpediente } from "@/lib/expediente";
import { hoyISO } from "@/lib/montos";
import { abrirConstitucion, ErrorTramite, ESTADOS_PASO, PASOS } from "@/lib/tramites";
import type { Estado } from "../../acciones-cuenta";

// Bloque 5, entrega 5a: subir y retirar documentos del expediente y pasos de la empresa nueva. Los trámites van en «Trámites» (6a).

const mensaje = (e: unknown) => (e instanceof ErrorExpediente || e instanceof ErrorTramite ? e.message : mensajeError(e));
const ruta = (id: string) => revalidatePath(`/e/${id}/expediente`);

async function delEquipo(firmaId: string, usuarioId: string | null) {
  if (!usuarioId) return null;
  if (!esUuid(usuarioId)) throw new ErrorTramite("Elige el responsable de la lista.");
  const [m] = await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId}`;
  if (!m) throw new ErrorTramite("Esa persona no es del equipo de la firma.");
  return usuarioId;
}

export async function subirExpediente(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "adjuntar", "/expediente");
  const carpeta = String(fd.get("carpeta") ?? "");
  const anioTexto = String(fd.get("anio") ?? "").trim();
  const anio = anioTexto ? Number(anioTexto) : null;
  const descripcion = String(fd.get("descripcion") ?? "").trim().slice(0, 300) || null;
  if (!esCarpeta(carpeta)) return { error: "Elige la carpeta." };
  if (carpeta === "01") return { error: "Los documentos legales se cargan en «Documentos del cliente»." };
  if (anio !== null && !(Number.isInteger(anio) && anio >= 1990 && anio <= 2100)) return { error: "El año no es válido." };
  try {
    const archivos = await leerArchivos(fd);
    if (archivos.length === 0) return { error: "Elige al menos un archivo." };
    await conEmpresa(empresaId, (tx) => guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos, carpeta, anio, descripcion, visible: fd.get("visible") === "1" }));
    ruta(empresaId);
    return { ok: archivos.length === 1 ? "Documento guardado en el expediente." : `${archivos.length} documentos guardados en el expediente.` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}

export async function retirarDocumento(empresaId: string, documentoId: string, volver: boolean): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/expediente");
  if (!esUuid(documentoId)) return { error: "Ese documento no existe." };
  try {
    await conEmpresa(empresaId, (tx) => retirarDelExpediente(tx, documentoId, usuario.id, volver));
  } catch (e) {
    return { error: mensaje(e) };
  }
  ruta(empresaId);
  return { ok: volver ? "Documento devuelto al expediente." : "Documento retirado (se puede devolver desde «Ver retirados»)." };
}

export async function abrirConstitucionAccion(empresaId: string): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/expediente");
  try {
    await conEmpresa(empresaId, (tx) => abrirConstitucion(tx, empresaId));
  } catch (e) {
    return { error: mensaje(e) };
  }
  ruta(empresaId);
  return { ok: "Lista de pasos de la empresa nueva abierta." };
}

export async function guardarPaso(empresaId: string, paso: number, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/expediente");
  const estado = String(fd.get("estado") ?? "");
  const fecha = String(fd.get("fecha") ?? "").trim() || null;
  const nota = String(fd.get("nota") ?? "").trim().slice(0, 500) || null;
  if (!Number.isInteger(paso) || paso < 1 || paso > PASOS.length) return { error: "Paso no válido." };
  if (!(estado in ESTADOS_PASO)) return { error: "Elige el estado." };
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: "La fecha no es válida." };
  try {
    const responsable = await delEquipo(empresa.firma_id, String(fd.get("responsable") ?? "") || null);
    const archivos = await leerArchivos(fd, "documento", 1);
    await conEmpresa(empresaId, async (tx) => {
      const [doc] = await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos, carpeta: "01", anio: null, descripcion: `Paso ${paso}: ${PASOS[paso - 1]}` });
      const r = await tx`UPDATE pasos_constitucion SET estado = ${estado}, fecha = ${fecha ?? (estado === "hecho" ? hoyISO() : null)},
                           responsable_id = ${responsable}, nota = ${nota}, documento_id = COALESCE(${doc ?? null}::uuid, documento_id)
                         WHERE empresa_id = ${empresaId} AND paso = ${paso}`;
      if (!r.count) throw new ErrorTramite("Abre primero la lista de pasos.");
    });
  } catch (e) {
    return { error: mensaje(e) };
  }
  ruta(empresaId);
  return { ok: `Paso ${paso} guardado.` };
}

// 8c: que el cliente vea (o deje de ver) un documento del expediente. Lo decide una administradora de la firma o quien lo subió; el cliente no.
export async function visibilidadDocumento(empresaId: string, documentoId: string, visible: boolean, _: Estado): Promise<Estado> {
  const acceso = await exigirPermiso(empresaId, "adjuntar", "/expediente");
  if (acceso.paraClientes || acceso.supervision) return { error: "Eso lo decide el equipo de la firma." };
  if (!esUuid(documentoId)) return { error: "Ese documento no existe." };
  try {
    await conEmpresa(empresaId, (tx) => cambiarVisibilidad(tx, { empresaId, documentoId, visible, usuarioId: acceso.usuario.id, administradora: acceso.adminFirma }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: visible ? "El cliente ya puede ver este documento en «Mis documentos»." : "El documento volvió a ser interno." };
}
