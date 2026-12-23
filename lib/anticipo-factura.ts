import { ErrorContable } from "./asientos.ts";
import { redondearDiv } from "./calculos.ts";
import type { Tx } from "./db";
import { aCentavos } from "./montos.ts";
import { guardarBorradorFactura, netoDeLinea as netoDe, repartirAnticipo, type DatosFactura, type LineaEntrada } from "./ventas.ts";

// Rediseño, entrega 11: al aprobarse un trabajo se factura el anticipo (por defecto 60 %) y la factura final, por el total, lo resta.
// Así cada peso se declara una sola vez. Corre con la empresa que factura activa.

export type FacturaAnticipo = { id: string; ncf: string | null; estado: string; neto: bigint; total: string; saldo: string | null };

// La factura de anticipo vigente de un trabajo o propuesta. `neto` es lo que la final puede restar: sin impuestos y menos sus notas de crédito.
export async function facturaDeAnticipo(tx: Tx, claves: (string | null | undefined)[]): Promise<FacturaAnticipo | null> {
  const lista = claves.filter(Boolean) as string[];
  if (!lista.length) return null;
  const [f] = await tx<{ id: string; ncf: string | null; estado: string; subtotal: string; notas: string; total: string; saldo: string | null }[]>`
    SELECT f.id, f.ncf, f.estado, f.subtotal::text, f.total::text, s.saldo::text,
           COALESCE((SELECT sum(n.subtotal) FROM facturas n WHERE n.factura_origen_id = f.id AND n.estado = 'emitida' AND NOT n.anulada), 0)::text AS notas
      FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id
     WHERE f.anticipo_de IN ${tx(lista)} AND NOT f.anulada
     ORDER BY f.fecha, f.ncf LIMIT 1`;
  return f ? { id: f.id, ncf: f.ncf, estado: f.estado, neto: aCentavos(f.subtotal) - aCentavos(f.notas), total: f.total, saldo: f.saldo } : null;
}

// Las líneas del anticipo: el porcentaje de cada línea del trabajo, con sus mismos impuestos.
export function lineasDeAnticipo(lineas: LineaEntrada[], pct: bigint /* centésimas de % */): LineaEntrada[] {
  return lineas.map((l) => ({
    servicioId: l.servicioId, unidadId: l.unidadId, impuestoIds: l.impuestoIds, cantidad: 10000n,
    precio: redondearDiv(netoDe(l) * pct, 10000n), descripcion: `Anticipo ${Number(pct) / 100} % · ${l.descripcion}`,
  }));
}

export async function crearFacturaAnticipo(tx: Tx, d: Omit<DatosFactura, "lineas"> & { clave: string; pct: string; lineas: LineaEntrada[] }): Promise<string> {
  const pct = aCentavos(d.pct);
  if (pct <= 0n || pct >= 10000n) throw new ErrorContable("El anticipo es un porcentaje entre 1 y 99. Para cobrar todo, haz la factura normal.");
  if (await facturaDeAnticipo(tx, [d.clave])) throw new ErrorContable("Este trabajo ya tiene su factura de anticipo.");
  const lineas = lineasDeAnticipo(d.lineas, pct);
  const id = await guardarBorradorFactura(tx, { ...d, lineas, autorizaDescuento: false, motivoDescuento: null });
  await tx`UPDATE facturas SET anticipo_de = ${d.clave} WHERE id = ${id}`;
  return id;
}

// Antes de guardar la factura final: si el trabajo tiene anticipo facturado, sus líneas lo restan.
export async function restarAnticipo(tx: Tx, claves: (string | null | undefined)[], lineas: LineaEntrada[]) {
  const a = await facturaDeAnticipo(tx, claves);
  if (!a || a.neto <= 0n) return { lineas, anticipo: null };
  if (a.estado !== "emitida") throw new ErrorContable("La factura del anticipo está en borrador: emítela (o descártala) antes de hacer la factura final.");
  return { lineas: repartirAnticipo(lineas, a.neto), anticipo: a };
}

export const ligarAnticipo = (tx: Tx, facturaFinal: string, a: FacturaAnticipo | null) =>
  a ? tx`UPDATE facturas SET anticipo_factura_id = ${a.id} WHERE id = ${facturaFinal}` : Promise.resolve();
