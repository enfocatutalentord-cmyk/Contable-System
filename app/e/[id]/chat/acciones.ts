"use server";

import { revalidatePath } from "next/cache";
import type { Estado } from "@/app/acciones-cuenta";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { ErrorChat } from "@/lib/chat";
import { escribirAlChat } from "@/lib/chat-cliente";
import { conEmpresa } from "@/lib/db";
import { puede } from "@/lib/permisos";

export async function escribirEnChatCliente(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa, permisos } = await accesoEmpresa(empresaId);
  const cliente = await soloCliente(empresa.firma_id, usuario.id);
  // Del equipo escribe quien trabaja con ese cliente; quien solo mira (la supervisión, por ejemplo) no.
  if (!cliente && !puede(permisos, "registrar") && !puede(permisos, "adjuntar")) return { error: "No tienes permiso para escribirle a este cliente." };
  try {
    await conEmpresa(empresaId, (tx) => escribirAlChat(tx, { empresaId, autorId: usuario.id, autor: usuario.nombre, deEquipo: !cliente, texto: String(fd.get("texto") ?? "") }));
  } catch (e) {
    if (e instanceof ErrorChat) return { error: e.message };
    throw e;
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: "Enviado." };
}
