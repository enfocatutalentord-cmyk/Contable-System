import { ErrorContable } from "./asientos.ts";
import { pendientesAl, type FacturaPendiente } from "./cxc.ts";
import type { Tx } from "./db";
import { huella, nombreSeguro, TAMANO_MAXIMO, tipoPorContenido } from "./documentos.ts";
import { deCentavos, verMonto } from "./montos.ts";
import { registrarCobro, type RetencionCobro } from "./ventas.ts";

// «El cliente pagó» en un solo paso (rediseño por menú, entrega B): se marca qué facturas paga, cuánto entró y se sube el voucher. El
// cobro baja lo que debe empezando por la factura más vieja y el voucher queda como soporte del recibo.

// Cuánto va a cada factura: se llena primero la de vencimiento más antiguo.
export function repartirPago(facturas: Pick<FacturaPendiente, "id" | "vence" | "ncf" | "saldo">[], monto: bigint): { facturaId: string; monto: bigint }[] {
  if (monto <= 0n) throw new ErrorContable("Escribe cuánto pagó el cliente.");
  const total = facturas.reduce((s, f) => s + f.saldo, 0n);
  if (monto > total) {
    throw new ErrorContable(`El pago (RD$${verMonto(deCentavos(monto))}) pasa de lo pendiente en las facturas marcadas (RD$${verMonto(deCentavos(total))}). Marca más facturas o registra lo que sobra como anticipo.`);
  }
  let queda = monto;
  const r: { facturaId: string; monto: bigint }[] = [];
  for (const f of [...facturas].sort((a, b) => a.vence.localeCompare(b.vence) || a.ncf.localeCompare(b.ncf))) {
    if (queda <= 0n) break;
    const toca = queda < f.saldo ? queda : f.saldo;
    r.push({ facturaId: f.id, monto: toca });
    queda -= toca;
  }
  return r;
}

export type Voucher = { nombre: string; bytes: Uint8Array };

export function revisarVoucher(v: Voucher | null): string {
  if (!v || !v.bytes.length) throw new ErrorContable("Sube el voucher del pago (foto o PDF).");
  if (v.bytes.length > TAMANO_MAXIMO) throw new ErrorContable("El voucher pasa de 25 MB. Toma la foto con menos calidad o comprímelo.");
  const tipo = tipoPorContenido(v.bytes);
  if (!tipo) throw new ErrorContable("El voucher debe ser una foto (JPG o PNG) o un PDF.");
  return tipo;
}

// Registra el cobro y guarda el voucher en la misma transacción (corre en conEmpresa, en la empresa que factura). En pesos.
export async function registrarPagoConVoucher(tx: Tx, d: {
  empresaId: string; usuarioId: string; clienteId: string; facturaIds: string[]; fecha: string; forma: string; recibido: bigint;
  retenciones: RetencionCobro[]; cuentaDestinoId: string | null; referencia: string | null; voucher: Voucher | null;
}): Promise<{ numero: number; aplicado: bigint }> {
  const tipo = revisarVoucher(d.voucher);
  const marcadas = new Set(d.facturaIds);
  const facturas = (await pendientesAl(tx, "9999-12-31", d.clienteId)).filter((f) => marcadas.has(f.id) && f.moneda === "DOP");
  if (!facturas.length) throw new ErrorContable("Marca al menos una factura pendiente de este cliente.");
  const retenido = d.retenciones.reduce((s, r) => s + r.monto, 0n);
  const aplicaciones = repartirPago(facturas, d.recibido + retenido);
  const numero = await registrarCobro(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId: d.clienteId, fecha: d.fecha, moneda: "DOP", tasa: 10000n, cuentaDestinoId: d.cuentaDestinoId,
    formaPago: d.forma, referencia: d.referencia, notas: null, recibido: d.recibido, retenciones: d.retenciones, aplicaciones,
  });
  const [{ id }] = await tx<{ id: string }[]>`SELECT id FROM cobros WHERE numero = ${numero}`;
  const v = d.voucher!;
  await tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, descripcion, subido_por)
    VALUES (${d.empresaId}, 'cobro', ${id}, ${nombreSeguro(v.nombre)}, ${tipo}, ${v.bytes.length}, ${huella(v.bytes)}, ${Buffer.from(v.bytes)},
            'Voucher del pago', ${d.usuarioId})`;
  return { numero, aplicado: d.recibido + retenido };
}
