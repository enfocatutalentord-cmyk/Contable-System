"use server";

import { revalidatePath } from "next/cache";
import type { Estado } from "@/app/acciones-cuenta";
import { accesoFirma, esUuid, exigirPermiso } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { ErrorBienvenida, guardarListas, guardarManual, guardarTipoNegocio, PARA, ponerTipoNegocio, type Para } from "@/lib/bienvenida";

export async function guardarBienvenida(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId); // solo administradoras
  await guardarListas(firmaId, Object.fromEntries((Object.keys(PARA) as Para[]).map((p) => [p, String(fd.get(p) ?? "")])));
  revalidatePath(`/firma/${firmaId}/bienvenida`);
  return { ok: "Guardado." };
}

const fallo = (e: unknown): Estado => ({ error: e instanceof ErrorBienvenida ? e.message : mensajeError(e) });

export async function guardarNegocio(firmaId: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  if (id && !esUuid(id)) return { error: "Dato no válido." };
  try {
    await guardarTipoNegocio(firmaId, { id, nombre: String(fd.get("nombre") ?? ""), gastos: String(fd.get("gastos") ?? "") });
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/firma/${firmaId}/bienvenida`);
  return { ok: "Guardado." };
}

export async function subirManual(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  const f = fd.get("manual");
  if (!(f instanceof File) || !f.size) return { error: "Elige el PDF del manual." };
  try {
    await guardarManual(firmaId, f.name, new Uint8Array(await f.arrayBuffer()));
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/firma/${firmaId}/bienvenida`);
  return { ok: "Manual guardado." };
}

export async function elegirNegocio(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  if (!esUuid(empresaId)) return { error: "Cliente no válido." };
  const { empresa } = await exigirPermiso(empresaId, "empresa");
  if (empresa.firma_id !== firmaId) return { error: "Ese cliente no es de esta firma." };
  const tipo = String(fd.get("tipo_negocio") ?? "");
  if (tipo && !esUuid(tipo)) return { error: "Dato no válido." };
  try {
    await ponerTipoNegocio(firmaId, empresaId, tipo || null);
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/e/${empresaId}/empresa`);
  return { ok: "Guardado." };
}
