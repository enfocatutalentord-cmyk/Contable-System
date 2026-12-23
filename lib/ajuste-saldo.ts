import { ErrorContable, insertarAsiento } from "./asientos.ts";
import type { Tx } from "./db.ts";
import { aCentavos, verMonto } from "./montos.ts";

// Rediseño de la firma, entrega 12: «Ajustar saldo». Se escribe lo que dice el banco y el sistema hace el asiento por la diferencia contra
// la cuenta elegida (comisiones, intereses ganados…). Es un asiento normal: si hay un error se reversa.
export async function ajustarSaldo(tx: Tx, empresaId: string, usuarioId: string, d: { cuentaId: string; contraId: string; fecha: string; saldoBanco: bigint }) {
  const [c] = await tx<{ nombre: string }[]>`
    SELECT c.nombre FROM cuentas c
     WHERE c.id = ${d.cuentaId} AND c.de_detalle AND c.activa AND (c.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id))
       AND NOT EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id AND b.moneda <> 'DOP')`;
  if (!c) throw new ErrorContable("Solo se ajusta el saldo de un banco o caja en pesos.");
  const [contra] = await tx<{ nombre: string }[]>`SELECT nombre FROM cuentas WHERE id = ${d.contraId} AND de_detalle AND activa AND tipo IN ('gasto', 'ingreso')`;
  if (!contra) throw new ErrorContable("Elige contra qué cuenta va la diferencia.");
  const [{ saldo }] = await tx<{ saldo: string }[]>`
    SELECT COALESCE(sum(l.debe - l.haber), 0)::text AS saldo FROM lineas_asiento l JOIN asientos a ON a.id = l.asiento_id
     WHERE l.cuenta_id = ${d.cuentaId} AND a.estado = 'contabilizado' AND a.fecha <= ${d.fecha}`;
  const dif = d.saldoBanco - aCentavos(saldo);
  if (dif === 0n) throw new ErrorContable("El saldo del sistema ya es ese: no hay nada que ajustar.");
  const monto = dif > 0n ? dif : -dif;
  const linea = (cuentaId: string, debe: boolean) => ({ cuentaId, debe: debe ? monto : 0n, haber: debe ? 0n : monto, descripcion: "Ajuste al saldo del banco", unidadId: null });
  const asiento = await insertarAsiento(tx, {
    empresaId, usuarioId, fecha: d.fecha, concepto: `Ajuste de saldo: ${c.nombre} (el banco dice ${d.saldoBanco < 0n ? "-" : ""}${verMonto(d.saldoBanco < 0n ? -d.saldoBanco : d.saldoBanco)})`,
    referencia: null, origen: "manual", juntar: false, lineas: [linea(d.cuentaId, dif > 0n), linea(d.contraId, dif < 0n)],
  });
  return { numero: asiento.numero!, diferencia: dif };
}
