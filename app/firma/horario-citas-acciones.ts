"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { db } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import type { Estado } from "../acciones-cuenta";

// El horario de citas lo cambia la administradora (rediseño del 21-dic-2026).

const esHora = (v: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const esFecha = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

export async function guardarHorarioAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId, true);
  const persona = String(fd.get("persona") ?? "");
  if (!esUuid(persona) || !(await equipoDe(firmaId)).some((p) => p.id === persona)) return { error: "Elige de quién es el horario." };
  const dias: { dia: number; desde: string; hasta: string }[] = [];
  for (let dia = 0; dia < 7; dia++) {
    const desde = String(fd.get(`desde${dia}`) ?? ""), hasta = String(fd.get(`hasta${dia}`) ?? "");
    if (!desde && !hasta) continue;
    if (!esHora(desde) || !esHora(hasta) || hasta <= desde) return { error: "En cada día con citas, la hora final tiene que ser después de la inicial." };
    dias.push({ dia, desde, hasta });
  }
  if (!dias.length) return { error: "Deja al menos un día con citas. Para unas vacaciones usa «Días no disponibles»." };
  await db().begin(async (tx) => {
    await tx`UPDATE firmas SET citas_de = ${persona} WHERE id = ${firmaId}`;
    await tx`DELETE FROM horario_citas WHERE firma_id = ${firmaId}`;
    for (const d of dias) await tx`INSERT INTO horario_citas (firma_id, dia, desde, hasta) VALUES (${firmaId}, ${d.dia}, ${d.desde}, ${d.hasta})`;
  });
  revalidatePath(`/firma/${firmaId}/mi-agenda`, "layout");
  return { ok: "Horario guardado." };
}

export async function agregarNoDisponibleAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId, true);
  const desde = String(fd.get("desde") ?? ""), hasta = String(fd.get("hasta") ?? "") || desde;
  const motivo = String(fd.get("motivo") ?? "").trim().slice(0, 200) || null;
  if (!esFecha(desde) || !esFecha(hasta) || hasta < desde) return { error: "Revisa las fechas." };
  await db()`INSERT INTO citas_no_disponible (firma_id, desde, hasta, motivo) VALUES (${firmaId}, ${desde}, ${hasta}, ${motivo})`;
  revalidatePath(`/firma/${firmaId}/mi-agenda`, "layout");
  return { ok: "Guardado." };
}

export async function quitarNoDisponibleAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  await accesoFirma(firmaId, true);
  if (!esUuid(id)) return { error: "No existe." };
  await db()`DELETE FROM citas_no_disponible WHERE id = ${id} AND firma_id = ${firmaId}`;
  revalidatePath(`/firma/${firmaId}/mi-agenda`, "layout");
  return { ok: "Quitado." };
}
