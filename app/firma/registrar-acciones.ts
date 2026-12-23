"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { autorizaPresupuesto, conEmpresa, mensajeError, type Tx } from "@/lib/db";
import { leerArchivos } from "@/lib/expediente";
import { aCentavos, hoyISO, leerMonto, verMonto } from "@/lib/montos";
import { guardarPlan, quitarPlan } from "@/lib/plan-pagos";
import { copiarMesAnterior } from "@/lib/presupuesto";
import { agregarPendiente } from "@/lib/presupuesto-pendientes";
import { registrarFacturaRapida } from "@/lib/registrar-factura";
import { fechaValida } from "@/lib/reportes";
import { registrarSalida, type DatosSalida } from "@/lib/salidas";
import type { Estado } from "../acciones-cuenta";

// Rediseño de la firma, entrega 12: lo que se anota desde «+ Registrar» y el plan de pagos. Como el presupuesto, solo quien administra.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof Error && !("code" in e) ? e.message : mensajeError(e));
const centavos = (v: string) => { const m = leerMonto(v); return m === null ? null : aCentavos(m); };
const opcional = (v: string) => (v && esUuid(v) ? v : null);

async function propia(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  if (!firma.empresa_propia_id) throw new Error("Primero elige la empresa que factura en Contabilidad.");
  return { usuario, empresaId: firma.empresa_propia_id };
}

const alDia = (firmaId: string, empresaId: string) => {
  revalidatePath(`/firma/${firmaId}/empire/presupuesto`, "layout");
  revalidatePath(`/e/${empresaId}`, "layout");
};

async function salida(firmaId: string, fd: FormData, datos: Omit<DatosSalida, "monto" | "fecha" | "origenId" | "referencia">, hecho: string): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const monto = centavos(texto(fd, "monto")), fecha = texto(fd, "fecha"), origenId = texto(fd, "origen");
    if (monto === null || monto <= 0n) return { error: "Escribe el monto." };
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    if (!esUuid(origenId)) return { error: "Elige de qué banco o caja sale el dinero." };
    const s = await conEmpresa(empresaId, async (tx: Tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const s = await registrarSalida(tx, empresaId, usuario.id, { ...datos, monto, fecha, origenId, referencia: texto(fd, "referencia").slice(0, 80) || null });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { salida: s.id });
      return s;
    });
    alDia(firmaId, empresaId);
    return { ok: `${hecho}: salida n.º ${s.numero}, asiento n.º ${s.asiento}.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function registrarPersonalAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const socia = texto(fd, "socia");
  if (!esUuid(socia)) return { error: "Elige la cuenta corriente de la socia." };
  return salida(firmaId, fd, { tipo: "personal", destinoId: socia, categoria: texto(fd, "categoria").slice(0, 80) || null, descripcion: texto(fd, "descripcion").slice(0, 300) || null }, "Gasto personal anotado");
}

export async function registrarTraspasoAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const destino = texto(fd, "destino");
  if (!esUuid(destino)) return { error: "Elige la cuenta a la que va el dinero." };
  return salida(firmaId, fd, { tipo: "traspaso", destinoId: destino, descripcion: texto(fd, "descripcion").slice(0, 300) || null }, "Traspaso anotado");
}

export async function registrarDeudaAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const deudaId = texto(fd, "deuda");
  if (!esUuid(deudaId)) return { error: "Elige la deuda." };
  const interes = centavos(texto(fd, "interes") || "0");
  if (interes === null) return { error: "Los intereses no son válidos." };
  return salida(firmaId, fd, { tipo: "deuda", destinoId: "", deudaId, interes }, "Pago de la deuda anotado");
}

// Un pago que falta por hacer; si se repite, entra al plan de pagos.
export async function registrarPorPagarAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const monto = centavos(texto(fd, "monto")), fecha = texto(fd, "fecha"), categoria = texto(fd, "categoria").slice(0, 80), cuenta = texto(fd, "cuenta");
    const descripcion = texto(fd, "descripcion").slice(0, 120), repite = texto(fd, "repite");
    if (monto === null || monto <= 0n) return { error: "Escribe el monto." };
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    if (!categoria || !esUuid(cuenta)) return { error: "Elige la categoría y su cuenta." };
    if (repite) {
      await conEmpresa(empresaId, (tx) => guardarPlan(tx, empresaId, usuario.id, hoyISO(), null, {
        nombre: descripcion || categoria, proveedorId: opcional(texto(fd, "proveedor")), categoria, cuentaId: cuenta, bancoId: null, monto,
        frecuencia: repite, primera: fecha, hasta: fechaValida(texto(fd, "hasta")) ? texto(fd, "hasta") : null,
      }));
      alDia(firmaId, empresaId);
      return { ok: "Anotado en el plan de pagos: cada fecha saldrá sola en «Por pagar» y en el presupuesto." };
    }
    await conEmpresa(empresaId, (tx) => agregarPendiente(tx, empresaId, usuario.id, { tipo: "oficina", fecha, categoria, descripcion: descripcion || null, monto, cuentaId: cuenta }));
    alDia(firmaId, empresaId);
    return { ok: "Anotado en «Por pagar». No resta del presupuesto ni del banco hasta que lo pagues." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function registrarFacturaAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const total = centavos(texto(fd, "total")), itbis = centavos(texto(fd, "itbis") || "0"), fecha = texto(fd, "fecha"), cuenta = texto(fd, "cuenta");
    if (total === null || itbis === null) return { error: "Escribe el total y el ITBIS como vienen en la factura." };
    if (!fechaValida(fecha)) return { error: "La fecha de la factura no es válida." };
    if (!esUuid(cuenta)) return { error: "Elige la categoría y su cuenta." };
    const pagado = texto(fd, "pagado") === "si";
    const fechaPago = texto(fd, "fecha_pago"), origen = texto(fd, "origen");
    if (pagado && (!esUuid(origen) || !fechaValida(fechaPago))) return { error: "Di de qué banco o caja salió el dinero y qué día." };
    const [archivo] = await leerArchivos(fd, "archivo", 1);
    const r = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const r = await registrarFacturaRapida(tx, empresaId, usuario.id, {
        proveedorId: opcional(texto(fd, "proveedor")) ?? "", nombre: texto(fd, "nombre"), rnc: texto(fd, "rnc"), ncf: texto(fd, "ncf"), fecha,
        concepto: texto(fd, "concepto"), cuentaId: cuenta, total, itbis, tipoGasto: texto(fd, "tipo_gasto"),
        pago: pagado ? { origenId: origen, fecha: fechaPago, formaPago: texto(fd, "forma") || "02", referencia: texto(fd, "referencia").slice(0, 80) || null } : null,
        vence: fechaValida(texto(fd, "vence")) ? texto(fd, "vence") : fecha, archivo: archivo ?? null, pendienteId: opcional(texto(fd, "pendiente")),
      });
      await bitacora(tx, empresaId, usuario.id, "compra_registrada", { compra: r.compraId, desde: "presupuesto" });
      return r;
    });
    alDia(firmaId, empresaId);
    return { ok: r.pago ? `Factura ${r.ncf} registrada y pagada (RD$${verMonto(total)}).` : `Factura ${r.ncf} registrada: quedó en «Por pagar» y va al 606.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function guardarPlanAccion(firmaId: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    if (id && !esUuid(id)) return { error: "Ese pago no existe." };
    const monto = centavos(texto(fd, "monto"));
    if (monto === null || monto <= 0n) return { error: "Escribe el monto." };
    const categoria = texto(fd, "categoria").slice(0, 80), primera = texto(fd, "primera"), hasta = texto(fd, "hasta");
    if (!fechaValida(primera)) return { error: "Escribe la fecha del primer pago." };
    if (hasta && !fechaValida(hasta)) return { error: "La fecha «hasta» no es válida." };
    await conEmpresa(empresaId, async (tx) => {
      // La cuenta sale de la categoría; solo se pide si la categoría todavía no tiene.
      const [c] = await tx<{ cuenta_id: string | null }[]>`SELECT cuenta_id FROM presupuesto_categorias WHERE lista = 'oficina' AND lower(btrim(nombre)) = lower(btrim(${categoria}))`;
      if (!c) throw new Error("Elige la categoría de la lista.");
      const cuentaId = opcional(texto(fd, "cuenta")) ?? c.cuenta_id;
      if (!cuentaId) throw new Error("Esa categoría no tiene cuenta todavía: créasela en «Gastos de la oficina».");
      await guardarPlan(tx, empresaId, usuario.id, hoyISO(), id, {
        nombre: texto(fd, "nombre"), proveedorId: opcional(texto(fd, "proveedor")), categoria, cuentaId, bancoId: opcional(texto(fd, "banco")),
        monto, frecuencia: texto(fd, "frecuencia"), primera, hasta: hasta || null,
      });
    });
    alDia(firmaId, empresaId);
    return { ok: id ? "Cambiado: vale desde este mes; lo ya pagado no se toca." : "Agregado al plan de pagos." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function quitarPlanAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!esUuid(id)) return { error: "Ese pago no existe." };
    await conEmpresa(empresaId, (tx) => quitarPlan(tx, id, hoyISO()));
    alDia(firmaId, empresaId);
    return { ok: "Quitado del plan." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function copiarMesAccion(firmaId: string, anio: number, mes: number, _: Estado): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId);
    if (!Number.isInteger(anio) || !Number.isInteger(mes) || mes < 1 || mes > 12) return { error: "El mes no es válido." };
    const n = await conEmpresa(empresaId, (tx) => copiarMesAnterior(tx, empresaId, anio, mes));
    alDia(firmaId, empresaId);
    return { ok: n ? `Se copiaron ${n} montos del mes anterior. Lo que ya estaba escrito no se tocó.` : "No había montos nuevos que copiar del mes anterior." };
  } catch (e) {
    return { error: msg(e) };
  }
}
