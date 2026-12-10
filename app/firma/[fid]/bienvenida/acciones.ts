"use server";

import { revalidatePath } from "next/cache";
import type { Estado } from "@/app/acciones-cuenta";
import { accesoFirma } from "@/lib/acceso";
import { guardarListas, PARA, type Para } from "@/lib/bienvenida";

export async function guardarBienvenida(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId); // solo administradoras
  await guardarListas(firmaId, Object.fromEntries((Object.keys(PARA) as Para[]).map((p) => [p, String(fd.get(p) ?? "")])));
  revalidatePath(`/firma/${firmaId}/bienvenida`);
  return { ok: "Guardado." };
}
