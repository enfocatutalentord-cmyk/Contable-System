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

// Lo que Patricia le asigna al equipo (entrega D): queda como tarea de esa persona y se ve en el chat. Solo administradoras.
export async function asignarEnElChat(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId); // solo administradoras
  const persona = String(fd.get("persona") ?? ""), que = String(fd.get("que") ?? ""), fecha = String(fd.get("fecha") ?? "");
  const hora = String(fd.get("hora") ?? "") || null, empresa = String(fd.get("empresa") ?? "");
  try {
    if (!esUuid(persona)) return { error: "Elige a quién se le asigna." };
    const empresaId = empresa && esUuid(empresa) ? empresa : null;
    await conUsuario(usuario.id, (tx) => crearTareaSuelta(tx, { firmaId, tipo: "asignada", titulo: que, fecha, hora, responsableId: persona, empresaId, creadoPor: usuario.id }));
    const nombre = (await equipoDe(firmaId)).find((p) => p.id === persona)?.nombre ?? "el equipo";
    await enviarMensaje(firmaId, usuario.id, `Asignado a ${nombre}: ${que.trim()} · para el ${fecha.split("-").reverse().join("/")}${hora ? ` a las ${hora}` : ""}.`,
      { empresaId, enlace: `/firma/${firmaId}/tareas?mes=${fecha.slice(0, 7)}` });
  } catch (e) {
    if (e instanceof ErrorTarea || e instanceof ErrorChat) return { error: e.message };
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Asignado: ya está en sus tareas y en el chat." };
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
