"use server";

import { db, mensajeError, type Tx } from "@/lib/db";
import { ErrorAula } from "@/lib/talleres-aula";
import { responder } from "@/lib/talleres-encuestas";
import type { Estado } from "../../acciones-cuenta";

// La encuesta se responde sin sesión: el enlace es el permiso y sirve una sola vez.
export async function responderEncuesta(token: string, total: number, _: Estado, fd: FormData): Promise<Estado> {
  const respuestas = Array.from({ length: Math.min(Math.max(total, 0), 60) }, (_, n) => String(fd.get(`p${n}`) ?? ""));
  try {
    const r = await db().begin((tx) => responder(tx as unknown as Tx, token, respuestas));
    return { ok: r ? `¡Gracias! Su resultado es «${r.nombre}». ${r.descripcion}` : "¡Gracias! Recibimos sus respuestas." };
  } catch (e) {
    return { error: e instanceof ErrorAula ? e.message : mensajeError(e) };
  }
}
