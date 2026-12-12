"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorExpediente, guardarArchivos } from "@/lib/expediente";
import { archivoInforme, NOMBRE_DOCUMENTO, type Documento } from "@/lib/informe-archivo";
import { guardarInforme, leerInforme } from "@/lib/informe-financiero";
import { verFecha } from "@/lib/montos";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

async function permiso(firmaId: string, empresaId: string, cierre: string, cual: "registrar" | "adjuntar") {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return "Los estados financieros los prepara el equipo de la firma.";
  if (!esUuid(empresaId) || !fechaValida(cierre)) return "Ese cierre no existe.";
  const acceso = await exigirPermiso(empresaId, cual, "/estados");
  return acceso.empresa.firma_id === firmaId ? { ...acceso, firma } : "Ese cliente no es de esta firma.";
}

export async function guardarMontosInforme(firmaId: string, empresaId: string, cierre: string, _: Estado, fd: FormData): Promise<Estado> {
  const a = await permiso(firmaId, empresaId, cierre, "registrar");
  if (typeof a === "string") return { error: a };
  const datos = leerInforme(fd);
  if (typeof datos === "string") return { error: datos };
  try {
    await conEmpresa(empresaId, (tx) => guardarInforme(tx, { empresaId, usuarioId: a.usuario.id, cierre, datos }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/informe`);
  return { ok: "Guardado. Abajo están los estados y los documentos." };
}

export async function guardarInformeEnExpediente(firmaId: string, empresaId: string, cierre: string, documento: Documento): Promise<Estado> {
  const a = await permiso(firmaId, empresaId, cierre, "adjuntar");
  if (typeof a === "string") return { error: a };
  // El dictamen es la opinión del auditor: solo las administradoras.
  if (documento === "dictamen" && !a.firma.administrador) return { error: "El dictamen lo preparan las administradoras." };
  try {
    const r = await archivoInforme({ empresa: a.empresa, firma: { nombre: a.firma.nombre, rnc: a.firma.rnc, empireId: a.firma.empresa_propia_id }, cierre, documento });
    if (typeof r === "string") return { error: r };
    await conEmpresa(empresaId, (tx) => guardarArchivos(tx, {
      empresaId, usuarioId: a.usuario.id, archivos: [{ nombre: r.nombre, bytes: r.datos }], carpeta: "05",
      anio: Number(cierre.slice(0, 4)), descripcion: `${NOMBRE_DOCUMENTO[documento]} · al ${verFecha(cierre)}`,
    }));
  } catch (e) {
    return { error: e instanceof ErrorExpediente ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/expediente`);
  return { ok: "Guardado en el expediente del cliente, carpeta 05 · Reportes." };
}
