import type { Tx } from "./db";
import { aCentavos, deCentavos, leerMonto, verFecha, verMonto } from "./montos.ts";
import { antiguedad, fechaValidaISO } from "./prestaciones.ts";

// Salario de Navidad de todos los empleados de un cliente (voz de Patricia, 10-dic-2026). Código de Trabajo, arts. 219 a 222: la duodécima
// parte del salario ordinario devengado en el año calendario, con tope de cinco salarios mínimos; se paga a más tardar el 20 de diciembre,
// también a quien ya salió (en proporción), y no paga impuesto sobre la renta. Puro, salvo la lista de hojas guardadas.

export type Persona = { nombre: string; cedula: string; ingreso: string; salida: string; sueldo: bigint; devengado: bigint | null };
export type Entrada = { anio: number; minimo: bigint | null; personas: Persona[] };
export type FilaNavidad = Persona & { desde: string; hasta: string; tiempo: string; base: bigint; monto: bigint; estimado: boolean; topado: boolean };
export type Resultado = { filas: FilaNavidad[]; total: bigint; advertencias: string[] };

const redondear = (a: bigint, b: bigint) => (2n * a + b) / (2n * b);

export function calcularNavidad(e: Entrada): Resultado {
  const inicio = `${e.anio}-01-01`, fin = `${e.anio}-12-31`;
  const advertencias: string[] = [];
  const filas = e.personas.map((p) => {
    const desde = p.ingreso > inicio ? p.ingreso : inicio;
    const hasta = p.salida && p.salida < fin ? p.salida : fin;
    const a = antiguedad(desde, hasta);
    const meses = a.anios * 12 + a.meses;
    const base = p.devengado ?? redondear(p.sueldo * BigInt(30 * meses + a.dias), 30n);
    const sinTope = redondear(base, 12n);
    const topado = e.minimo !== null && sinTope > e.minimo * 5n;
    if (!p.ingreso) advertencias.push(`${p.nombre}: no tiene fecha de ingreso; se contó desde el 1 de enero.`);
    if (p.salida && p.salida < fin) advertencias.push(`${p.nombre}: salió el ${verFecha(p.salida)}. Revisa que no se le haya pagado ya en su liquidación.`);
    const tiempo = [meses ? `${meses} ${meses === 1 ? "mes" : "meses"}` : "", a.dias ? `${a.dias} ${a.dias === 1 ? "día" : "días"}` : ""].filter(Boolean).join(" y ");
    return { ...p, desde, hasta, tiempo, base, monto: topado ? e.minimo! * 5n : sinTope, estimado: p.devengado === null, topado };
  });
  if (filas.some((f) => f.estimado)) advertencias.push("Donde no se escribió lo devengado, se estimó con el sueldo de hoy por el tiempo trabajado en el año: si hubo cambios de sueldo, comisiones u otros pagos ordinarios, escribe lo realmente devengado.");
  if (e.minimo === null) advertencias.push("El art. 219 pone un tope de cinco salarios mínimos; no se aplicó porque no se escribió el salario mínimo.");
  return { filas, total: filas.reduce((s, f) => s + f.monto, 0n), advertencias };
}

// Lo que llega del formulario: una fila por empleado marcado. Devuelve el mensaje si algo no se puede leer.
export function leerNavidad(fd: FormData): Entrada | string {
  const txt = (k: string) => String(fd.get(k) ?? "").trim();
  const anio = Number(txt("anio"));
  if (!Number.isInteger(anio) || anio < 2000 || anio > 2100) return "Elige el año.";
  const monto = (t: string, nombre: string): bigint | null | string => {
    if (!t) return null;
    const m = leerMonto(t);
    return m === null ? `${nombre}: el monto no es válido.` : aCentavos(m);
  };
  const minimo = monto(txt("minimo"), "Salario mínimo");
  if (typeof minimo === "string") return minimo;
  const n = Math.min(Number(txt("n")) || 0, 300);
  const personas: Persona[] = [];
  for (let i = 0; i < n; i++) {
    if (!fd.get(`p${i}_incluir`)) continue;
    const nombre = txt(`p${i}_nombre`).slice(0, 120);
    const sueldoT = txt(`p${i}_sueldo`);
    if (!nombre && !sueldoT) continue;
    if (!nombre) return `Fila ${i + 1}: escribe el nombre.`;
    const sueldo = monto(sueldoT, `${nombre}, sueldo`);
    if (typeof sueldo === "string") return sueldo;
    const devengado = monto(txt(`p${i}_devengado`), `${nombre}, devengado en el año`);
    if (typeof devengado === "string") return devengado;
    if ((sueldo === null || sueldo <= 0n) && devengado === null) return `${nombre}: escribe el sueldo mensual o lo devengado en el año.`;
    const ingreso = txt(`p${i}_ingreso`), salida = txt(`p${i}_salida`);
    if (ingreso && !fechaValidaISO(ingreso)) return `${nombre}: la fecha de ingreso no es válida.`;
    if (salida && !fechaValidaISO(salida)) return `${nombre}: la fecha de salida no es válida.`;
    if (ingreso > `${anio}-12-31`) return `${nombre}: entró después de ${anio}.`;
    if (salida && (salida < `${anio}-01-01` || salida < ingreso)) return `${nombre}: la fecha de salida no corresponde a ${anio}.`;
    personas.push({ nombre, cedula: txt(`p${i}_cedula`).slice(0, 20), ingreso, salida, sueldo: sueldo ?? 0n, devengado });
  }
  if (!personas.length) return "Marca o escribe al menos un empleado.";
  return { anio, minimo: minimo && minimo > 0n ? minimo : null, personas };
}

export function tablaNavidad(e: Entrada, r: Resultado, empresa: string, generado: string) {
  const m = (c: bigint) => deCentavos(c);
  return {
    titulo: `Salario de Navidad ${e.anio}`, empresa, generado, horizontal: true,
    detalle: `Código de Trabajo, arts. 219 a 222: 1/12 del salario ordinario devengado en el año · se paga a más tardar el 20 de diciembre de ${e.anio} · exento de ISR${e.minimo === null ? "" : ` · tope de cinco salarios mínimos (mínimo RD$${verMonto(m(e.minimo))})`}`,
    columnas: [
      { titulo: "Empleado", ancho: 30 }, { titulo: "Cédula", ancho: 15 }, { titulo: "Desde", ancho: 11 }, { titulo: "Hasta", ancho: 11 }, { titulo: "Tiempo", ancho: 16 },
      { titulo: "Devengado en el año", num: true }, { titulo: "Salario de Navidad", num: true }, { titulo: "Recibido conforme", ancho: 26 },
    ],
    filas: r.filas.map((f) => [f.nombre, f.cedula, verFecha(f.desde), verFecha(f.hasta), f.tiempo, m(f.base), m(f.monto), ""]),
    totales: ["Total", "", "", "", "", m(r.filas.reduce((s, f) => s + f.base, 0n)), m(r.total), ""],
    firmas: [{ rol: "Preparado por", nombre: "" }, { rol: "Aprobado por", nombre: "" }],
  };
}

export const CARPETA_NAVIDAD = "05";
export const descripcionNavidad = (anio: number, n: number) => `Salario de Navidad · ${anio} · ${n} empleado${n === 1 ? "" : "s"}`;

export type NavidadGuardada = { id: string; descripcion: string; subido_en: Date; quien: string };
export const navidadesGuardadas = (tx: Tx, empresaId: string) => tx<NavidadGuardada[]>`
  SELECT d.id, d.descripcion, d.subido_en, u.nombre AS quien
    FROM documentos d JOIN usuarios u ON u.id = d.subido_por
   WHERE d.empresa_id = ${empresaId} AND d.entidad = 'expediente' AND d.carpeta = ${CARPETA_NAVIDAD} AND NOT d.eliminado AND d.descripcion LIKE 'Salario de Navidad · %'
   ORDER BY d.subido_en DESC`;
