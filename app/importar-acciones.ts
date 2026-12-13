"use server";

import { revalidatePath } from "next/cache";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorImportar, esLista, leerLista, MAX_FILAS, type Revisada, type Valores } from "@/lib/importar";
import { contar, importarLista, revisarLista, type Resultado } from "@/lib/importar-db";
import { importarClientesFirma, revisarClientesFirma } from "@/lib/importar-firma";
import { accesoLista } from "./importar-acceso";

export type EstadoImportar = { error?: string; ok?: string; filas?: Revisada[]; datos?: string; resumen?: Resultado };

const frase = (r: Resultado) => [
  r.creados && `${r.creados} ${r.creados === 1 ? "nuevo" : "nuevos"}`, r.actualizados && `${r.actualizados} ${r.actualizados === 1 ? "actualizado" : "actualizados"}`,
  r.omitidos && `${r.omitidos} que ya ${r.omitidos === 1 ? "estaba y se dejó" : "estaban y se dejaron"} igual`,
].filter(Boolean).join(", ");

// Paso 1: leer el archivo y decir qué pasaría. No guarda nada.
export async function revisarArchivo(tipo: string, destino: string, _: EstadoImportar, fd: FormData): Promise<EstadoImportar> {
  if (!esLista(tipo)) return { error: "Esa lista no existe." };
  try {
    const acceso = await accesoLista(tipo, destino);
    const archivo = fd.get("archivo");
    if (!(archivo instanceof File) || !archivo.size) return { error: "Elige el archivo." };
    if (archivo.size > 4 * 1024 * 1024) return { error: "El archivo pasa de 4 MB." };
    const leidas = await leerLista(tipo, new Uint8Array(await archivo.arrayBuffer()));
    const filas = acceso.tipo === "clientes-firma" ? await revisarClientesFirma(destino, leidas) : await conEmpresa(destino, (tx) => revisarLista(tx, acceso.tipo, leidas));
    return { filas, datos: JSON.stringify(leidas), resumen: contar(filas) };
  } catch (e) {
    return { error: e instanceof ErrorImportar ? e.message : mensajeError(e) };
  }
}

// Paso 2: guardar lo revisado. Se vuelve a revisar aquí: lo que manda el navegador no se da por bueno.
export async function guardarImportacion(tipo: string, destino: string, _: EstadoImportar, fd: FormData): Promise<EstadoImportar> {
  if (!esLista(tipo)) return { error: "Esa lista no existe." };
  try {
    const acceso = await accesoLista(tipo, destino);
    const filas = JSON.parse(String(fd.get("datos") ?? "[]")) as { fila: number; datos: Valores }[];
    if (!Array.isArray(filas) || !filas.length || filas.length > MAX_FILAS || filas.some((f) => !f?.datos || Object.values(f.datos).some((v) => typeof v !== "string"))) {
      return { error: "Vuelve a revisar el archivo." };
    }
    const r = acceso.tipo === "clientes-firma"
      ? await importarClientesFirma({ firmaId: destino, usuarioId: acceso.usuario.id, administrador: acceso.firma!.administrador, propiaId: acceso.firma!.empresa_propia_id, filas })
      : await conEmpresa(destino, (tx) => importarLista(tx, acceso.tipo, destino, acceso.usuario.id, filas));
    revalidatePath("/", "layout");
    return { ok: `Importado: ${frase(r) || "no había nada nuevo"}.` };
  } catch (e) {
    return { error: e instanceof ErrorImportar ? e.message : mensajeError(e) };
  }
}
