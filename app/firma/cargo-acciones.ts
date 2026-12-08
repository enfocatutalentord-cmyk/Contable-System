"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { cuentaDeLaAplicacion, ErrorCargo, leerPorcentajeCargo } from "@/lib/cargo-aplicacion";
import { conEmpresa, conUsuario, mensajeError } from "@/lib/db";
import { aCentavos, hoyISO, leerMonto, verMonto } from "@/lib/montos";
import { fechaValida } from "@/lib/reportes";
import { registrarSalida } from "@/lib/salidas";
import type { Estado } from "../acciones-cuenta";

// Prioridad 3 · P3b: el porcentaje del cargo por la aplicación (uno para toda la firma). Solo administradoras. Lo ya facturado no cambia: cada factura
// guarda el porcentaje con el que se hizo.
export async function guardarPorcentajeCargo(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, true, true);
  let pct: string;
  try {
    pct = leerPorcentajeCargo(String(fd.get("porcentaje") ?? ""));
  } catch (e) {
    if (e instanceof ErrorCargo) return { error: e.message };
    throw e;
  }
  await conUsuario(usuario.id, (tx) => tx`UPDATE firmas SET cargo_aplicacion = ${pct} WHERE id = ${firmaId}`);
  revalidatePath(`/firma/${firmaId}/empire/cargo-aplicacion`);
  return { ok: Number(pct) === 0 ? "Quedó en 0 %: no se suma cargo a las facturas nuevas." : `Cargo guardado: ${Number(pct)} % para las facturas nuevas.` };
}

// 4c: anotar el traspaso del 10 % a la cuenta de la aplicación. El dinero se pasa en el banco; aquí queda su asiento.
export async function pasarALaAplicacionAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId) return { error: "Primero elige la empresa que factura en Contabilidad." };
  const t = (c: string) => String(fd.get(c) ?? "").trim();
  const origen = t("origen"), fecha = t("fecha"), monto = leerMonto(t("monto"));
  if (!esUuid(origen)) return { error: "Elige de qué banco sale el dinero." };
  if (!fechaValida(fecha)) return { error: "La fecha del traspaso no es válida." };
  if (monto === null || aCentavos(monto) <= 0n) return { error: "Escribe cuánto se pasó." };
  try {
    const numero = await conEmpresa(empresaId, async (tx) => {
      const { cuenta } = await cuentaDeLaAplicacion(tx, hoyISO());
      if (!cuenta) throw new ErrorCargo("Primero marca en Bancos cuál es la cuenta de la aplicación.");
      const s = await registrarSalida(tx, empresaId, usuario.id, {
        tipo: "traspaso", fecha, origenId: origen, destinoId: cuenta.id, monto: aCentavos(monto),
        descripcion: "El 10 % de la aplicación", referencia: t("referencia").slice(0, 80) || null,
      });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { salida: s.id });
      return s.numero;
    });
    revalidatePath(`/firma/${firmaId}/empire/cargo-aplicacion`);
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: `Anotado: RD$${verMonto(monto)} a la cuenta de la aplicación (salida n.º ${numero}).` };
  } catch (e) {
    return { error: e instanceof ErrorCargo ? e.message : mensajeError(e) };
  }
}
