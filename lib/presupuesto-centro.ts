import { ErrorContable } from "./asientos.ts";
import { listarCuentasBancarias } from "./bancos.ts";
import { registrarPago } from "./compras.ts";
import { comprasPendientesAl, type CompraPendiente } from "./cxp.ts";
import type { Tx } from "./db";
import { aCentavos } from "./montos.ts";
import { saldosDeBancos, type SaldoBanco } from "./presupuesto-metas.ts";
import { cuentasParaSalida } from "./salidas.ts";
import type { UsoBanco } from "./uso-banco.ts";
import { tasaDeTexto } from "./ventas.ts";

// Rediseño por menú, entrega E (1-dic-2026): el presupuesto como centro. Desde ahí se ve lo que hay que pagar y se paga, y cómo está
// cada cuenta de banco contra su estado de cuenta. Es el mismo registro de Compras, Pagos y Bancos, visto en una sola pantalla.

export type CompraPorPagar = CompraPendiente & {
  categoria: string; // la categoría del presupuesto (o la cuenta) de su línea más grande
  noDirecto: string | null; // por qué no se paga de un toque desde el presupuesto; null si sí se puede
};

export async function comprasPorPagar(tx: Tx): Promise<CompraPorPagar[]> {
  const pendientes = await comprasPendientesAl(tx, "9999-12-31");
  if (!pendientes.length) return [];
  const info = await tx<{ id: string; tipo: string; retenciones: number; categoria: string | null }[]>`
    SELECT c.id, c.tipo_comprobante AS tipo, cardinality(p.retenciones)::int AS retenciones,
           (SELECT COALESCE((SELECT k.nombre FROM presupuesto_categorias k WHERE k.cuenta_id = cu.id AND k.lista = 'oficina'
                              ORDER BY k.activa DESC, k.orden, k.nombre LIMIT 1), cu.nombre)
              FROM lineas_compra l JOIN cuentas cu ON cu.id = l.cuenta_id WHERE l.compra_id = c.id ORDER BY l.subtotal DESC, l.orden LIMIT 1) AS categoria
      FROM compras c JOIN proveedores p ON p.id = c.proveedor_id WHERE c.id = ANY(${pendientes.map((c) => c.id)}::uuid[])`;
  const de = new Map(info.map((i) => [i.id, i]));
  return pendientes
    .map((c) => {
      const i = de.get(c.id)!;
      const noDirecto = c.moneda !== "DOP" ? "está en dólares"
        : i.retenciones > 0 || i.tipo === "B11" || i.tipo === "E41" ? "lleva retenciones" : null;
      return { ...c, categoria: i.categoria ?? "Sin categoría", noDirecto };
    })
    .sort((a, b) => a.vence.localeCompare(b.vence) || a.proveedor.localeCompare(b.proveedor));
}

// Pagar completa una factura de suplidor desde el presupuesto (en pesos y sin retenciones; las demás se pagan en su pantalla).
export async function pagarDesdePresupuesto(
  tx: Tx, empresaId: string, usuarioId: string, compraId: string,
  d: { origenId: string; fecha: string; formaPago: string; referencia?: string | null; monto?: bigint }, // sin monto, todo el saldo
): Promise<{ numero: number; monto: bigint; proveedor: string }> {
  await tx`SELECT 1 FROM compras WHERE id = ${compraId} FOR UPDATE`;
  const c = (await comprasPorPagar(tx)).find((x) => x.id === compraId);
  if (!c) throw new ErrorContable("Esa factura ya no está por pagar.");
  if (c.noDirecto) throw new ErrorContable(`Esta factura ${c.noDirecto}: regístrale el pago en Pagos.`);
  if (!(await cuentasParaSalida(tx)).efectivo.some((x) => x.id === d.origenId)) throw new ErrorContable("Elige el banco o la caja en pesos de donde sale el dinero.");
  const monto = d.monto ?? c.saldo;
  if (monto <= 0n || monto > c.saldo) throw new ErrorContable("El pago no puede pasar de lo que falta de la factura.");
  const [{ proveedor_id }] = await tx<{ proveedor_id: string }[]>`SELECT proveedor_id FROM compras WHERE id = ${compraId}`;
  const numero = await registrarPago(tx, {
    empresaId, usuarioId, proveedorId: proveedor_id, fecha: d.fecha, moneda: "DOP", tasa: tasaDeTexto("1"), cuentaOrigenId: d.origenId,
    formaPago: d.formaPago, referencia: d.referencia ?? null, notas: "Pagado desde el presupuesto", pagado: monto, retenciones: [],
    aplicaciones: [{ compraId, monto }],
  });
  return { numero, monto, proveedor: c.proveedor };
}

export type BancoPresupuesto = SaldoBanco & {
  // null: esa cuenta no está registrada en Bancos (por ejemplo, la caja).
  banco: { id: string; saldo: bigint; al: string | null; pendientes: number; cerrado: string | null; uso: UsoBanco | null } | null;
};

// Cada cuenta de efectivo con su saldo en la contabilidad y, si está en Bancos, lo que dice el estado de cuenta y hasta dónde está cuadrada.
export async function bancosDelPresupuesto(tx: Tx, desde: string, hasta: string): Promise<BancoPresupuesto[]> {
  const saldos = await saldosDeBancos(tx, desde, hasta);
  const registradas = await listarCuentasBancarias(tx);
  const cierres = new Map((await tx<{ cuenta: string; periodo: string }[]>`
    SELECT cuenta_bancaria_id AS cuenta, max(periodo) AS periodo FROM cierres_conciliacion GROUP BY 1`).map((c) => [c.cuenta, c.periodo]));
  return saldos.map((s) => {
    const b = registradas.find((x) => x.cuenta_id === s.id && x.activa);
    return {
      ...s,
      banco: b ? {
        id: b.id, saldo: aCentavos(b.saldo_banco), al: b.ultimo, pendientes: b.pendientes, cerrado: cierres.get(b.id) ?? null, uso: b.uso,
      } : null,
    };
  });
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
export const nombrePeriodo = (periodo: string) => `${MESES[Number(periodo.slice(4, 6)) - 1]} ${periodo.slice(0, 4)}`;

// En qué quedó la conciliación de una cuenta, en palabras: qué falta o hasta qué mes cuadra.
export function estadoDeBanco(b: NonNullable<BancoPresupuesto["banco"]>): { texto: string; bien: boolean; periodo: string | null } {
  if (!b.al) return { texto: "Falta importar el estado de cuenta", bien: false, periodo: null };
  const periodo = b.al.slice(0, 4) + b.al.slice(5, 7);
  if (b.pendientes > 0) return { texto: `${b.pendientes} ${b.pendientes === 1 ? "movimiento" : "movimientos"} por conciliar`, bien: false, periodo };
  if (b.cerrado && b.cerrado >= periodo) return { texto: `Cuadrada hasta ${nombrePeriodo(b.cerrado)}`, bien: true, periodo };
  return { texto: `Falta cerrar ${nombrePeriodo(periodo)}`, bien: false, periodo };
}
