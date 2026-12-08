"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { anotarCobro, leerNota } from "@/lib/cobranza";
import { conEmpresa, mensajeError } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { crearCargoDeActivacion, levantarSuspension } from "@/lib/suspensiones";
import type { Estado } from "../../acciones-cuenta";

// Nota de cobro (reconstrucción, entrega 2b). La escribe quien tiene «registrar» en las cuentas por cobrar de la empresa que factura.
export async function anotarCobroAccion(empresaId: string, clienteId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/cxc");
  if (!esUuid(clienteId)) return { error: "Cliente no válido." };
  const hoy = hoyISO();
  const d = leerNota(fd, hoy);
  if (typeof d === "string") return { error: d };
  try {
    await conEmpresa(empresaId, (tx) => anotarCobro(tx, { empresaId, usuarioId: usuario.id, clienteId, hoy, ...d }));
  } catch (err) {
    return { error: mensajeError(err) };
  }
  revalidatePath(`/e/${empresaId}/cxc`, "layout");
  return { ok: d.seguimiento ? "Nota guardada. El seguimiento quedó en la agenda de ese día." : "Nota guardada." };
}

// Suspensión (reconstrucción 3b): quitarla sin esperar el pago es de quien autoriza (administradora que ve el negocio).
export async function levantarSuspensionAccion(empresaId: string, suspensionId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, autorizaDescuentos } = await exigirPermiso(empresaId, "registrar", "/cxc");
  if (!autorizaDescuentos) return { error: "Solo quien autoriza puede quitar una suspensión." };
  if (!esUuid(suspensionId)) return { error: "Suspensión no válida." };
  try {
    await conEmpresa(empresaId, async (tx) => {
      await levantarSuspension(tx, { usuarioId: usuario.id, suspensionId, motivo: String(fd.get("motivo") ?? ""), hoy: hoyISO() });
      await bitacora(tx, empresaId, usuario.id, "suspension_levantada", { suspensionId });
    });
  } catch (err) {
    return { error: mensajeError(err) };
  }
  revalidatePath("/", "layout");
  return { ok: "Suspensión quitada." };
}

// Por si el cargo de activación no se pudo preparar o se descartó.
export async function hacerCargoAccion(empresaId: string, suspensionId: string): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/cxc");
  if (!esUuid(suspensionId)) return { error: "Suspensión no válida." };
  try {
    await conEmpresa(empresaId, (tx) => crearCargoDeActivacion(tx, { empresaId, usuarioId: usuario.id, suspensionId, hoy: hoyISO() }));
  } catch (err) {
    return { error: mensajeError(err) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: "Cargo de activación preparado en borrador." };
}
