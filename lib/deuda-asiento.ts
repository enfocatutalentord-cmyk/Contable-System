import { bitacora, ErrorContable, insertarAsiento } from "./asientos.ts";
import type { Tx } from "./db.ts";
import { aCentavos, verMonto } from "./montos.ts";

// Reconstrucción 4c: una deuda del negocio cargada en el presupuesto entra a la contabilidad con su asiento: debe a la cuenta que
// corresponda (el banco donde cayó el préstamo, lo que se compró, el gasto, o la cuenta de apertura si ya se debía) y haber a la del préstamo.

export type CuentaContra = { id: string; codigo: string; nombre: string; tipo: string };

export const cuentasContra = (tx: Tx) => tx<CuentaContra[]>`
  SELECT id, codigo, nombre, tipo FROM cuentas WHERE de_detalle AND activa AND tipo IN ('activo', 'costo', 'gasto', 'patrimonio') ORDER BY codigo`;

type FilaDeuda = { acreedor: string; de_negocio: boolean; balance_inicial: string; cuenta_prestamo_id: string | null; hecho: boolean };

async function deudaParaAsiento(tx: Tx, deudaId: string): Promise<FilaDeuda> {
  const [d] = await tx<FilaDeuda[]>`
    SELECT d.acreedor, d.de_negocio, d.balance_inicial::text, d.cuenta_prestamo_id,
           (d.registrada OR (d.asiento_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM asientos r WHERE r.revierte_a = d.asiento_id AND r.estado = 'contabilizado'))) AS hecho
      FROM deudas_presupuesto d WHERE d.id = ${deudaId} FOR UPDATE`;
  if (!d) throw new ErrorContable("La deuda no existe.");
  if (!d.de_negocio || !d.cuenta_prestamo_id) throw new ErrorContable("Solo las deudas del negocio van a la contabilidad.");
  if (d.hecho) throw new ErrorContable("Esa deuda ya está en la contabilidad.");
  return d;
}

export async function asentarDeuda(tx: Tx, empresaId: string, usuarioId: string, deudaId: string, d: { contraId: string; fecha: string }) {
  const x = await deudaParaAsiento(tx, deudaId);
  const monto = aCentavos(x.balance_inicial);
  if (monto <= 0n) throw new ErrorContable("La deuda no tiene monto.");
  if (!(await cuentasContra(tx)).some((c) => c.id === d.contraId)) throw new ErrorContable("Elige contra qué cuenta entra la deuda.");
  const a = await insertarAsiento(tx, {
    empresaId, usuarioId, fecha: d.fecha, origen: "manual", juntar: false, concepto: `Deuda con ${x.acreedor}`.slice(0, 300),
    lineas: [
      { cuentaId: d.contraId, debe: monto, haber: 0n, descripcion: `Deuda con ${x.acreedor}` },
      { cuentaId: x.cuenta_prestamo_id!, debe: 0n, haber: monto, descripcion: x.acreedor },
    ],
  });
  await tx`UPDATE deudas_presupuesto SET asiento_id = ${a.id} WHERE id = ${deudaId}`;
  await bitacora(tx, empresaId, usuarioId, "deuda_asentada", { acreedor: x.acreedor, monto: verMonto(monto) });
  return a;
}

// Ya estaba en la contabilidad por otro lado (una compra, un asiento de apertura): no se hace otro asiento.
export async function marcarDeudaRegistrada(tx: Tx, empresaId: string, usuarioId: string, deudaId: string) {
  const x = await deudaParaAsiento(tx, deudaId);
  await tx`UPDATE deudas_presupuesto SET registrada = true WHERE id = ${deudaId}`;
  await bitacora(tx, empresaId, usuarioId, "deuda_ya_registrada", { acreedor: x.acreedor });
}
