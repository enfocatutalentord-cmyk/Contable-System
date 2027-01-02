"use server";

import { headers } from "next/headers";
import { esUuid } from "@/lib/acceso";
import { mensajeError } from "@/lib/db";
import { empresaDeLaWeb, solicitarPorLaWeb } from "@/lib/talleres-portal";
import type { Estado } from "../../acciones-cuenta";

// Pública: «Solicita información» e inscripción desde la web.
export async function solicitarInformacion(fid: string, _: Estado, fd: FormData): Promise<Estado> {
  const e = esUuid(fid) ? await empresaDeLaWeb(fid) : null;
  if (!e) return { error: "Esta página no está disponible." };
  const h = await headers();
  const ip = h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || null;
  try {
    await solicitarPorLaWeb(e.id, fd, ip);
  } catch (err) {
    return { error: mensajeError(err) };
  }
  return { ok: "¡Recibido! Le escribiremos pronto con la información y cómo reservar su cupo." };
}
