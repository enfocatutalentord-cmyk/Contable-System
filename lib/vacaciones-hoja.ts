import type { Tx } from "./db";
import { aPdf, aXlsx } from "./exportar.ts";
import { membreteDe } from "./membrete.ts";
import { hoyISO } from "./montos.ts";
import { empleadosConVacaciones, tablaVacaciones, vacacionesDe, type BaseVacaciones } from "./vacaciones.ts";

// La hoja de vacaciones con el logo y los datos del cliente; se calcula con los empleados de su ficha al momento.
export async function hojaVacaciones(tx: Tx, d: { empresaId: string; empresa: string; quien: string; pdf: boolean; base?: BaseVacaciones }) {
  const hoy = hoyISO();
  const filas = (await empleadosConVacaciones(tx, d.base, hoy)).map((e) => vacacionesDe(e, hoy));
  const n = filas.filter((f) => f.dias > 0).length;
  const ahora = new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
  const tabla = { ...tablaVacaciones(filas, d.empresa, `Generado por ${d.quien} el ${ahora}`, d.base), membrete: await membreteDe(tx, d.empresaId) };
  return { n, hoy, bytes: new Uint8Array(await (d.pdf ? aPdf(tabla) : aXlsx(tabla))) };
}
