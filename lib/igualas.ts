import { redondearDiv } from "./calculos.ts";
import { aCentavos, deCentavos, leerMonto, verFecha, verMonto } from "./montos.ts";

// Bloque 2, entrega 2b: igualas (Documento maestro, sección 4). El cálculo de cada mes es puro: monto vigente, tarifa especial
// con fecha, cuota de un acuerdo especial, 10 % de descuento por fidelidad el mes del aniversario, aumento anual de 10 % desde el mes
// siguiente (se aplica solo, reconstrucción 3a) y avisos (aniversario con dos meses, fin de tarifa especial o de acuerdo a 30 días).

// Lista de Precios EMP-P01: iguala mínima de RD$4,000, salvo precios de emprendedor y declaraciones en cero.
export const IGUALA_MINIMA = 400000n; // centavos
export const igualaBajoMinimo = (monto: bigint, tipo: string, categoria: string | null) => tipo !== "cero" && categoria !== "emprendedor" && monto < IGUALA_MINIMA;

export const TIPOS_ACUERDO: Record<string, string> = {
  normal: "Normal", arranque: "Plan de Arranque", ajuste: "Ajuste gradual", especial: "Acuerdo especial", cero: "Declaración en cero",
};
export const SERVICIOS_INCLUIDOS: [string, string][] = [
  ["registro", "Registro contable mensual"], ["606_607_608", "606, 607 y 608"], ["it1", "IT-1"], ["ir17", "IR-17"], ["ir3", "IR-3"],
  ["tss", "TSS"], ["nomina", "Nómina"], ["anual", "Declaración anual"], ["asesoria", "Asesoría fiscal básica"],
];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

export type AcuerdoCalculo = {
  tipo: string; monto: string; tarifa_especial: string | null; tarifa_hasta: string | null;
  cuota: string | null; deuda_hasta: string | null; inicio: string; dia_facturacion: number;
  cambios?: CambioMonto[]; // cambios de monto programados
  creado?: string; // cuándo se guardó el acuerdo en el sistema (AAAA-MM-DD)
};
export type LineaIguala = { descripcion: string; precio: bigint; esIguala: boolean };
export type IgualaMes = { fecha: string; lineas: LineaIguala[]; total: bigint; aniversario: boolean; especial: boolean; nota: string | null };

const partes = (f: string) => f.split("-").map(Number) as [number, number, number];
const ultimoDia = (a: number, m: number) => new Date(Date.UTC(a, m, 0)).getUTCDate();
const iso = (a: number, m: number, d: number) => `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
export const sumarDias = (f: string, n: number) => {
  const d = new Date(`${f}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const nombrePeriodo = (periodo: string) => `${MESES[Number(periodo.slice(4)) - 1]} ${periodo.slice(0, 4)}`;
export const periodoDe = (fecha: string) => fecha.slice(0, 4) + fecha.slice(5, 7);
export const esPeriodo = (p: string) => /^\d{4}(0[1-9]|1[0-2])$/.test(p);

// Las igualas se facturan del 25 al 30 (rediseño por menú, entrega B) y el cliente paga hasta el día de pago de su acuerdo en el mes
// siguiente (si no se dice otro, el 5; el 30 en febrero es el último día).
export const DIA_MINIMO = 25;
export const DIA_MAXIMO = 30;
export const DIA_DE_PAGO = 5;
export function sumarMeses(periodo: string, n: number): string {
  const t = Number(periodo.slice(0, 4)) * 12 + Number(periodo.slice(4)) - 1 + n;
  return `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, "0")}`;
}
export function fechaPago(periodo: string, dia = DIA_DE_PAGO): string {
  return fechaFacturacion(sumarMeses(periodo, 1), dia);
}

// ───── Cambios de monto programados ─────
// «Un monto los primeros 6 meses y otro después»: se guarda desde qué mes rige cada monto nuevo y el sistema lo aplica solo.
export type CambioMonto = { periodo: string; monto: string };
export const MAX_CAMBIOS = 4;

// El monto de la iguala que toca en un período: el del último cambio programado que ya llegó; si ninguno, el del principio.
export function montoEn(a: { monto: string; cambios?: CambioMonto[] }, periodo: string): string {
  let monto = a.monto, desde = "";
  for (const c of a.cambios ?? []) if (c.periodo <= periodo && c.periodo > desde) { desde = c.periodo; monto = c.monto; }
  return monto;
}

// Los renglones «cambio0_mes» (AAAA-MM) y «cambio0_monto» del acuerdo. Devuelve un mensaje si algo no es válido.
export function leerCambios(fd: FormData, inicio: string): CambioMonto[] | string {
  const cambios: CambioMonto[] = [];
  for (let i = 0; i < MAX_CAMBIOS; i++) {
    const mes = String(fd.get(`cambio${i}_mes`) ?? "").trim(), texto = String(fd.get(`cambio${i}_monto`) ?? "").trim();
    if (!mes && !texto) continue;
    const periodo = mes.replace("-", "");
    if (!esPeriodo(periodo) || !texto) return "Cada cambio de monto necesita el mes desde el que rige y el monto.";
    const monto = leerMonto(texto);
    if (monto === null || aCentavos(monto) <= 0n) return "El monto del cambio programado no es válido.";
    if (periodo <= periodoDe(inicio)) return "Un cambio programado tiene que empezar después del primer mes del contrato.";
    if (cambios.some((c) => c.periodo === periodo)) return "Hay dos cambios programados para el mismo mes.";
    cambios.push({ periodo, monto: deCentavos(aCentavos(monto)) });
  }
  return cambios.sort((a, b) => a.periodo.localeCompare(b.periodo));
}

// El día de facturación del mes (el 30 en febrero es el último día).
export function fechaFacturacion(periodo: string, dia: number): string {
  const a = Number(periodo.slice(0, 4)), m = Number(periodo.slice(4));
  return iso(a, m, Math.min(dia, ultimoDia(a, m)));
}

// El aniversario del contrato en un año (el 29 de febrero cae el 28 en años no bisiestos).
function aniversarioEn(inicio: string, anio: number): string {
  const [, m, d] = partes(inicio);
  return iso(anio, m, Math.min(d, ultimoDia(anio, m)));
}

// Lo que se factura en un período. null si el contrato todavía no había empezado.
export function igualaDelMes(a: AcuerdoCalculo, periodo: string): IgualaMes | null {
  const fecha = fechaFacturacion(periodo, a.dia_facturacion);
  if (periodo < periodoDe(a.inicio)) return null;
  const especial = !!(a.tarifa_especial !== null && a.tarifa_hasta && fecha <= a.tarifa_hasta);
  let base = aCentavos(especial ? a.tarifa_especial! : montoEn(a, periodo));
  const [ai, mi] = partes(a.inicio);
  const [af, mf] = partes(fecha);
  const aniversario = mf === mi && af > ai;
  let descripcion = `${a.tipo === "cero" ? "Declaración en cero" : "Iguala"} de ${nombrePeriodo(periodo)}`;
  let nota: string | null = especial ? (base === 0n ? "Mes gratis (Plan de Arranque)" : `Tarifa especial hasta el ${verFecha(a.tarifa_hasta!)}`) : null;
  if (aniversario && base > 0n) {
    const descuento = redondearDiv(base, 10n); // 10 % de descuento por fidelidad
    descripcion += ` · incluye 10 % de descuento por fidelidad (RD$${verMonto(deCentavos(descuento))}) por el aniversario con Empire`;
    base -= descuento;
    nota = "Mes del aniversario: 10 % de descuento por fidelidad";
  }
  const lineas: LineaIguala[] = base > 0n ? [{ descripcion, precio: base, esIguala: true }] : [];
  if (a.cuota && a.deuda_hasta && fecha <= a.deuda_hasta) {
    lineas.push({ descripcion: `Cuota del acuerdo especial de ${nombrePeriodo(periodo)}`, precio: aCentavos(a.cuota), esIguala: false });
  }
  return { fecha, lineas, total: lineas.reduce((s, l) => s + l.precio, 0n), aniversario, especial, nota };
}

// ───── Aumento anual ─────
// La iguala sube 10 % desde el mes siguiente al aniversario, sola. Cuentan los aniversarios que caen con el acuerdo ya guardado en el
// sistema y desde la fecha de arranque: al cargar un contrato viejo, el monto que se escribe es el de hoy y no se le vuelve a subir.
const aniversarioCuenta = (a: AcuerdoCalculo, aniversario: string, arranque: string | null) =>
  aniversario.slice(0, 4) > a.inicio.slice(0, 4) && (!a.creado || aniversario >= a.creado) && (!arranque || aniversario >= arranque);

// El aniversario cuyo aumento hay que aplicar antes de facturar `periodo`, o null. Solo el último, y solo cuando su mes ya terminó.
export function aumentoQueToca(a: AcuerdoCalculo, d: { hoy: string; periodo: string; aplicados: string[]; arranque: string | null }): string | null {
  if (a.tipo === "cero") return null;
  const tope = d.periodo < periodoDe(d.hoy) ? d.periodo : periodoDe(d.hoy);
  const anio = Number(tope.slice(0, 4));
  for (const y of [anio, anio - 1]) {
    const aniversario = aniversarioEn(a.inicio, y);
    if (periodoDe(aniversario) >= tope) continue;
    return aniversarioCuenta(a, aniversario, d.arranque) && !d.aplicados.includes(aniversario) ? aniversario : null;
  }
  return null;
}

// El monto con el 10 % de aumento: parte del que rige desde el mes siguiente al aniversario.
export function conAumento(a: AcuerdoCalculo, aniversario: string): { desde: string; anterior: string; nuevo: string } {
  const desde = sumarMeses(periodoDe(aniversario), 1);
  const anterior = montoEn(a, desde);
  const c = aCentavos(anterior);
  return { desde, anterior, nuevo: deCentavos(c + redondearDiv(c, 10n)) };
}

export type AvisoIguala = { clave: "aniversario" | "tarifa" | "deuda" | "cambio"; texto: string };

// Avisos de un acuerdo a la fecha de hoy. `aplicados`: aniversarios cuyo aumento ya entró.
export function avisosAcuerdo(a: AcuerdoCalculo, hoy: string, aplicados: string[], arranque: string | null = null): AvisoIguala[] {
  const avisos: AvisoIguala[] = [];
  const [ai] = partes(a.inicio);
  const [ah] = partes(hoy);
  const actual = periodoDe(hoy);
  // El aniversario se avisa con al menos dos meses: desde el primer día del segundo mes anterior y hasta que termina su mes.
  for (const y of [ah, ah + 1]) {
    const aniversario = aniversarioEn(a.inicio, y);
    const mes = periodoDe(aniversario);
    if (y <= ai || mes < actual || actual < sumarMeses(mes, -2)) continue;
    const sube = a.tipo !== "cero" && aniversarioCuenta(a, aniversario, arranque) && !aplicados.includes(aniversario);
    const m = sube ? conAumento(a, aniversario) : null;
    avisos.push({ clave: "aniversario", texto: m
      ? `Aniversario del contrato el ${verFecha(aniversario)}: avísale al cliente que desde ${nombrePeriodo(m.desde)} la iguala pasa de RD$${verMonto(m.anterior)} a RD$${verMonto(m.nuevo)} (aumento anual de 10 %, entra solo). En ${nombrePeriodo(mes)} lleva 10 % de descuento por fidelidad.`
      : `Aniversario del contrato el ${verFecha(aniversario)}: en ${nombrePeriodo(mes)} la iguala lleva 10 % de descuento por fidelidad.` });
    break;
  }
  if (a.tarifa_hasta && a.tarifa_hasta >= hoy && a.tarifa_hasta <= sumarDias(hoy, 30)) {
    avisos.push({ clave: "tarifa", texto: `La tarifa especial termina el ${verFecha(a.tarifa_hasta)}; después se factura la iguala normal de RD$${verMonto(montoEn(a, periodoDe(a.tarifa_hasta)))}.` });
  }
  if (a.tarifa_hasta && a.tarifa_hasta < hoy && a.tarifa_hasta >= sumarDias(hoy, -30)) {
    avisos.push({ clave: "tarifa", texto: `La tarifa especial terminó el ${verFecha(a.tarifa_hasta)}; ya se factura la iguala normal de RD$${verMonto(montoEn(a, periodoDe(hoy)))}.` });
  }
  if (a.deuda_hasta && a.deuda_hasta >= hoy && a.deuda_hasta <= sumarDias(hoy, 30)) {
    avisos.push({ clave: "deuda", texto: `El acuerdo especial termina el ${verFecha(a.deuda_hasta)}.` });
  }
  // El mes que viene cambia el monto programado.
  const siguiente = sumarMeses(actual, 1);
  for (const c of a.cambios ?? []) {
    if (c.periodo === siguiente) avisos.push({ clave: "cambio", texto: `Desde ${nombrePeriodo(c.periodo)} la iguala pasa a RD$${verMonto(c.monto)} (cambio programado).` });
  }
  return avisos;
}

// ───── IR-2 aparte de la iguala ─────
// El último cierre fiscal ya pasado a la fecha de hoy (el último día del mes de cierre).
export function ultimoCierre(mesCierre: number, hoy: string): string {
  const anio = Number(hoy.slice(0, 4));
  const fin = iso(anio, mesCierre, ultimoDia(anio, mesCierre));
  return fin < hoy ? fin : iso(anio - 1, mesCierre, ultimoDia(anio - 1, mesCierre));
}

// ───── Facturas recurrentes ─────

export const FRECUENCIAS: Record<string, string> = {
  mensual: "Mensual", quincenal: "Quincenal", trimestral: "Trimestral", anual: "Anual", a_solicitud: "A solicitud",
};

// La fecha siguiente según la frecuencia (mensual y trimestral guardan el día; el 31 cae al último día del mes).
export function siguienteFecha(fecha: string, frecuencia: string, diaOriginal = Number(fecha.slice(8))): string {
  if (frecuencia === "quincenal") return sumarDias(fecha, 15);
  const meses = frecuencia === "trimestral" ? 3 : frecuencia === "anual" ? 12 : 1;
  const [a, m] = partes(fecha);
  const total = a * 12 + (m - 1) + meses;
  const na = Math.floor(total / 12), nm = (total % 12) + 1;
  return iso(na, nm, Math.min(diaOriginal, ultimoDia(na, nm)));
}
