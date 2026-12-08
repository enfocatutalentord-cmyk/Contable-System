"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { cambiarActivoTipo, ErrorTipo, guardarTipo, leerTipo } from "@/lib/tipos-solicitud";
import type { Estado } from "../acciones-cuenta";

// Reconstrucción 5b: los tipos de solicitud los crea y los cambia una administradora de la firma.

const error = (e: unknown): Estado => ({ error: e instanceof ErrorTipo ? e.message : mensajeError(e) });
const volver = (firmaId: string) => {
  revalidatePath(`/firma/${firmaId}/tipos-solicitud`);
  revalidatePath(`/firma/${firmaId}/solicitudes`);
};

export async function guardarTipoAccion(firmaId: string, tipoId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (tipoId !== null && !esUuid(tipoId)) return { error: "Ese tipo ya no está." };
  try {
    await guardarTipo(firmaId, usuario.id, tipoId, leerTipo(fd));
  } catch (e) {
    return error(e);
  }
  volver(firmaId);
  return { ok: tipoId ? "Guardado. Las solicitudes nuevas salen así." : "Tipo creado." };
}

export async function cambiarActivoTipoAccion(firmaId: string, tipoId: string, activo: boolean, _: Estado): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(tipoId)) return { error: "Ese tipo ya no está." };
  try {
    await cambiarActivoTipo(firmaId, tipoId, activo);
  } catch (e) {
    return error(e);
  }
  volver(firmaId);
  return { ok: activo ? "Devuelto." : "Quitado. Las solicitudes que ya lo usan no cambian." };
}
