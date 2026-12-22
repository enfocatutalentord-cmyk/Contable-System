// Atajos de fechas de todo el sistema (rediseño del 21-dic-2026): Este mes, Mes pasado, Este año y Año pasado.

export const ATAJOS = [["mes", "Este mes"], ["mes_pasado", "Mes pasado"], ["anio", "Este año"], ["anio_pasado", "Año pasado"]] as const;
export type Atajo = (typeof ATAJOS)[number][0];

const iso = (anio: number, mes: number, dia: number) => new Date(Date.UTC(anio, mes, dia)).toISOString().slice(0, 10);

// `hoy` es la fecha de República Dominicana en formato AAAA-MM-DD. El día 0 de un mes es el último del anterior.
export function rangoDe(atajo: Atajo, hoy: string): { desde: string; hasta: string } {
  const anio = Number(hoy.slice(0, 4)), mes = Number(hoy.slice(5, 7)) - 1;
  if (atajo === "anio" || atajo === "anio_pasado") {
    const a = atajo === "anio" ? anio : anio - 1;
    return { desde: iso(a, 0, 1), hasta: iso(a, 11, 31) };
  }
  const m = atajo === "mes" ? mes : mes - 1;
  return { desde: iso(anio, m, 1), hasta: iso(anio, m + 1, 0) };
}
