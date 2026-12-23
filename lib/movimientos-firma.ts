import type { Tx } from "./db.ts";
import { aCentavos } from "./montos.ts";

// Rediseño de la firma, entrega 12: «Movimientos», todo lo que entró y salió de los bancos y la caja, sea cual sea la pantalla donde se
// registró. Sale de los asientos: es el mismo registro de la contabilidad.

export const TIPOS_MOVIMIENTO: Record<string, string> = {
  cobro: "Cobro de factura", anticipo: "Anticipo", cargo: "Cargo a cliente", devolucion: "Devolución", pago: "Pago a suplidor", salida: "Gasto o salida",
  banco: "Desde el banco", manual: "Asiento a mano", liquidacion: "Liquidación a la socia", cierre: "Cierre", compra: "Compra", factura: "Factura",
};

export type Movimiento = {
  asientoId: string; numero: number; fecha: string; tipo: string; concepto: string; bancoId: string; banco: string; monto: bigint;
  categoria: string | null; ncf: string | null;
};

export async function movimientosDeBancos(
  tx: Tx, f: { desde: string; hasta: string; tipo: string | null; bancoId: string | null; categoria: string | null },
): Promise<Movimiento[]> {
  const filas = await tx<(Omit<Movimiento, "monto"> & { monto: string })[]>`
    SELECT * FROM (
      SELECT a.id AS "asientoId", a.numero, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.origen AS tipo, a.concepto, c.id AS "bancoId", c.nombre AS banco,
             sum(l.debe - l.haber)::text AS monto,
             (SELECT s.categoria FROM salidas s WHERE s.asiento_id = a.id LIMIT 1) AS categoria,
             (SELECT string_agg(DISTINCT co.ncf, ', ') FROM pagos p JOIN aplicaciones_pago ap ON ap.pago_id = p.id JOIN compras co ON co.id = ap.compra_id
               WHERE p.asiento_id = a.id) AS ncf
        FROM asientos a JOIN lineas_asiento l ON l.asiento_id = a.id JOIN cuentas c ON c.id = l.cuenta_id
       WHERE a.estado = 'contabilizado' AND a.fecha BETWEEN ${f.desde} AND ${f.hasta}
         AND (c.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id))
         AND (${f.tipo}::text IS NULL OR a.origen = ${f.tipo}) AND (${f.bancoId}::uuid IS NULL OR c.id = ${f.bancoId}::uuid)
       GROUP BY a.id, c.id, c.nombre
    ) m
    WHERE ${f.categoria}::text IS NULL OR m.categoria = ${f.categoria}
    ORDER BY m.fecha DESC, m.numero DESC LIMIT 500`;
  return filas.map((x) => ({ ...x, monto: aCentavos(x.monto) }));
}
