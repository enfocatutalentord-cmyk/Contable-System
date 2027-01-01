// Reconstrucción 4b: el calendario de una deuda. Se paga cada mes el mismo día que la primera cuota (o el último día, si ese mes no lo
// tiene) y cada pago registrado cierra la cuota más vieja, aunque el monto cambie. No toca la base: se calcula con lo ya registrado.
import { verFecha, verMonto } from "./montos.ts";

// Cada cuánto se paga o se aparta (puntos 4 y 13 del 12-dic).
export const FRECUENCIAS = { semanal: "Cada semana", quincenal: "Cada quincena", mensual: "Cada mes", trimestral: "Cada tres meses", anual: "Cada año" };
export type Frecuencia = keyof typeof FRECUENCIAS;
export const esFrecuencia = (v: string): v is Frecuencia => Object.hasOwn(FRECUENCIAS, v);
// Lo que toca en un mes promedio por un monto que se repite con esa frecuencia.
export const alMes = (monto: bigint, f: Frecuencia) =>
  f === "semanal" ? (monto * 52n) / 12n : f === "quincenal" ? monto * 2n : f === "trimestral" ? monto / 3n : f === "anual" ? monto / 12n : monto;

export function fechaCuota(primera: string, n: number, f: Frecuencia = "mensual"): string {
  const [a, m, d] = primera.split("-").map(Number);
  if (f === "semanal") return new Date(Date.UTC(a, m - 1, d + n * 7)).toISOString().slice(0, 10);
  if (f === "quincenal") return fechaQuincena(a, m, d, n);
  if (f !== "mensual") n *= f === "trimestral" ? 3 : 12;
  const ultimo = new Date(Date.UTC(a, m + n, 0)).getUTCDate();
  return new Date(Date.UTC(a, m - 1 + n, Math.min(d, ultimo))).toISOString().slice(0, 10);
}

// Dos fechas fijas cada mes (15 y 30, o el día elegido y quince días antes o después); si el mes no tiene ese día, el último.
// Sumar quince días corría las fechas un poco cada mes (fase 2, 30-dic-2026).
function fechaQuincena(a: number, m: number, d: number, n: number): string {
  const dias = (mes: number) => new Date(Date.UTC(a, mes, 0)).getUTCDate();
  const dia = d >= 28 && d === dias(m) && d < 31 ? 30 : d; // fin de mes (28 feb, 30 abr) es «el 30»
  const baja = dia <= 15 ? dia : dia - 15;
  const k = n + (dia <= 15 ? 0 : 1);
  const mes = m + Math.floor(k / 2);
  return new Date(Date.UTC(a, mes - 1, Math.min(k % 2 ? baja + 15 : baja, dias(mes)))).toISOString().slice(0, 10);
}

// Con cuántos días de anticipación se avisa una cuota.
export const DIAS_AVISO_CUOTA = 5;

export type Cuota = {
  fecha: string; // la cuota que toca pagar: la más vieja sin pago
  monto: bigint; // lo de esa cuota (nunca más que el saldo)
  atrasadas: number; // cuántas ya pasaron de fecha
  debe: bigint; // lo atrasado o, si no hay atraso, la próxima cuota
};

// El plan de una deuda: cada cuota con su fecha, hasta cubrir lo que se debe (la última lleva el resto).
export function planDeCuotas(primera: string | null, total: bigint, cuota: bigint, f: Frecuencia = "mensual"): { fecha: string; monto: bigint }[] {
  const plan: { fecha: string; monto: bigint }[] = [];
  if (!primera || cuota <= 0n) return plan;
  for (let resto = total, n = 0; resto > 0n && n < 600; n++, resto -= cuota) plan.push({ fecha: fechaCuota(primera, n, f), monto: resto < cuota ? resto : cuota });
  return plan;
}

export function cuotaPendiente(d: { primera: string | null; pagos: number; cuota: bigint; saldo: bigint; hoy: string; frecuencia?: Frecuencia }): Cuota | null {
  if (!d.primera || d.cuota <= 0n || d.saldo <= 0n) return null;
  const fecha = fechaCuota(d.primera, d.pagos, d.frecuencia);
  const tope = (v: bigint) => (v < d.saldo ? v : d.saldo);
  let atrasadas = 0;
  while (atrasadas < 600 && fechaCuota(d.primera, d.pagos + atrasadas, d.frecuencia) < d.hoy) atrasadas++;
  return { fecha, monto: tope(d.cuota), atrasadas, debe: tope(d.cuota * BigInt(atrasadas || 1)) };
}

// Las alertas de las cuotas: desde unos días antes y, si pasó la fecha, urgentes hasta que se registre el pago.
export function avisosDeCuotas(deudas: { acreedor: string; deNegocio: boolean; cuota: Cuota | null }[], hoy: string) {
  const limite = new Date(Date.parse(`${hoy}T00:00:00Z`) + DIAS_AVISO_CUOTA * 86400000).toISOString().slice(0, 10);
  return deudas.flatMap((d) => {
    const c = d.deNegocio ? d.cuota : null;
    if (!c || c.fecha > limite) return [];
    const texto = c.atrasadas > 1
      ? `${c.atrasadas} cuotas atrasadas de ${d.acreedor}: RD$${verMonto(c.debe)} (la primera venció el ${verFecha(c.fecha)})`
      : `Cuota de ${d.acreedor}: RD$${verMonto(c.debe)}, ${c.fecha < hoy ? `venció el ${verFecha(c.fecha)}` : c.fecha === hoy ? "vence hoy" : `vence el ${verFecha(c.fecha)}`}`;
    return [{ nivel: (c.fecha < hoy ? "urgente" : "aviso") as "urgente" | "aviso", texto, orden: c.fecha }];
  });
}
