import { alMes, planDeCuotas, type Frecuencia } from "./cuotas.ts";
import type { Tx } from "./db.ts";
import { aCentavos } from "./montos.ts";
import { fechasDePago, listarPlan } from "./plan-pagos.ts";

// Lo que el Registro ya dejó comprometido cada mes de un año, sin escribirlo a mano: las cuotas de los planes de deuda aprobados, lo que
// se aparta para cada meta de ahorro y los pagos fijos del plan. Devuelve doce montos por lista y, de los pagos fijos, los de cada categoría.
export async function planDelAnio(tx: Tx, anio: number): Promise<{ deuda: bigint[]; ahorro: bigint[]; oficina: Map<string, bigint[]> }> {
  const deuda = Array<bigint>(12).fill(0n), ahorro = Array<bigint>(12).fill(0n);
  const deudas = await tx<{ inicial: string; cuota: string; frecuencia: Frecuencia; primera: string }[]>`
    SELECT balance_inicial::text AS inicial, pago_mensual::text AS cuota, frecuencia, to_char(primera_cuota, 'YYYY-MM-DD') AS primera
      FROM deudas_presupuesto WHERE activa AND aprobada AND de_negocio AND primera_cuota IS NOT NULL`;
  for (const d of deudas) {
    for (const c of planDeCuotas(d.primera, aCentavos(d.inicial), aCentavos(d.cuota), d.frecuencia)) {
      if (Number(c.fecha.slice(0, 4)) === anio) deuda[Number(c.fecha.slice(5, 7)) - 1] += c.monto;
    }
  }
  // Se aparta desde el mes en que se creó la meta hasta el de su fecha objetivo, si la tiene.
  const metas = await tx<{ aporte: string; frecuencia: Frecuencia; desde: string; hasta: string | null }[]>`
    SELECT aporte::text, frecuencia, to_char(creado, 'YYYY-MM') AS desde, to_char(fecha_objetivo, 'YYYY-MM') AS hasta
      FROM metas_ahorro WHERE activa AND aporte > 0`;
  for (const m of metas) {
    for (let i = 0; i < 12; i++) {
      const mes = `${anio}-${String(i + 1).padStart(2, "0")}`;
      if (mes >= m.desde && (!m.hasta || mes <= m.hasta)) ahorro[i] += alMes(aCentavos(m.aporte), m.frecuencia);
    }
  }
  const oficina = new Map<string, bigint[]>();
  for (const p of await listarPlan(tx)) {
    for (const f of fechasDePago(p, `${anio}-12-31`)) {
      if (Number(f.slice(0, 4)) !== anio) continue;
      const meses = oficina.get(p.categoria) ?? Array<bigint>(12).fill(0n);
      meses[Number(f.slice(5, 7)) - 1] += p.monto;
      oficina.set(p.categoria, meses);
    }
  }
  // Las cuentas en cuotas (entrega 4 de la fase 2) también comprometen su tipo de gasto en el mes de cada cuota.
  const cuotas = await tx<{ categoria: string; mes: number; monto: string }[]>`
    SELECT categoria, extract(month FROM fecha)::int AS mes, monto::text FROM (
      SELECT categoria, fecha, monto FROM gastos_pendientes
       WHERE grupo IS NOT NULL AND estado <> 'descartado' AND categoria IS NOT NULL
      UNION ALL
      SELECT (SELECT k.nombre FROM lineas_compra l JOIN presupuesto_categorias k ON k.cuenta_id = l.cuenta_id AND k.lista = 'oficina'
               WHERE l.compra_id = q.compra_id ORDER BY l.subtotal DESC, k.activa DESC, k.orden, k.nombre LIMIT 1), q.fecha, q.monto
        FROM cuotas_compra q JOIN compras c ON c.id = q.compra_id WHERE NOT c.anulada) x
     WHERE categoria IS NOT NULL AND extract(year FROM fecha) = ${anio}`;
  const deCuotas = new Map<string, bigint[]>();
  for (const c of cuotas) {
    const meses = deCuotas.get(c.categoria) ?? Array<bigint>(12).fill(0n);
    meses[c.mes - 1] += aCentavos(c.monto);
    deCuotas.set(c.categoria, meses);
  }
  for (const [categoria, meses] of deCuotas) oficina.set(categoria, meses.map((v, i) => v + (oficina.get(categoria)?.[i] ?? 0n)));
  return { deuda, ahorro, oficina };
}
