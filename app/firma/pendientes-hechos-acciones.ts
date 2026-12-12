"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { veAlertas } from "@/lib/alertas-resumen";
import { db, mensajeError } from "@/lib/db";
import { tipoPorContenido } from "@/lib/documentos";
import { hoyISO } from "@/lib/montos";
import { pendientesDeUsuario } from "@/lib/pendientes";
import { claveDe } from "@/lib/pendientes-reglas";
import type { Estado } from "../acciones-cuenta";

// Lo que se hizo fuera del sistema se marca terminado con un comentario y, si se quiere, una foto (ajustes del 11-dic-2026).
export async function terminarPendiente(firmaId: string, clave: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return { error: "Los pendientes son del equipo de la firma." };
  const comentario = String(fd.get("comentario") ?? "").trim().slice(0, 500);
  if (!comentario) return { error: "Escribe qué se hizo." };
  try {
    // Solo se termina lo que de verdad está en la lista de esta persona.
    const p = (await pendientesDeUsuario(firmaId, usuario.id, veAlertas(firma), hoyISO())).find((x) => claveDe(x) === clave);
    if (!p) return { error: "Ese pendiente ya no está en tu lista." };
    let foto: Buffer | null = null, tipo: string | null = null;
    const f = fd.get("foto");
    if (f instanceof File && f.size > 0) {
      if (f.size > 4 * 1024 * 1024) return { error: "La foto no puede pasar de 4 MB." };
      foto = Buffer.from(await f.arrayBuffer());
      tipo = tipoPorContenido(foto);
      if (!tipo) return { error: "La constancia debe ser una foto o un PDF." };
    }
    await db()`
      INSERT INTO pendientes_terminados (firma_id, clave, cliente, texto, comentario, foto, foto_tipo, usuario_id)
      VALUES (${firmaId}, ${clave}, ${p.cliente}, ${p.texto}, ${comentario}, ${foto}, ${tipo}, ${usuario.id})
      ON CONFLICT (firma_id, clave) DO NOTHING`;
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Terminado." };
}

export async function devolverPendiente(firmaId: string, id: string, _: Estado): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId, false);
  if (!esUuid(id) || await soloCliente(firmaId, usuario.id)) return { error: "Datos no válidos." };
  await db()`DELETE FROM pendientes_terminados WHERE id = ${id} AND firma_id = ${firmaId} AND (${veAlertas(firma)} OR usuario_id = ${usuario.id})`;
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Volvió a la lista." };
}
