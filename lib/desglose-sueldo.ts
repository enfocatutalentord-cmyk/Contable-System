import type { Tx } from "./db";
import { aCentavos, deCentavos, leerMonto, verMonto } from "./montos.ts";
import { antiguedad, sumarDias, sumarMeses } from "./prestaciones.ts";

// Rediseño de la firma, entrega 14 · Laboral: el desglose del sueldo. Con los cambios de sueldo de la ficha se arma la tabla «meses × sueldo»
// de un período, que usan la Navidad, las vacaciones y las prestaciones. Puro, salvo la lectura del historial. Montos en centavos con bigint.

export type Cambio = { desde: string; sueldo: string; motivo: string | null }; // sueldo como «18000.00»
export type Periodo = Cambio & { hasta: string | null };
export type Tramo = { meses: number; dias: number; sueldo: bigint };
export type Resumen = { total: bigint; promedio: bigint; unidades: number };

const redondear = (a: bigint, b: bigint) => (2n * a + b) / (2n * b);
// Un mes completo vale 30 unidades y cada día suelto 1: la misma cuenta que usa la Navidad cuando estima con el sueldo.
const unidadesDe = (t: { meses: number; dias: number }) => 30 * t.meses + t.dias;

// El historial de un empleado a partir de sus anotaciones (ya en orden de fecha y de cuándo se anotaron): con dos del mismo día manda la última.
export function periodosDe(cambios: Cambio[]): Periodo[] {
  const porDia = new Map<string, Cambio>();
  for (const c of cambios) porDia.set(c.desde, c);
  const lista = [...porDia.values()].sort((a, b) => a.desde.localeCompare(b.desde));
  return lista.map((c, i) => ({ ...c, hasta: i + 1 < lista.length ? sumarDias(lista[i + 1].desde, -1) : null }));
}

// Los tramos de un período (ambos días inclusive). Antes de la primera anotación vale el primer sueldo que se conoce.
export function tramosDe(cambios: Cambio[], desde: string, hasta: string): Tramo[] {
  const periodos = periodosDe(cambios);
  if (!periodos.length || hasta < desde) return [];
  const sueldoEn = (dia: string) => [...periodos].reverse().find((p) => p.desde <= dia)?.sueldo ?? periodos[0].sueldo;
  const cortes = [desde, ...periodos.map((p) => p.desde).filter((d) => d > desde && d <= hasta)];
  // Las unidades se acumulan desde el inicio del período para que la suma de los tramos sea exactamente la del período completo.
  const hastaAqui = (fin: string) => (fin < desde ? 0 : unidadesDe(mesesDias(desde, fin)));
  const tramos: { sueldo: bigint; unidades: number }[] = [];
  cortes.forEach((inicio, i) => {
    const fin = i + 1 < cortes.length ? sumarDias(cortes[i + 1], -1) : hasta;
    const unidades = hastaAqui(fin) - hastaAqui(sumarDias(inicio, -1));
    const sueldo = aCentavos(sueldoEn(inicio));
    const ultimo = tramos[tramos.length - 1];
    if (ultimo && ultimo.sueldo === sueldo) ultimo.unidades += unidades;
    else if (unidades > 0) tramos.push({ sueldo, unidades });
  });
  return tramos.map((t) => ({ sueldo: t.sueldo, meses: Math.floor(t.unidades / 30), dias: t.unidades % 30 }));
}

function mesesDias(desde: string, hasta: string) {
  const a = antiguedad(desde, hasta);
  return { meses: a.anios * 12 + a.meses, dias: a.dias };
}

export const subtotal = (t: Tramo) => redondear(t.sueldo * BigInt(unidadesDe(t)), 30n);

export function resumenDe(tramos: Tramo[]): Resumen {
  const unidades = tramos.reduce((s, t) => s + unidadesDe(t), 0);
  const suma = tramos.reduce((s, t) => s + t.sueldo * BigInt(unidadesDe(t)), 0n);
  return { unidades, total: redondear(suma, 30n), promedio: unidades ? redondear(suma, BigInt(unidades)) : 0n };
}

// El último año de trabajo y el año calendario hasta una fecha, sin salir de antes del ingreso.
export const inicioUltimoAnio = (ingreso: string, termino: string) => {
  const d = sumarMeses(sumarDias(termino, 1), -12);
  return ingreso > d ? ingreso : d;
};
export const inicioDelAnio = (ingreso: string, termino: string) => {
  const d = `${termino.slice(0, 4)}-01-01`;
  return ingreso > d ? ingreso : d;
};

export const textoTramos = (tramos: Tramo[]) =>
  tramos.map((t) => `${[t.meses ? `${t.meses} ${t.meses === 1 ? "mes" : "meses"}` : "", t.dias ? `${t.dias} ${t.dias === 1 ? "día" : "días"}` : ""].filter(Boolean).join(" y ")} a RD$${verMonto(deCentavos(t.sueldo))}`).join(" + ");

// Las filas de la tabla tal como se escriben (se pueden cambiar a mano o agregar). Devuelve null si alguna no se puede leer.
export type FilaDesglose = { meses: string; dias: string; sueldo: string };
export function leerTramos(filas: FilaDesglose[]): Tramo[] | null {
  const tramos: Tramo[] = [];
  for (const f of filas) {
    if (!f.meses.trim() && !f.dias.trim() && !f.sueldo.trim()) continue;
    const meses = Number(f.meses.trim() || "0"), dias = Number(f.dias.trim() || "0");
    const sueldo = leerMonto(f.sueldo);
    if (!Number.isInteger(meses) || !Number.isInteger(dias) || meses < 0 || dias < 0 || meses > 600 || dias > 30 || sueldo === null) return null;
    tramos.push({ meses, dias, sueldo: aCentavos(sueldo) });
  }
  return tramos;
}
export const aFilas = (tramos: Tramo[]): FilaDesglose[] => tramos.map((t) => ({ meses: String(t.meses), dias: String(t.dias), sueldo: deCentavos(t.sueldo) }));

// Los cambios de sueldo de todos los empleados de la empresa en curso, en orden.
export async function historialDeSueldos(tx: Tx): Promise<Map<string, Cambio[]>> {
  const filas = await tx<{ empleado_id: string; desde: string; sueldo: string; motivo: string | null }[]>`
    SELECT empleado_id, to_char(fecha, 'YYYY-MM-DD') AS desde, despues AS sueldo, detalle AS motivo
      FROM empleados_eventos WHERE tipo = 'sueldo' AND despues IS NOT NULL ORDER BY fecha, creado`;
  const m = new Map<string, Cambio[]>();
  for (const f of filas) m.set(f.empleado_id, [...(m.get(f.empleado_id) ?? []), { desde: f.desde, sueldo: f.sueldo, motivo: f.motivo }]);
  return m;
}
