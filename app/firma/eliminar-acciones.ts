"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { eliminarCliente } from "@/lib/eliminar-cliente";
import type { Estado } from "../acciones-cuenta";

// Eliminar un cliente sin movimientos: solo una administradora, escribiendo su nombre.
export async function eliminarClienteAccion(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (!esUuid(empresaId)) return { error: "Ese cliente no existe." };
  let nombre: string;
  try {
    nombre = await eliminarCliente(firmaId, empresaId, usuario.id, String(fd.get("confirmacion") ?? ""));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  redirect(`/firma/${firmaId}/clientes?${new URLSearchParams({ eliminado: nombre })}`);
}
