"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { autorizaPresupuesto, conEmpresa, mensajeError } from "@/lib/db";
import { leerArchivos } from "@/lib/expediente";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { pagarVarios, registrarDeuda } from "@/lib/por-pagar";
import { ErrorPresupuesto, listarDeudas, listarMetas } from "@/lib/presupuesto-metas";
import { agregarPendiente, descartarPendiente } from "@/lib/presupuesto-pendientes";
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

// La fila sale de «Por pagar»: se vuelve a la misma vista del presupuesto con el aviso de lo que quedó registrado.
const volver = (firmaId: string, vista: string, hecho: string) =>
  `/firma/${firmaId}/empire/presupuesto?ver=por-pagar&${/^anio=\d{4}&mes=\d{1,2}$/.test(vista) ? `${vista}&` : ""}${hecho}`;

// Fase 2, entrega 4: pagar de una vez lo marcado en «Por pagar». O se guarda todo o no se guarda nada.
export async function pagarVariosAccion(firmaId: string, vista: string, _: Estado, fd: FormData): Promise<Estado> {
  let pagos: number;
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const origen = texto(fd, "origen"), fecha = texto(fd, "fecha");
    if (!esUuid(origen)) return { error: "Elige de qué cuenta salió el dinero." };
    if (!fechaValida(fecha)) return { error: "La fecha del pago no es válida." };
    const lineas: { clave: string; monto: bigint; interes: bigint }[] = [];
    for (const clave of fd.getAll("clave").map(String)) {
      const monto = leerMonto(texto(fd, `monto:${clave}`)), interes = leerMonto(texto(fd, `interes:${clave}`) || "0");
      if (monto === null || interes === null) return { error: "Revisa los montos: hay uno que no se entiende." };
      lineas.push({ clave, monto: aCentavos(monto), interes: aCentavos(interes) });
    }
    const [archivo] = await leerArchivos(fd, "comprobante", 1);
    const hoy = hoyISO();
    const r = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const r = await pagarVarios(tx, empresaId, usuario.id, {
        origenId: origen, fecha, formaPago: texto(fd, "forma"), referencia: texto(fd, "referencia").slice(0, 60) || null,
        archivo: archivo ?? null, lineas, hoy, deudas: await listarDeudas(tx, hoy), metas: await listarMetas(tx, hoy),
      });
      await bitacora(tx, empresaId, usuario.id, "salida_registrada", { desde: "por_pagar", pagos: r.pagos });
      return r;
    });
    alDia(firmaId, empresaId);
    pagos = r.pagos;
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(volver(firmaId, vista, `pagados=${pagos}&t=${Date.now()}`));
}

// «+ Registrar factura o deuda»: de una sola vez o en cuotas, cada una con su fecha y su monto.
export async function registrarDeudaFacturaAccion(firmaId: string, vista: string, _: Estado, fd: FormData): Promise<Estado> {
  let hecho: string;
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const total = leerMonto(texto(fd, "total")), itbis = leerMonto(texto(fd, "itbis") || "0"), fecha = texto(fd, "fecha"), cuenta = texto(fd, "cuenta");
    if (total === null || itbis === null) return { error: "Escribe el total y el ITBIS como vienen en la factura." };
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    if (!esUuid(cuenta)) return { error: "Elige el tipo de gasto y su cuenta." };
    const fechas = fd.getAll("cuota_fecha").map(String), montos = fd.getAll("cuota_monto").map(String);
    const cuotas: { fecha: string; monto: bigint }[] = [];
    for (const [i, f] of fechas.entries()) {
      const monto = leerMonto(montos[i] ?? "");
      if (!fechaValida(f) || monto === null) return { error: `Revisa la cuota ${i + 1}: su fecha o su monto.` };
      cuotas.push({ fecha: f, monto: aCentavos(monto) });
    }
    const proveedor = texto(fd, "proveedor");
    const [archivo] = await leerArchivos(fd, "archivo", 1);
    const r = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const r = await registrarDeuda(tx, empresaId, usuario.id, {
        proveedorId: esUuid(proveedor) ? proveedor : "", nombre: texto(fd, "nombre").slice(0, 120), rnc: texto(fd, "rnc"), ncf: texto(fd, "ncf"), fecha,
        concepto: texto(fd, "concepto").slice(0, 200), categoria: texto(fd, "categoria").slice(0, 80), cuentaId: cuenta,
        total: aCentavos(total), itbis: aCentavos(itbis), tipoGasto: texto(fd, "tipo_gasto"), archivo: archivo ?? null, cuotas,
      });
      if (r.ncf) await bitacora(tx, empresaId, usuario.id, "compra_registrada", { ncf: r.ncf, desde: "por_pagar" });
      return r;
    });
    alDia(firmaId, empresaId);
    hecho = `registrada=${r.cuotas}&t=${Date.now()}`;
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(volver(firmaId, vista, hecho));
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
