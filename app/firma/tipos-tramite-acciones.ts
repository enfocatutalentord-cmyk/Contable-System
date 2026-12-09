"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { ErrorTipo } from "@/lib/tipos-solicitud";
import { cambiarActivoTipoTramite, ErrorTipoTramite, guardarTipoTramite, leerTipoTramite } from "@/lib/tipos-tramite";
import type { Estado } from "../acciones-cuenta";

// Reconstrucción 6a: los tipos de trámite los crea y los cambia una administradora de la firma.

const error = (e: unknown): Estado => ({ error: e instanceof ErrorTipoTramite || e instanceof ErrorTipo ? e.message : mensajeError(e) });
const volver = (firmaId: string) => {
  revalidatePath(`/firma/${firmaId}/tipos-tramite`);
  revalidatePath(`/firma/${firmaId}/tramites`);
};

export async function guardarTipoTramiteAccion(firmaId: string, tipoId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (tipoId !== null && !esUuid(tipoId)) return { error: "Ese tipo ya no está." };
  try {
    await guardarTipoTramite(firmaId, usuario.id, tipoId, leerTipoTramite(fd));
  } catch (e) {
    return error(e);
  }
  volver(firmaId);
  return { ok: tipoId ? "Guardado. Los trámites nuevos salen así." : "Tipo creado." };
}

export async function cambiarActivoTipoTramiteAccion(firmaId: string, tipoId: string, activo: boolean, _: Estado): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(tipoId)) return { error: "Ese tipo ya no está." };
  try {
    await cambiarActivoTipoTramite(firmaId, tipoId, activo);
  } catch (e) {
    return error(e);
  }
  volver(firmaId);
  return { ok: activo ? "Devuelto." : "Quitado. Los trámites que ya se crearon no cambian." };
}
