"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma } from "@/lib/acceso";
import { db, mensajeError } from "@/lib/db";
import { generarTareasDeImpuestos } from "@/lib/impuestos-por-iguala";
import { hoyISO } from "@/lib/montos";
import type { Estado } from "../acciones-cuenta";

// Enciende o apaga lo automático de la firma (fase 2, entrega 13d). Solo administradoras.
export async function guardarAutomaticos(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  try {
    await db()`UPDATE firmas SET impuestos_por_iguala = ${fd.get("impuestos") === "on"}, recordar_pendientes = ${fd.get("recordar") === "on"} WHERE id = ${firmaId}`;
    const { creadas } = await generarTareasDeImpuestos(firmaId, hoyISO());
    revalidatePath(`/firma/${firmaId}`, "layout");
    return { ok: creadas ? `Guardado. Se crearon ${creadas} tareas de impuestos de este mes.` : "Guardado." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
