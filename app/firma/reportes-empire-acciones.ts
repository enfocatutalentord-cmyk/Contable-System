"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { asentarDeuda, marcarDeudaRegistrada } from "@/lib/deuda-asiento";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

// Reconstrucción 4c: lo que se corrige desde la revisión de la contabilidad. Solo quien autoriza.
async function propia(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  if (!firma.empresa_propia_id) throw new Error("Primero elige la empresa que factura en Contabilidad.");
  return { usuario, empresaId: firma.empresa_propia_id };
}

function alDia(firmaId: string, empresaId: string) {
  revalidatePath(`/firma/${firmaId}/empire/reportes/contabilidad`);
  revalidatePath(`/firma/${firmaId}/empire/presupuesto`);
  revalidatePath(`/e/${empresaId}`, "layout");
}

export async function asentarDeudaAccion(firmaId: string, deudaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresaId } = await propia(firmaId);
  const contra = String(fd.get("contra") ?? ""), fecha = String(fd.get("fecha") ?? "");
  if (!esUuid(deudaId)) return { error: "La deuda no existe." };
  if (!esUuid(contra)) return { error: "Elige contra qué cuenta entra la deuda." };
  if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
  try {
    const a = await conEmpresa(empresaId, (tx) => asentarDeuda(tx, empresaId, usuario.id, deudaId, { contraId: contra, fecha }));
    alDia(firmaId, empresaId);
    return { ok: `Asiento n.º ${a.numero} hecho.` };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}

export async function deudaRegistradaAccion(firmaId: string, deudaId: string, _: Estado): Promise<Estado> {
  const { usuario, empresaId } = await propia(firmaId);
  if (!esUuid(deudaId)) return { error: "La deuda no existe." };
  try {
    await conEmpresa(empresaId, (tx) => marcarDeudaRegistrada(tx, empresaId, usuario.id, deudaId));
    alDia(firmaId, empresaId);
    return { ok: "Anotada como ya registrada." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
