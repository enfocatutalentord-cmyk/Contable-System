"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { generarReporte } from "@/lib/reporte-generar";
import type { Estado } from "../acciones-cuenta";

export async function generarUnoAccion(firmaId: string, empresaId: string, periodo: string, _: Estado): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bitacora");
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(periodo)) return { error: "Período no válido." };
  try {
    await conEmpresa(empresaId, (tx) => generarReporte(tx, empresaId, periodo, usuario.id, hoyISO()));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "PDF generado." };
}

// «Generar todos»: el PDF de cada cliente activo del mes que todavía no lo tiene.
export async function generarTodosAccion(firmaId: string, periodo: string, _: Estado): Promise<Estado> {
  const { firma, usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return { error: "Solo para el equipo de la firma." };
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(periodo)) return { error: "Período no válido." };
  const clientes = (await clientesDeFirma(firmaId, usuario.id, firma.administrador)).filter((c) => c.activa && !c.propia && c.estado_cliente !== "prospecto");
  let generados = 0;
  const fallos: string[] = [];
  for (const c of clientes) {
    try { await exigirPermiso(c.id, "registrar", "/bitacora"); } catch { continue; } // donde no puede registrar, no se genera
    try {
      if (await conEmpresa(c.id, (tx) => generarReporte(tx, c.id, periodo, usuario.id, hoyISO()))) generados++;
    } catch (e) {
      fallos.push(`${c.nombre}: ${mensajeError(e)}`);
    }
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  if (fallos.length) return { error: `Se generaron ${generados}. No se pudo con: ${fallos.join("; ")}` };
  return { ok: generados ? `Se generaron ${generados} reportes.` : "Todos ya estaban generados." };
}
