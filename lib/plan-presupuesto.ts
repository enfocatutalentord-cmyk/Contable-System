import { alMes, planDeCuotas, type Frecuencia } from "./cuotas.ts";
import type { Tx } from "./db.ts";
import { aCentavos } from "./montos.ts";

// Lo que el Registro ya dejó comprometido cada mes de un año, sin escribirlo a mano: las cuotas de los planes de deuda aprobados y lo que
// se aparta para cada meta de ahorro. Devuelve doce montos por lista.
export async function planDelAnio(tx: Tx, anio: number): Promise<{ deuda: bigint[]; ahorro: bigint[] }> {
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
  return { deuda, ahorro };
}
