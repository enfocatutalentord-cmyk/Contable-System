"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa, conUsuario, db } from "@/lib/db";
import { aCentavos, deCentavos, leerMonto } from "@/lib/montos";
import { leerHoras } from "@/lib/rentabilidad";
import type { Estado } from "../acciones-cuenta";

// Rentabilidad (rediseño, entrega 13): lo que la administradora fija para medirla. Solo administradoras que ven el negocio.

const refrescar = (firmaId: string) => revalidatePath(`/firma/${firmaId}/rentabilidad`);

// Un costo fijo por hora (opcional: sin él sale de los gastos) y el margen por debajo del cual un cliente se marca.
export async function guardarAjustesRentabilidad(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, true, true);
  const bruto = String(fd.get("costo_hora") ?? "").trim();
  let valor: string | null = null;
  if (bruto !== "") {
    const m = leerMonto(bruto);
    if (m === null) return { error: "El costo de la hora no es válido." };
    const c = aCentavos(m);
    if (c > 10_000_000n) return { error: "El costo de la hora va hasta RD$100,000." };
    valor = deCentavos(c);
  }
  const margen = String(fd.get("margen") ?? "").trim();
  if (!/^\d{1,3}$/.test(margen) || Number(margen) > 100) return { error: "El margen mínimo va de 0 a 100." };
  await conUsuario(usuario.id, (tx) => tx`UPDATE firmas SET costo_hora = ${valor}, margen_minimo = ${Number(margen)} WHERE id = ${firmaId}`);
  refrescar(firmaId);
  return { ok: "Guardado." };
}

// Tiempo estándar de los servicios de Empire (s_<id>) y de las tareas fijas (t_<id>). Vacío lo quita.
export async function guardarTiempos(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { firma } = await accesoFirma(firmaId, true, true);
  const servicios: [string, number | null][] = [], tareas: [string, number | null][] = [];
  for (const [campo, v] of fd.entries()) {
    const m = /^([st])_(.+)$/.exec(campo);
    if (!m || !esUuid(m[2])) continue;
    const minutos = leerHoras(String(v));
    if (minutos === undefined) return { error: `«${String(v)}» no es un tiempo válido. Escribe horas: 2, 1.5 o 1:30.` };
    (m[1] === "s" ? servicios : tareas).push([m[2], minutos]);
  }
  if (servicios.length && firma.empresa_propia_id) {
    await conEmpresa(firma.empresa_propia_id, async (tx) => {
      for (const [id, minutos] of servicios) await tx`UPDATE servicios SET minutos_estandar = ${minutos} WHERE id = ${id} AND minutos_estandar IS DISTINCT FROM ${minutos}`;
    });
  }
  for (const [id, minutos] of tareas) await db()`UPDATE plantillas_tarea SET minutos_estandar = ${minutos} WHERE id = ${id} AND firma_id = ${firmaId}`;
  refrescar(firmaId);
  return { ok: "Tiempos guardados." };
}

// Sueldo asignado de cada persona del equipo (p_<usuario>): solo sirve para que la hora de cada quien pese distinto.
export async function guardarSueldos(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId, true, true);
  const sueldos: [string, string | null][] = [];
  for (const [campo, v] of fd.entries()) {
    const m = /^p_(.+)$/.exec(campo);
    if (!m || !esUuid(m[1])) continue;
    const t = String(v).trim();
    if (!t) { sueldos.push([m[1], null]); continue; }
    const monto = leerMonto(t);
    if (monto === null || aCentavos(monto) <= 0n) return { error: `«${t}» no es un sueldo válido.` };
    sueldos.push([m[1], monto]);
  }
  for (const [id, sueldo] of sueldos) await db()`UPDATE miembros_firma SET sueldo_mensual = ${sueldo} WHERE firma_id = ${firmaId} AND usuario_id = ${id}`;
  refrescar(firmaId);
  return { ok: "Sueldos guardados." };
}
