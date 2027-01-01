"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma } from "@/lib/acceso";
import { db } from "@/lib/db";
import { ocultosDe } from "@/lib/inicio-tarjetas";
import type { Estado } from "../acciones-cuenta";

// Cada persona guarda los cuadros de su propio Inicio (fase 2, entrega 13b); nadie cambia el de otra.
export async function guardarCuadrosInicio(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, false);
  const ocultos = ocultosDe(fd.getAll("cuadro").map(String));
  await db()`UPDATE miembros_firma SET inicio_ocultos = ${ocultos} WHERE firma_id = ${firmaId} AND usuario_id = ${usuario.id}`;
  revalidatePath(`/firma/${firmaId}`);
  return { ok: "Tu Inicio quedó guardado." };
}
