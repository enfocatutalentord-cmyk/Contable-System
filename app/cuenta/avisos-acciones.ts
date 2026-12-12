"use server";

import { exigirUsuario } from "@/lib/auth";
import { guardarSuscripcion, quitarSuscripcion } from "@/lib/avisos";

export async function activarAvisos(s: { endpoint: string; p256dh: string; auth: string }): Promise<boolean> {
  const usuario = await exigirUsuario();
  return guardarSuscripcion(usuario.id, { endpoint: String(s.endpoint), p256dh: String(s.p256dh), auth: String(s.auth) });
}

export async function desactivarAvisos(endpoint: string): Promise<void> {
  const usuario = await exigirUsuario();
  await quitarSuscripcion(usuario.id, String(endpoint));
}
