import { esFrecuencia, fechaCuota, type Frecuencia } from "./cuotas.ts";
import type { Tx } from "./db.ts";
import { aCentavos, deCentavos } from "./montos.ts";
import { ErrorPresupuesto } from "./presupuesto-metas.ts";

// Rediseño de la firma, entrega 12: el plan de pagos. Lo fijo se escribe una vez: entra solo al presupuesto de cada mes y cada fecha cae en
// «Por pagar». Al registrar el pago queda como cualquier gasto, con su asiento.

export type LineaPlan = {
  id: string; nombre: string; proveedorId: string | null; proveedor: string | null; categoria: string; cuentaId: string; cuenta: string;
  bancoId: string | null; monto: bigint; frecuencia: Frecuencia; primera: string; hasta: string | null; desde: string;
};

export async function listarPlan(tx: Tx): Promise<LineaPlan[]> {
  const f = await tx<(Omit<LineaPlan, "monto"> & { monto: string })[]>`
    SELECT p.id, p.nombre, p.proveedor_id AS "proveedorId", pr.nombre AS proveedor, p.categoria, p.cuenta_id AS "cuentaId",
           c.codigo || ' · ' || c.nombre AS cuenta, p.banco_id AS "bancoId", p.monto::text, p.frecuencia,
           to_char(p.primera, 'YYYY-MM-DD') AS primera, to_char(p.hasta, 'YYYY-MM-DD') AS hasta, to_char(p.desde, 'YYYY-MM-DD') AS desde
      FROM plan_pagos p JOIN cuentas c ON c.id = p.cuenta_id LEFT JOIN proveedores pr ON pr.id = p.proveedor_id
     WHERE p.activo ORDER BY lower(p.nombre)`;
  return f.map((x) => ({ ...x, monto: aCentavos(x.monto) }));
}

// Las fechas de pago de una línea, hasta «limite» (inclusive).
export function fechasDePago(p: { primera: string; hasta: string | null; desde: string; frecuencia: Frecuencia }, limite: string): string[] {
  const tope = p.hasta && p.hasta < limite ? p.hasta : limite;
  const fechas: string[] = [];
  for (let n = 0; n < 2000; n++) {
    const f = fechaCuota(p.primera, n, p.frecuencia);
    if (f > tope) break;
    if (f >= p.desde) fechas.push(f);
  }
  return fechas;
}

// Lo que se ve en «Por pagar»: todo lo de este mes y lo de los próximos 7 días.
export function horizonte(hoy: string): string {
  const [a, m, d] = hoy.split("-").map(Number);
  const finMes = new Date(Date.UTC(a, m, 0)).toISOString().slice(0, 10);
  const enSiete = new Date(Date.UTC(a, m - 1, d + 7)).toISOString().slice(0, 10);
  return finMes > enSiete ? finMes : enSiete;
}

// Crea los pagos pendientes que ya tocan. Lo que ya se pagó o descartó no vuelve a salir.
export async function prepararPlan(tx: Tx, empresaId: string, usuarioId: string, hoy: string): Promise<number> {
  let creados = 0;
  for (const p of await listarPlan(tx)) {
    for (const fecha of fechasDePago(p, horizonte(hoy))) {
      const r = await tx`
        INSERT INTO gastos_pendientes (empresa_id, tipo, fecha, categoria, descripcion, monto, cuenta_destino_id, creado_por, plan_id, vence)
        VALUES (${empresaId}, 'oficina', ${fecha}, ${p.categoria}, ${p.nombre}, ${deCentavos(p.monto)}, ${p.cuentaId}, ${usuarioId}, ${p.id}, ${fecha})
        ON CONFLICT (plan_id, vence) WHERE plan_id IS NOT NULL DO NOTHING RETURNING id`;
      creados += r.length;
    }
  }
  return creados;
}

export type DatosPlan = {
  nombre: string; proveedorId: string | null; categoria: string; cuentaId: string; bancoId: string | null; monto: bigint;
  frecuencia: string; primera: string; hasta: string | null;
};

// Crea o cambia una línea. Un cambio rehace lo que falta por pagar de este mes en adelante; lo pagado y lo atrasado no se tocan.
export async function guardarPlan(tx: Tx, empresaId: string, usuarioId: string, hoy: string, id: string | null, d: DatosPlan): Promise<string> {
  const nombre = d.nombre.trim().slice(0, 120), categoria = d.categoria.trim();
  if (!nombre) throw new ErrorPresupuesto("Escribe el nombre del pago.");
  if (!categoria) throw new ErrorPresupuesto("Elige la categoría.");
  if (!d.cuentaId) throw new ErrorPresupuesto("Elige la cuenta de gasto.");
  if (d.monto <= 0n) throw new ErrorPresupuesto("Escribe el monto.");
  if (!esFrecuencia(d.frecuencia)) throw new ErrorPresupuesto("Elige cada cuánto se paga.");
  if (!d.primera) throw new ErrorPresupuesto("Escribe la fecha del primer pago.");
  if (d.hasta && d.hasta < d.primera) throw new ErrorPresupuesto("La fecha «hasta» no puede ser antes del primer pago.");
  const inicioMes = `${hoy.slice(0, 7)}-01`;
  if (id) {
    const r = await tx`
      UPDATE plan_pagos SET nombre = ${nombre}, proveedor_id = ${d.proveedorId}, categoria = ${categoria}, cuenta_id = ${d.cuentaId},
             banco_id = ${d.bancoId}, monto = ${deCentavos(d.monto)}, frecuencia = ${d.frecuencia}, primera = ${d.primera}, hasta = ${d.hasta}
       WHERE id = ${id} AND activo RETURNING id`;
    if (!r.length) throw new ErrorPresupuesto("Ese pago ya no está en el plan.");
    await tx`DELETE FROM gastos_pendientes WHERE plan_id = ${id} AND estado = 'pendiente' AND vence >= ${inicioMes}`;
  } else {
    [{ id }] = await tx<{ id: string }[]>`
      INSERT INTO plan_pagos (empresa_id, nombre, proveedor_id, categoria, cuenta_id, banco_id, monto, frecuencia, primera, hasta, desde, creado_por)
      VALUES (${empresaId}, ${nombre}, ${d.proveedorId}, ${categoria}, ${d.cuentaId}, ${d.bancoId}, ${deCentavos(d.monto)}, ${d.frecuencia},
              ${d.primera}, ${d.hasta}, ${inicioMes}, ${usuarioId})
      RETURNING id`;
  }
  await prepararPlan(tx, empresaId, usuarioId, hoy);
  return id!;
}

// Quitar una línea: deja de generarse y salen los pagos que todavía no vencen; lo atrasado se queda para pagarlo o descartarlo.
export async function quitarPlan(tx: Tx, id: string, hoy: string) {
  const r = await tx`UPDATE plan_pagos SET activo = false WHERE id = ${id} AND activo RETURNING id`;
  if (!r.length) throw new ErrorPresupuesto("Ese pago ya no está en el plan.");
  await tx`DELETE FROM gastos_pendientes WHERE plan_id = ${id} AND estado = 'pendiente' AND vence >= ${hoy}`;
}

// El pago previsto que llegó con factura con NCF: deja de estar pendiente, porque ahora manda la factura.
export async function reemplazarPorCompra(tx: Tx, pendienteId: string, compraId: string) {
  const r = await tx`UPDATE gastos_pendientes SET estado = 'descartado', compra_id = ${compraId} WHERE id = ${pendienteId} AND estado = 'pendiente' RETURNING id`;
  if (!r.length) throw new ErrorPresupuesto("Ese gasto ya no está pendiente.");
}
