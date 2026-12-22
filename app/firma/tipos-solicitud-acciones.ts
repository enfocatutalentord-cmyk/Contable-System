"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa, db, mensajeError } from "@/lib/db";
import { ErrorSolicitud, unirTipos } from "@/lib/solicitudes";
import { cambiarActivoTipo, ErrorTipo, guardarTipo, leerTipo } from "@/lib/tipos-solicitud";
import type { Estado } from "../acciones-cuenta";

// Reconstrucción 5b: los tipos de solicitud los crea y los cambia una administradora de la firma.

const error = (e: unknown): Estado => ({ error: e instanceof ErrorTipo || e instanceof ErrorSolicitud ? e.message : mensajeError(e) });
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

export async function unirTiposAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  const sobra = String(fd.get("sobra") ?? ""), queda = String(fd.get("queda") ?? "");
  if (!esUuid(sobra) || !esUuid(queda)) return { error: "Elige los dos tipos." };
  try {
    const clientes = await db()<{ id: string }[]>`SELECT id FROM empresas WHERE firma_id = ${firmaId}`;
    await unirTipos(firmaId, sobra, queda, async (hacer) => { for (const c of clientes) await conEmpresa(c.id, hacer); });
  } catch (e) {
    return error(e);
  }
  volver(firmaId);
  return { ok: "Unidos." };
}
