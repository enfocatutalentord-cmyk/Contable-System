"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { anotarCobro, leerNota } from "@/lib/cobranza";
import { conEmpresa, mensajeError } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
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
