"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { autorizaPresupuesto, conEmpresa, mensajeError } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { cerrarEdicion, deshacerCierre } from "@/lib/talleres-cierre";
import type { Estado } from "../acciones-cuenta";

// Laboratorio de Imperios, entrega 17: cerrar una edición y deshacer el cierre. Solo administradoras.

const txt = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

export async function cerrarEdicionAccion(fid: string, edicion: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId) return { error: "Falta preparar la contabilidad de Empire." };
  if (!esUuid(edicion)) return { error: "Eso ya no existe." };
  const lista = (c: string) => fd.getAll(c).map(String);
  const conceptos = lista("concepto"), montos = lista("monto"), como = lista("como"), nombres = lista("nombre"), cedulas = lista("cedula");
  try {
    await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      await cerrarEdicion(tx, empresaId, usuario.id, {
        edicionId: edicion, fecha: txt(fd, "fecha"), hoy: hoyISO(), motivoDeuda: txt(fd, "motivo_deuda"),
        gastos: conceptos.map((concepto, i) => ({ concepto, monto: montos[i] ?? "", como: como[i] ?? "", nombre: nombres[i] ?? "", cedula: cedulas[i] ?? "" })),
        propiaOrigen: txt(fd, "propia_origen"), propiaDestino: txt(fd, "propia_destino"), sociaCuentaId: txt(fd, "cuenta_socia") || null,
        fondoDestino: txt(fd, "fondo_destino"),
        socia: {
          nombre: txt(fd, "socia_nombre"), cedula: txt(fd, "socia_cedula"), ncf: txt(fd, "socia_ncf"), origen: txt(fd, "socia_origen"),
          formaPago: txt(fd, "socia_forma"), referencia: txt(fd, "socia_referencia") || null,
        },
      });
    });
    revalidatePath(`/firma/${fid}/talleres`, "layout");
    return { ok: "Edición cerrada: quedaron creados los movimientos." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}

export async function deshacerCierreAccion(fid: string, cierre: string, _: Estado): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId || !esUuid(cierre)) return { error: "Eso ya no existe." };
  try {
    await conEmpresa(empresaId, (tx) => deshacerCierre(tx, empresaId, usuario.id, cierre));
    revalidatePath(`/firma/${fid}/talleres`, "layout");
    return { ok: "Se deshizo el cierre." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
