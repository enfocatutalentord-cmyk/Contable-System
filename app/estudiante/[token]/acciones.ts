"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid } from "@/lib/acceso";
import { db, mensajeError, type Tx } from "@/lib/db";
import * as portal from "@/lib/talleres-portal";
import { enlaceDeEncuesta } from "@/lib/talleres-encuestas";
import type { Estado } from "../../acciones-cuenta";

// Lo que hace el estudiante desde su enlace personal. Todo se comprueba contra su propia inscripción.
async function como(token: string, ids: string[], fn: (tx: Tx, empresaId: string, contactoId: string) => Promise<unknown>, ok: string): Promise<Estado> {
  const yo = await portal.estudianteDelEnlace(token);
  if (!yo) return { error: "Su enlace venció. Pida uno nuevo." };
  if (!ids.every(esUuid)) return { error: "Eso ya no existe." };
  try {
    await portal.enEmpresaPublica(yo.empresaId, (tx) => fn(tx, yo.empresaId, yo.contactoId));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/estudiante/${token}`);
  return { ok };
}

export async function asistenciaMia(token: string, inscripcion: string, _: Estado, fd: FormData): Promise<Estado> {
  return como(token, [inscripcion], (tx, e, c) => portal.marcarMiAsistencia(tx, e, c, inscripcion, String(fd.get("codigo") ?? "")), "Asistencia marcada.");
}
export async function entregarTarea(token: string, inscripcion: string, tarea: string, _: Estado, fd: FormData): Promise<Estado> {
  return como(token, [inscripcion, tarea], (tx, e, c) => portal.entregarMiTarea(tx, e, c, inscripcion, tarea, fd), "Su trabajo quedó entregado.");
}
export async function avisarPago(token: string, inscripcion: string, _: Estado, fd: FormData): Promise<Estado> {
  return como(token, [inscripcion], (tx, e, c) => portal.avisarMiPago(tx, e, c, inscripcion, fd), "Recibimos su comprobante. Su saldo baja cuando lo confirmemos.");
}

export async function irALaEncuesta(token: string, inscripcion: string, _: Estado): Promise<Estado> {
  const yo = await portal.estudianteDelEnlace(token);
  if (!yo || !esUuid(inscripcion)) return { error: "Su enlace venció. Pida uno nuevo." };
  let destino: string;
  try {
    destino = await portal.enEmpresaPublica(yo.empresaId, async (tx) => {
      const [i] = await tx<{ edicion_id: string }[]>`SELECT edicion_id FROM taller_inscripciones WHERE id = ${inscripcion} AND contacto_id = ${yo.contactoId}`;
      if (!i) throw new Error("no es suya");
      return enlaceDeEncuesta(tx, yo.empresaId, i.edicion_id, inscripcion);
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  redirect(`/encuesta/${destino}`);
}
