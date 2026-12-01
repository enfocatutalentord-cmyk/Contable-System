"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { devolverFormato, ErrorFormato, formatoComoPlantilla, guardarFormatos, quitarFormato } from "@/lib/formatos";
import { ErrorPlantilla } from "@/lib/plantillas-word";
import type { Estado } from "../acciones-cuenta";

// «Cargar formatos» (rediseño por menú, entrega H): los guarda y los quita una administradora; el equipo los ve y los baja.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof ErrorFormato || e instanceof ErrorPlantilla ? e.message : mensajeError(e));
const alDia = (fid: string) => { revalidatePath(`/firma/${fid}/formatos`); revalidatePath(`/firma/${fid}/plantillas`); };

export async function subirFormatos(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  const lista = fd.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0);
  try {
    const archivos = await Promise.all(lista.map(async (a) => ({ nombre: a.name, bytes: new Uint8Array(await a.arrayBuffer()) })));
    const n = await guardarFormatos(firmaId, usuario.id, {
      categoria: texto(fd, "categoria"), nombre: texto(fd, "nombre") || null, descripcion: texto(fd, "descripcion") || null, archivos,
    });
    alDia(firmaId);
    return { ok: n === 1 ? "Formato guardado." : `${n} formatos guardados.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function quitarFormatoAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (!esUuid(id)) return { error: "Ese formato no existe." };
  try {
    await quitarFormato(firmaId, usuario.id, id);
  } catch (e) {
    return { error: msg(e) };
  }
  alDia(firmaId);
  return { ok: "Quitado de la lista. Sigue guardado en «Quitados»." };
}

export async function devolverFormatoAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(id)) return { error: "Ese formato no existe." };
  try {
    await devolverFormato(firmaId, id);
  } catch (e) {
    return { error: msg(e) };
  }
  alDia(firmaId);
  return { ok: "Devuelto a la lista." };
}

export async function usarComoPlantilla(firmaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (!esUuid(id)) return { error: "Ese formato no existe." };
  try {
    const r = await formatoComoPlantilla(firmaId, usuario.id, id, { codigo: texto(fd, "codigo"), carpeta: texto(fd, "carpeta") });
    alDia(firmaId);
    return { ok: `Listo: ya es una plantilla con ${r.campos.length} ${r.campos.length === 1 ? "espacio" : "espacios"}. Se usa en Documentos y plantillas.` };
  } catch (e) {
    return { error: msg(e) };
  }
}
