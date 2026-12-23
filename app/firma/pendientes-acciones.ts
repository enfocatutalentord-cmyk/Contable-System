"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { autorizaPresupuesto, conEmpresa, mensajeError } from "@/lib/db";
import { aCentavos, leerMonto } from "@/lib/montos";
import { pagarDesdePresupuesto } from "@/lib/presupuesto-centro";
import { ErrorPresupuesto } from "@/lib/presupuesto-metas";
import { agregarPendiente, descartarPendiente, marcarPagado } from "@/lib/presupuesto-pendientes";
import { fechaValida } from "@/lib/reportes";
import { registrarSalida } from "@/lib/salidas";
import type { Estado } from "../acciones-cuenta";

// Lo que se paga y se gasta desde el presupuesto (rediseño por menú, entrega E): anotar un gasto —por pagar o ya pagado— y pagar las
// facturas de los suplidores. Solo administradores, como el presupuesto.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof ErrorPresupuesto ? e.message : e instanceof Error && !("code" in e) ? e.message : mensajeError(e));

async function propia(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  if (!firma.empresa_propia_id) throw new ErrorPresupuesto("Primero elige la empresa que factura en Contabilidad.");
  return { usuario, empresaId: firma.empresa_propia_id };
}

const alDia = (firmaId: string, empresaId: string) => {
  revalidatePath(`/firma/${firmaId}/empire/presupuesto`);
  revalidatePath(`/e/${empresaId}`, "layout");
};

// Un gasto de oficina: si todavía no se paga queda en «Por pagar»; si ya se pagó se registra su salida (con su asiento) de una vez.
export async function anotarGastoAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const monto = leerMonto(texto(fd, "monto"));
    if (monto === null || aCentavos(monto) <= 0n) return { error: "Escribe el monto." };
    const fecha = texto(fd, "fecha");
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    const cuenta = texto(fd, "cuenta");
    if (cuenta && !esUuid(cuenta)) return { error: "Elige la cuenta de la lista." };
    const categoria = texto(fd, "categoria").slice(0, 80) || null;
    const descripcion = texto(fd, "descripcion").slice(0, 300) || null;
    if (texto(fd, "pagado") !== "si") {
      await conEmpresa(empresaId, (tx) => agregarPendiente(tx, empresaId, usuario.id, {
        tipo: "oficina", fecha, categoria, descripcion, monto: aCentavos(monto), cuentaId: cuenta,
      }));
      alDia(firmaId, empresaId);
      return { ok: "Anotado en «Por pagar». No resta del presupuesto ni del banco hasta que lo pagues." };
    }
    const origen = texto(fd, "origen");
    if (!esUuid(origen)) return { error: "Elige de qué banco o caja salió el dinero." };
    const s = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const s = await registrarSalida(tx, empresaId, usuario.id, {
        tipo: "oficina", fecha, origenId: origen, destinoId: cuenta, monto: aCentavos(monto), categoria, descripcion,
        referencia: texto(fd, "referencia").slice(0, 80) || null,
      });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { salida: s.id });
      return s;
    });
    alDia(firmaId, empresaId);
    return { ok: `Gasto pagado: salida n.º ${s.numero}, asiento n.º ${s.asiento}.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

// Al pagar, la fila sale de «Por pagar»: se vuelve a la misma vista del presupuesto con el aviso de lo que quedó registrado.
const volver = (firmaId: string, vista: string, hecho: string) =>
  `/firma/${firmaId}/empire/presupuesto?ver=por-pagar&${/^anio=\d{4}&mes=\d{1,2}$/.test(vista) ? `${vista}&` : ""}${hecho}`;

// Pagar completa una factura de suplidor: queda el pago en Compras, su asiento y la deuda rebajada.
export async function pagarCompraAccion(firmaId: string, vista: string, compraId: string, _: Estado, fd: FormData): Promise<Estado> {
  let numero: number;
  try {
    const { usuario, empresaId } = await propia(firmaId);
    if (!esUuid(compraId)) return { error: "La factura no existe." };
    const origen = texto(fd, "origen"), fecha = texto(fd, "fecha");
    if (!esUuid(origen)) return { error: "Elige de qué banco o caja sale el dinero." };
    if (!fechaValida(fecha)) return { error: "La fecha del pago no es válida." };
    const r = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      return pagarDesdePresupuesto(tx, empresaId, usuario.id, compraId, {
        origenId: origen, fecha, formaPago: texto(fd, "forma"), referencia: texto(fd, "referencia").slice(0, 80) || null,
      });
    });
    alDia(firmaId, empresaId);
    numero = r.numero;
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(volver(firmaId, vista, `pago=${numero}`));
}

export async function marcarPagadoAccion(firmaId: string, vista: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  let numero: number;
  try {
    const { usuario, empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "El gasto no existe." };
    const origen = texto(fd, "origen"), fecha = texto(fd, "fecha");
    if (!esUuid(origen)) return { error: "Elige de dónde salió el dinero." };
    if (!fechaValida(fecha)) return { error: "La fecha del pago no es válida." };
    const s = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const s = await marcarPagado(tx, empresaId, usuario.id, id, { origenId: origen, fecha, referencia: texto(fd, "referencia").slice(0, 80) || null });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { salida: s.id, gastoPendiente: id });
      return s;
    });
    alDia(firmaId, empresaId);
    numero = s.numero;
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(volver(firmaId, vista, `salida=${numero}`));
}

// 4b: pagar la cuota de una deuda desde «Por pagar». El monto se puede cambiar; si trae intereses, esos son gasto y el resto baja la deuda.
export async function pagarCuotaAccion(firmaId: string, vista: string, deudaId: string, _: Estado, fd: FormData): Promise<Estado> {
  let numero: number;
  try {
    const { usuario, empresaId } = await propia(firmaId);
    if (!esUuid(deudaId)) return { error: "La deuda no existe." };
    const origen = texto(fd, "origen"), fecha = texto(fd, "fecha");
    const monto = leerMonto(texto(fd, "monto")), interes = leerMonto(texto(fd, "interes") || "0");
    if (monto === null || aCentavos(monto) <= 0n) return { error: "Escribe cuánto se pagó." };
    if (interes === null) return { error: "Los intereses no son válidos." };
    if (!esUuid(origen)) return { error: "Elige de qué banco o caja sale el dinero." };
    if (!fechaValida(fecha)) return { error: "La fecha del pago no es válida." };
    const s = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const s = await registrarSalida(tx, empresaId, usuario.id, {
        tipo: "deuda", fecha, origenId: origen, destinoId: "", monto: aCentavos(monto), interes: aCentavos(interes), deudaId,
        referencia: texto(fd, "referencia").slice(0, 80) || null,
      });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { salida: s.id, deuda: deudaId });
      return s;
    });
    alDia(firmaId, empresaId);
    numero = s.numero;
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(volver(firmaId, vista, `salida=${numero}`));
}

export async function descartarPendienteAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "El gasto no existe." };
    await conEmpresa(empresaId, (tx) => descartarPendiente(tx, id));
    revalidatePath(`/firma/${firmaId}/empire/presupuesto`);
    return { ok: "Gasto pendiente descartado." };
  } catch (e) {
    return { error: msg(e) };
  }
}
