"use server";

import { traerSubidas } from "@/lib/subidas";
import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { agregarTipo, cambiarActivoTipo, devolverFormato, ErrorFormato, formatoComoPlantilla, guardarFormatos, quitarFormato, renombrarTipo } from "@/lib/formatos";
import { cambiarTipoPlantilla } from "@/lib/plantillas-documento";
import { ErrorPlantilla } from "@/lib/plantillas-word";
import type { Estado } from "../acciones-cuenta";

// «Cargar formatos» (rediseño por menú, entrega H): los guarda y los quita una administradora; el equipo los ve y los baja.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof ErrorFormato || e instanceof ErrorPlantilla ? e.message : mensajeError(e));
const alDia = (fid: string) => { revalidatePath(`/firma/${fid}/formatos`); revalidatePath(`/firma/${fid}/plantillas`); };

export async function subirFormatos(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  await traerSubidas(fd);
  const lista = fd.getAll("archivos").filter((a): a is File => a instanceof File && a.size > 0);
  try {
    const archivos = await Promise.all(lista.map(async (a) => ({ nombre: a.name, bytes: new Uint8Array(await a.arrayBuffer()) })));
    const n = await guardarFormatos(firmaId, usuario.id, {
      tipoId: texto(fd, "tipo"), nombre: texto(fd, "nombre") || null, descripcion: texto(fd, "descripcion") || null, archivos,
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

// Los tipos de formato (8b): los agrega, renombra y esconde una administradora.
export async function agregarTipoAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  try {
    await agregarTipo(firmaId, texto(fd, "nombre"));
  } catch (e) {
    return { error: msg(e) };
  }
  alDia(firmaId);
  return { ok: "Tipo agregado." };
}

export async function renombrarTipoAccion(firmaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(id)) return { error: "Ese tipo no existe." };
  try {
    await renombrarTipo(firmaId, id, texto(fd, "nombre"));
  } catch (e) {
    return { error: msg(e) };
  }
  alDia(firmaId);
  return { ok: "Nombre cambiado." };
}

export async function cambiarActivoTipoAccion(firmaId: string, id: string, activo: boolean, _: Estado): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(id)) return { error: "Ese tipo no existe." };
  try {
    await cambiarActivoTipo(firmaId, id, activo);
  } catch (e) {
    return { error: msg(e) };
  }
  alDia(firmaId);
  return { ok: activo ? "Tipo devuelto a la lista." : "Tipo escondido: los formatos que lo tienen lo conservan." };
}

// El tipo de una plantilla de Word (vacío = sin tipo).
export async function cambiarTipoPlantillaAccion(firmaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(id)) return { error: "Esa plantilla no existe." };
  const tipo = texto(fd, "tipo");
  if (tipo && !esUuid(tipo)) return { error: "Ese tipo no existe." };
  try {
    await cambiarTipoPlantilla(firmaId, id, tipo || null);
  } catch (e) {
    return { error: msg(e) };
  }
  alDia(firmaId);
  return { ok: "Tipo guardado." };
}
