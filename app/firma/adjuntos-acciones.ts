"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { eliminarPendiente, ErrorAdjunto, guardarAdjuntos, quitarAdjunto, type Destino } from "@/lib/adjuntos-agenda";
import { mensajeError } from "@/lib/db";
import { ErrorExpediente, leerArchivos } from "@/lib/expediente";
import { clientesDeFirma } from "@/lib/firma";
import { ErrorSubida } from "@/lib/subidas";
import type { Estado } from "../acciones-cuenta";

async function quien(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) throw new ErrorAdjunto("La agenda es del equipo de la firma.");
  return { firmaId, usuarioId: usuario.id, administrador: firma.administrador,
    empresas: (await clientesDeFirma(firmaId, usuario.id, firma.administrador)).map((c) => c.id) };
}

const fallo = (e: unknown): Estado => {
  if (e && typeof e === "object" && "digest" in e) throw e; // redirecciones de permisos
  return { error: e instanceof ErrorAdjunto || e instanceof ErrorExpediente || e instanceof ErrorSubida ? e.message : mensajeError(e) };
};

async function hacer(firmaId: string, ok: string, fn: (q: Awaited<ReturnType<typeof quien>>) => Promise<unknown>): Promise<Estado> {
  try {
    await fn(await quien(firmaId));
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok };
}

export async function adjuntarAccion(firmaId: string, destino: Destino, _: Estado, fd: FormData): Promise<Estado> {
  if (!esUuid(destino.id) || !["tarea", "cita", "plantilla"].includes(destino.tipo)) return { error: "No se pudo adjuntar aquí." };
  return hacer(firmaId, "Guardado.", async (q) => guardarAdjuntos(q, destino, await leerArchivos(fd, "archivo")));
}

export async function quitarAdjuntoAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  if (!esUuid(id)) return { error: "Ese archivo no existe." };
  return hacer(firmaId, "Quitado.", (q) => quitarAdjunto(q, id));
}

export async function eliminarPendienteAccion(firmaId: string, tareaId: string, _: Estado): Promise<Estado> {
  if (!esUuid(tareaId)) return { error: "Ese pendiente no existe." };
  return hacer(firmaId, "Eliminado.", (q) => eliminarPendiente(firmaId, q.usuarioId, tareaId));
}
