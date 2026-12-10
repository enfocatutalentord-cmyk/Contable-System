"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { archivoEstados } from "@/lib/estados-manuales-archivo";
import { CARPETA_ESTADOS, guardarEstadoManual, leerMontos } from "@/lib/estados-manuales";
import { ErrorExpediente, guardarArchivos } from "@/lib/expediente";
import { hoyISO, verFecha } from "@/lib/montos";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

async function permiso(firmaId: string, empresaId: string, desde: string, hasta: string, cual: "registrar" | "adjuntar") {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return "Los estados financieros los prepara el equipo de la firma.";
  if (!esUuid(empresaId) || !fechaValida(desde) || !fechaValida(hasta) || desde > hasta) return "Ese período no existe.";
  const acceso = await exigirPermiso(empresaId, cual, "/estados");
  return acceso.empresa.firma_id === firmaId ? acceso : "Ese cliente no es de esta firma.";
}

export async function guardarMontosEstados(firmaId: string, empresaId: string, desde: string, hasta: string, _: Estado, fd: FormData): Promise<Estado> {
  const a = await permiso(firmaId, empresaId, desde, hasta, "registrar");
  if (typeof a === "string") return { error: a };
  const montos = leerMontos(fd);
  if (typeof montos === "string") return { error: montos };
  const notas = String(fd.get("notas") ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 3000) || null;
  try {
    await conEmpresa(empresaId, (tx) => guardarEstadoManual(tx, { empresaId, usuarioId: a.usuario.id, desde, hasta, montos, notas }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/estados-manuales`);
  return { ok: "Montos guardados. Abajo está el resultado." };
}

export async function guardarEstadosEnExpediente(firmaId: string, empresaId: string, desde: string, hasta: string): Promise<Estado> {
  const a = await permiso(firmaId, empresaId, desde, hasta, "adjuntar");
  if (typeof a === "string") return { error: a };
  try {
    const r = await archivoEstados(a.empresa, a.usuario.nombre, desde, hasta, "pdf");
    if (typeof r === "string") return { error: r };
    await conEmpresa(empresaId, (tx) => guardarArchivos(tx, {
      empresaId, usuarioId: a.usuario.id, archivos: [{ nombre: r.nombre, bytes: r.datos }], carpeta: CARPETA_ESTADOS,
      anio: Number(hoyISO().slice(0, 4)), descripcion: `Estados financieros · ${verFecha(desde)} al ${verFecha(hasta)}`,
    }));
  } catch (e) {
    return { error: e instanceof ErrorExpediente ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/expediente`);
  return { ok: "Guardado en el expediente del cliente, carpeta 05 · Reportes." };
}
