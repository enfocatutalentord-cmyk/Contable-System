import type { Tx } from "./db";
import { aCentavos, deCentavos, verFecha } from "./montos.ts";
import { antiguedad, diasVacacionesDelAnio, sumarDias, sumarMeses } from "./prestaciones.ts";
import { historialDeSueldos, inicioUltimoAnio, resumenDe, tramosDe } from "./desglose-sueldo.ts";

// Vacaciones por empleado (ajustes del 11-dic, entrega 5). Código de Trabajo, arts. 177 a 184: 14 días laborables de salario al cumplir
// cada año de trabajo continuo hasta cinco, 18 desde los cinco. Salario diario = mensual ÷ 23.83 (Reglamento, arts. 14 y 32).
export const AVISO_DIAS = 30;

export type EmpleadoVac = { nombre: string; cedula: string; ingreso: string | null; sueldo: string | null; tomadas: string | null /* fecha de las últimas anotadas */ };
export type FilaVac = {
  nombre: string; cedula: string; ingreso: string; anios: number; cumplidas: string | null; proxima: string; dias: number; monto: bigint | null;
  estado: "sin_fecha" | "primer_anio" | "anotadas" | "toca" | "pronto";
};

// El período que cuenta: el aniversario que viene si está a 30 días o menos; si no, el último cumplido.
export function vacacionesDe(e: EmpleadoVac, hoy: string): FilaVac {
  const base = { nombre: e.nombre, cedula: e.cedula, ingreso: e.ingreso ?? "" };
  if (!e.ingreso) return { ...base, anios: 0, cumplidas: null, proxima: "", dias: 0, monto: null, estado: "sin_fecha" };
  const completos = antiguedad(e.ingreso, hoy).anios;
  const siguiente = sumarMeses(e.ingreso, 12 * (completos + 1));
  const pronto = siguiente <= sumarDias(hoy, AVISO_DIAS);
  const anios = pronto ? completos + 1 : completos;
  if (anios < 1) return { ...base, anios: 0, cumplidas: null, proxima: siguiente, dias: 0, monto: null, estado: "primer_anio" };
  const cumplidas = sumarMeses(e.ingreso, 12 * anios);
  const dias = diasVacacionesDelAnio(anios);
  const monto = e.sueldo && aCentavos(e.sueldo) > 0n ? (2n * aCentavos(e.sueldo) * BigInt(dias) * 100n + 2383n) / (2n * 2383n) : null;
  const anotadas = !!e.tomadas && e.tomadas >= sumarDias(cumplidas, -AVISO_DIAS);
  return { ...base, anios, cumplidas, proxima: sumarMeses(e.ingreso, 12 * (anios + 1)), dias, monto, estado: anotadas ? "anotadas" : pronto ? "pronto" : "toca" };
}

const listaDeEmpleados = (tx: Tx) => tx<(EmpleadoVac & { id: string })[]>`
  SELECT e.id, e.nombre, coalesce(e.cedula, '') AS cedula, to_char(e.fecha_ingreso, 'YYYY-MM-DD') AS ingreso, e.sueldo::text AS sueldo,
         (SELECT to_char(max(v.fecha), 'YYYY-MM-DD') FROM empleados_eventos v WHERE v.empleado_id = e.id AND v.tipo = 'vacaciones') AS tomadas
    FROM empleados_empresa e WHERE e.salio IS NULL ORDER BY e.orden`;

// Con la base «promedio», el sueldo de cada quien es el promedio de su último año según el historial.
export type BaseVacaciones = "ultimo" | "promedio";
export async function empleadosConVacaciones(tx: Tx, base: BaseVacaciones = "ultimo", hoy = ""): Promise<EmpleadoVac[]> {
  const filas = [...await listaDeEmpleados(tx)];
  if (base !== "promedio") return filas;
  const sueldos = await historialDeSueldos(tx);
  return filas.map((e) => {
    if (!e.ingreso || e.ingreso > hoy) return e;
    const tramos = tramosDe(sueldos.get(e.id) ?? [], inicioUltimoAnio(e.ingreso, hoy), hoy);
    return tramos.length > 1 ? { ...e, sueldo: deCentavos(resumenDe(tramos).promedio) } : e;
  });
}

// Para las alertas (sin montos): desde 30 días antes de cumplir el año y hasta 60 después, si no se han anotado.
export function avisoVacaciones(f: FilaVac, hoy: string): { texto: string; fecha: string } | null {
  if (!f.cumplidas || f.estado === "anotadas" || f.cumplidas < sumarDias(hoy, -60)) return null;
  return { fecha: f.cumplidas, texto: `${f.nombre}: ${f.cumplidas > hoy ? "le tocan" : "le tocaron"} ${f.dias} días de vacaciones el ${verFecha(f.cumplidas)}` };
}

export function tablaVacaciones(filas: FilaVac[], empresa: string, generado: string, base: BaseVacaciones = "ultimo") {
  const conDias = filas.filter((f) => f.dias > 0);
  return {
    titulo: "Vacaciones", empresa, generado, horizontal: true,
    detalle: "Código de Trabajo, arts. 177 a 184: 14 días laborables de 1 a 5 años, 18 desde los 5 · salario diario = mensual ÷ 23.83" + (base === "promedio" ? " · con el promedio del último año" : " · con el último sueldo"),
    columnas: [
      { titulo: "Empleado", ancho: 30 }, { titulo: "Cédula", ancho: 15 }, { titulo: "Ingreso", ancho: 12 }, { titulo: "Años", ancho: 7 },
      { titulo: "Cumple el año", ancho: 14 }, { titulo: "Días", ancho: 7 }, { titulo: "Salario de vacaciones", num: true }, { titulo: "Recibido conforme", ancho: 26 },
    ],
    filas: conDias.map((f) => [f.nombre, f.cedula, verFecha(f.ingreso), String(f.anios), verFecha(f.cumplidas!), String(f.dias), f.monto === null ? "" : deCentavos(f.monto), ""]),
    totales: ["Total", "", "", "", "", "", deCentavos(conDias.reduce((s, f) => s + (f.monto ?? 0n), 0n)), ""],
    firmas: [{ rol: "Preparado por", nombre: "" }, { rol: "Aprobado por", nombre: "" }],
  };
}

export const descripcionVacaciones = (fecha: string, n: number) => `Vacaciones · ${verFecha(fecha)} · ${n} empleado${n === 1 ? "" : "s"}`;
