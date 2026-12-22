"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { enviarMensaje, ErrorChat, marcarLeido } from "@/lib/chat";
import { conUsuario, mensajeError } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { crearTareaSuelta, ErrorTarea } from "@/lib/tareas";
import type { Estado } from "../acciones-cuenta";

// Chat interno del equipo. Lo usa el equipo de la firma, no los usuarios de los clientes.
async function delEquipo(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) throw new ErrorChat("El chat es del equipo de la firma.");
  return { usuario, firma };
}

export async function enviarMensajeChat(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario } = await delEquipo(firmaId);
    await enviarMensaje(firmaId, usuario.id, String(fd.get("texto") ?? ""));
  } catch (e) {
    if (e instanceof ErrorChat) return { error: e.message };
    throw e;
  }
  revalidatePath(`/firma/${firmaId}/chat`);
  return { ok: "" };
}

// Lo llama la pantalla al abrir el chat con mensajes nuevos.
export async function marcarLeidoChat(firmaId: string): Promise<void> {
  try {
    const { usuario, firma } = await delEquipo(firmaId);
    const clientes = await clientesDeFirma(firmaId, usuario.id, firma.administrador, true);
    await marcarLeido(firmaId, usuario.id, clientes.map((c) => c.id));
  } catch (e) {
    if (!(e instanceof ErrorChat)) throw e;
  }
}
