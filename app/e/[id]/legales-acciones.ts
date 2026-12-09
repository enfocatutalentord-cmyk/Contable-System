"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorExpediente, leerArchivos } from "@/lib/expediente";
import { clasificarLegal, retirarLegal, subirLegales } from "@/lib/legales";
import type { Estado } from "../../acciones-cuenta";

// «Documentos del cliente»: se ven con la pestaña Expediente; subir pide «adjuntar» y cambiar o retirar, «registrar».
const mensaje = (e: unknown) => (e instanceof ErrorExpediente ? e.message : mensajeError(e));
const al_dia = (id: string) => revalidatePath(`/e/${id}/expediente`, "layout");

export async function subirDocumentoLegal(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "adjuntar", "/expediente");
  try {
    const archivos = await leerArchivos(fd);
    const n = await conEmpresa(empresaId, (tx) => subirLegales(tx, {
      empresaId, usuarioId: usuario.id, archivos, clase: String(fd.get("clase") ?? ""), nombre: String(fd.get("nombre") ?? ""), visible: fd.get("visible") === "1",
    }));
    al_dia(empresaId);
    return { ok: n === 1 ? "Documento guardado." : `${n} documentos guardados.` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}

export async function cambiarDocumentoLegal(empresaId: string, documentoId: string, _: Estado, fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/expediente");
  if (!esUuid(documentoId)) return { error: "Ese documento no existe." };
  try {
    await conEmpresa(empresaId, (tx) => clasificarLegal(tx, { empresaId, documentoId, clase: String(fd.get("clase") ?? ""), nombre: String(fd.get("nombre") ?? "") }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  al_dia(empresaId);
  return { ok: "Guardado." };
}

export async function retirarDocumentoLegal(empresaId: string, documentoId: string, volver: boolean, _: Estado): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/expediente");
  if (!esUuid(documentoId)) return { error: "Ese documento no existe." };
  let hecho: "retirado" | "desmarcado";
  try {
    hecho = await conEmpresa(empresaId, (tx) => retirarLegal(tx, { documentoId, usuarioId: usuario.id, volver }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  al_dia(empresaId);
  if (hecho === "desmarcado") return { ok: "Ya no sale como documento legal. El archivo sigue guardado." };
  return { ok: volver ? "Documento devuelto." : "Documento retirado (se puede devolver desde «Ver retirados»)." };
}
