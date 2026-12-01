import type { Tx } from "./db";
import { columnasResultados, type Comparar } from "./estados.ts";
import { aCentavos, deCentavos, hoyISO, leerMonto, verMonto } from "./montos.ts";
import { fechaValida, ultimoDiaMes } from "./reportes.ts";

// Prioridad 3 · P3f · Análisis financiero. Razones de liquidez, endeudamiento, rentabilidad y actividad. Rediseño por menú, entrega G: los
// datos se llenan a mano en la misma pantalla (no se toman de los estados financieros, que pueden tener ajustes). Nada se inventa: si falta un
// dato o el divisor es cero, la razón no se calcula y se dice por qué. Todo en centavos con bigint; nunca floats.

export type Kind = "veces" | "pct" | "dias" | "monto";
export const GRUPOS = ["liquidez", "endeudamiento", "rentabilidad", "actividad"] as const;
export type Grupo = (typeof GRUPOS)[number];
export const NOMBRES_GRUPO: Record<Grupo, string> = {
  liquidez: "Liquidez", endeudamiento: "Endeudamiento", rentabilidad: "Rentabilidad", actividad: "Actividad",
};
export const PREGUNTA_GRUPO: Record<Grupo, string> = {
  liquidez: "¿Puede pagar lo que debe a corto plazo?",
  endeudamiento: "¿Cuánto de lo que tiene se financia con deuda?",
  rentabilidad: "¿Cuánto gana por lo que vende y por lo que tiene?",
  actividad: "¿Qué tan rápido cobra y mueve lo que tiene?",
};

export type Comparativo = Extract<Comparar, "ninguno" | "anterior" | "anio">;
export const COMPARATIVOS: Record<Comparativo, string> = { ninguno: "Sin comparar", anterior: "Período anterior", anio: "Mismo período del año pasado" };

// Los datos que se llenan, en el orden de la pantalla. «negativo»: puede escribirse con signo menos.
export const CAMPOS = [
  { clave: "ingresos", nombre: "Ingresos operacionales", ayuda: "Lo vendido en el período, sin ITBIS.", negativo: false },
  { clave: "costo", nombre: "Costo de ventas", ayuda: "Lo que costó lo vendido en el período.", negativo: false },
  { clave: "utilidadNeta", nombre: "Utilidad neta", ayuda: "Después de todos los gastos y el impuesto. Con signo menos si fue pérdida.", negativo: true },
  { clave: "activoCorriente", nombre: "Activos corrientes", ayuda: "Al final del período: efectivo, cuentas por cobrar, inventario y lo que se vuelve dinero en un año.", negativo: false },
  { clave: "inventarios", nombre: "Inventarios", ayuda: "Al final del período. Escribe 0 si no maneja inventario.", negativo: false },
  { clave: "cxc", nombre: "Cuentas por cobrar a clientes", ayuda: "Al final del período, menos lo que se da por incobrable.", negativo: false },
  { clave: "activos", nombre: "Total de activos", ayuda: "Todo lo que tiene al final del período.", negativo: false },
  { clave: "pasivoCorriente", nombre: "Pasivos corrientes", ayuda: "Lo que debe pagar en menos de un año.", negativo: false },
  { clave: "pasivos", nombre: "Total de pasivos", ayuda: "Todo lo que debe, a corto y a largo plazo.", negativo: false },
  { clave: "patrimonio", nombre: "Patrimonio", ayuda: "Lo que es de los dueños. Con signo menos si es negativo.", negativo: true },
] as const;
export type Campo = (typeof CAMPOS)[number]["clave"];
export const nombreCampo = (c: Campo) => CAMPOS.find((x) => x.clave === c)!.nombre;
export type Cifras = Record<Campo, bigint | null>;
// Los datos de un período: lo escrito (vacío = null) y su largo en días.
export type Datos = { titulo: string; desde: string; hasta: string; dias: number } & Cifras;

const MS_DIA = 86400000;
export const diasDelPeriodo = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / MS_DIA) + 1;
export const cifrasVacias = (): Cifras => Object.fromEntries(CAMPOS.map((c) => [c.clave, null])) as Cifras;
export const columnaDe = (titulo: string, desde: string, hasta: string, cifras: Cifras = cifrasVacias()): Datos =>
  ({ titulo, desde, hasta, dias: diasDelPeriodo(desde, hasta), ...cifras });

// Lo escrito en la pantalla para una columna: campos «d<columna>_<dato>». Vacío = sin dato. Devuelve el texto del error si algo no se entiende.
export function leerCifras(fd: FormData, columna: number): Cifras | string {
  const r = cifrasVacias();
  for (const c of CAMPOS) {
    const t = String(fd.get(`d${columna}_${c.clave}`) ?? "").trim();
    if (!t) continue;
    const m = leerMonto(t.replace(/^-\s*/, ""));
    if (m === null) return `«${c.nombre}»: el monto no es válido.`;
    const v = aCentavos(m) * (t.startsWith("-") ? -1n : 1n);
    if (v < 0n && !c.negativo) return `«${c.nombre}» no puede ser negativo.`;
    r[c.clave] = v;
  }
  return r;
}

export async function cifrasGuardadas(tx: Tx, desde: string, hasta: string): Promise<{ cifras: Cifras; por: string | null; en: Date | null }> {
  const [f] = await tx<{ datos: Record<string, unknown>; por: string | null; en: Date }[]>`
    SELECT d.datos, u.nombre AS por, d.actualizado_en AS en FROM analisis_datos d LEFT JOIN usuarios u ON u.id = d.actualizado_por
     WHERE d.empresa_id = empresa_actual() AND d.desde = ${desde} AND d.hasta = ${hasta}`;
  const cifras = cifrasVacias();
  for (const c of CAMPOS) {
    const v = f?.datos[c.clave];
    if (typeof v === "string" && /^-?\d+\.\d{2}$/.test(v)) cifras[c.clave] = aCentavos(v);
  }
  return { cifras, por: f?.por ?? null, en: f?.en ?? null };
}

// Guarda los datos de un período; si quedan todos vacíos, se quita.
export async function guardarCifras(tx: Tx, p: { empresaId: string; usuarioId: string; desde: string; hasta: string; cifras: Cifras }) {
  const datos = Object.fromEntries(CAMPOS.flatMap((c) => (p.cifras[c.clave] === null ? [] : [[c.clave, deCentavos(p.cifras[c.clave]!)]])));
  if (!Object.keys(datos).length) {
    await tx`DELETE FROM analisis_datos WHERE empresa_id = ${p.empresaId} AND desde = ${p.desde} AND hasta = ${p.hasta}`;
    return;
  }
  await tx`
    INSERT INTO analisis_datos (empresa_id, desde, hasta, datos, actualizado_por)
    VALUES (${p.empresaId}, ${p.desde}, ${p.hasta}, ${tx.json(datos)}, ${p.usuarioId})
    ON CONFLICT (empresa_id, desde, hasta) DO UPDATE SET datos = EXCLUDED.datos, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`;
}

// ───────────── Formato sin floats ─────────────

const DECIMALES: Record<Kind, number> = { veces: 2, pct: 1, dias: 1, monto: 2 };

// a ÷ b multiplicado por `factor`, redondeado al entero más cercano (mitad lejos de cero).
function dividir(a: bigint, b: bigint, factor: bigint): bigint {
  const n = a * factor, signo = (n < 0n) !== (b < 0n) ? -1n : 1n;
  const [x, y] = [n < 0n ? -n : n, b < 0n ? -b : b];
  return signo * ((2n * x + y) / (2n * y));
}

function conDecimales(num: bigint, dec: number): string {
  const neg = num < 0n, abs = neg ? -num : num, esc = 10n ** BigInt(dec);
  return `${neg && abs !== 0n ? "-" : ""}${abs / esc}${dec ? `.${String(abs % esc).padStart(dec, "0")}` : ""}`;
}

export function verRazon(kind: Kind, num: bigint): string {
  if (kind === "monto") return verMonto(deCentavos(num));
  const t = conDecimales(num, DECIMALES[kind]);
  return kind === "pct" ? `${t} %` : kind === "dias" ? `${t} días` : t;
}

// El cambio entre dos períodos: en puntos si es un porcentaje, y con signo.
export function verCambio(kind: Kind, a: bigint, b: bigint): string {
  const d = a - b;
  if (d === 0n) return "0";
  const t = kind === "monto" ? verMonto(deCentavos(d)) : conDecimales(d, DECIMALES[kind]);
  const con = d > 0n && !t.startsWith("-") ? `+${t}` : t;
  return kind === "pct" ? `${con} pts` : kind === "dias" ? `${con} días` : con;
}

// ───────────── Las razones ─────────────

export type Valor = { num: bigint } | { motivo: string };
export type Razon = {
  clave: string; grupo: Grupo; nombre: string; kind: Kind;
  formula: string;      // con palabras, para que se vea de dónde sale
  mide: string;         // qué dice, sin juzgar
  usa: Campo[];         // los datos que hay que llenar para calcularla
  valores: Valor[];     // uno por período
};

type Definicion = Omit<Razon, "valores"> & { calcular: (d: Record<Campo, bigint> & { dias: number }) => Valor };
const dato = (n: bigint): Valor => ({ num: n });
const no = (motivo: string): Valor => ({ motivo });
// El divisor tiene que ser mayor que cero.
const sobre = (divisor: bigint, sinDivisor: string, f: () => bigint): Valor => (divisor > 0n ? dato(f()) : no(sinDivisor));

export const DEFINICIONES: Definicion[] = [
  { clave: "corriente", grupo: "liquidez", nombre: "Razón corriente", kind: "veces", formula: "Activos corrientes ÷ Pasivos corrientes",
    mide: "Cuántos pesos tiene en activos de corto plazo por cada peso que debe a corto plazo.", usa: ["activoCorriente", "pasivoCorriente"],
    calcular: (d) => sobre(d.pasivoCorriente, "No hay pasivos corrientes", () => dividir(d.activoCorriente, d.pasivoCorriente, 100n)) },
  { clave: "acida", grupo: "liquidez", nombre: "Prueba ácida", kind: "veces", formula: "(Activos corrientes − Inventarios) ÷ Pasivos corrientes",
    mide: "Lo mismo que la razón corriente, sin contar el inventario, que tarda más en convertirse en efectivo.", usa: ["activoCorriente", "inventarios", "pasivoCorriente"],
    calcular: (d) => sobre(d.pasivoCorriente, "No hay pasivos corrientes", () => dividir(d.activoCorriente - d.inventarios, d.pasivoCorriente, 100n)) },
  { clave: "capital", grupo: "liquidez", nombre: "Capital de trabajo", kind: "monto", formula: "Activos corrientes − Pasivos corrientes",
    mide: "Lo que le queda de corto plazo después de pagar lo que debe a corto plazo.", usa: ["activoCorriente", "pasivoCorriente"],
    calcular: (d) => dato(d.activoCorriente - d.pasivoCorriente) },

  { clave: "deuda_total", grupo: "endeudamiento", nombre: "Deuda total", kind: "monto", formula: "Total de pasivos",
    mide: "Todo lo que debe, a corto y a largo plazo.", usa: ["pasivos"], calcular: (d) => dato(d.pasivos) },
  { clave: "endeudamiento", grupo: "endeudamiento", nombre: "Endeudamiento", kind: "pct", formula: "Total de pasivos ÷ Total de activos",
    mide: "Qué parte de lo que tiene está financiada con deuda.", usa: ["pasivos", "activos"],
    calcular: (d) => sobre(d.activos, "No hay activos", () => dividir(d.pasivos, d.activos, 1000n)) },
  { clave: "deuda_patrimonio", grupo: "endeudamiento", nombre: "Deuda sobre patrimonio", kind: "veces", formula: "Total de pasivos ÷ Patrimonio",
    mide: "Cuántos pesos debe por cada peso que es de los dueños.", usa: ["pasivos", "patrimonio"],
    calcular: (d) => sobre(d.patrimonio, "El patrimonio es cero o negativo", () => dividir(d.pasivos, d.patrimonio, 100n)) },

  { clave: "margen_bruto", grupo: "rentabilidad", nombre: "Margen bruto", kind: "pct", formula: "(Ingresos operacionales − Costo de ventas) ÷ Ingresos operacionales",
    mide: "Lo que queda de cada peso vendido después de pagar el costo de lo vendido.", usa: ["ingresos", "costo"],
    calcular: (d) => sobre(d.ingresos, "No hay ingresos en el período", () => dividir(d.ingresos - d.costo, d.ingresos, 1000n)) },
  { clave: "margen_neto", grupo: "rentabilidad", nombre: "Margen neto", kind: "pct", formula: "Utilidad neta ÷ Ingresos operacionales",
    mide: "Lo que queda de cada peso vendido después de todos los costos, gastos e impuesto.", usa: ["utilidadNeta", "ingresos"],
    calcular: (d) => sobre(d.ingresos, "No hay ingresos en el período", () => dividir(d.utilidadNeta, d.ingresos, 1000n)) },
  { clave: "roa", grupo: "rentabilidad", nombre: "Rendimiento sobre activos (ROA)", kind: "pct", formula: "Utilidad neta ÷ Total de activos",
    mide: "Cuánto gana el negocio por cada peso que tiene invertido en activos. Es del período, no llevado a un año.", usa: ["utilidadNeta", "activos"],
    calcular: (d) => sobre(d.activos, "No hay activos", () => dividir(d.utilidadNeta, d.activos, 1000n)) },
  { clave: "roe", grupo: "rentabilidad", nombre: "Rendimiento sobre patrimonio (ROE)", kind: "pct", formula: "Utilidad neta ÷ Patrimonio",
    mide: "Cuánto ganan los dueños por cada peso que tienen en el negocio. Es del período, no llevado a un año.", usa: ["utilidadNeta", "patrimonio"],
    calcular: (d) => sobre(d.patrimonio, "El patrimonio es cero o negativo", () => dividir(d.utilidadNeta, d.patrimonio, 1000n)) },

  { clave: "dias_cobro", grupo: "actividad", nombre: "Días de cobro", kind: "dias", formula: "Cuentas por cobrar ÷ Ingresos operacionales × Días del período",
    mide: "En promedio, cuántos días pasan entre vender y cobrar.", usa: ["cxc", "ingresos"],
    calcular: (d) => sobre(d.ingresos, "No hay ingresos en el período", () => dividir(d.cxc * BigInt(d.dias), d.ingresos, 10n)) },
  { clave: "rotacion_inventario", grupo: "actividad", nombre: "Rotación de inventario", kind: "veces", formula: "Costo de ventas ÷ Inventarios",
    mide: "Cuántas veces se vendió y repuso el inventario en el período.", usa: ["costo", "inventarios"],
    calcular: (d) => (d.inventarios <= 0n ? no("No tiene inventario") : sobre(d.costo, "No hay costo de ventas en el período", () => dividir(d.costo, d.inventarios, 100n))) },
  { clave: "rotacion_activos", grupo: "actividad", nombre: "Rotación de activos", kind: "veces", formula: "Ingresos operacionales ÷ Total de activos",
    mide: "Cuántos pesos vende por cada peso que tiene en activos, en el período.", usa: ["ingresos", "activos"],
    calcular: (d) => sobre(d.activos, "No hay activos", () => dividir(d.ingresos, d.activos, 100n)) },
];

export function calcularRazones(columnas: Datos[]): Razon[] {
  return DEFINICIONES.map(({ calcular, ...r }) => ({
    ...r,
    valores: columnas.map((d) => {
      const faltan = r.usa.filter((c) => d[c] === null);
      return faltan.length ? no(`Falta: ${faltan.map((c) => nombreCampo(c).toLowerCase()).join(", ")}`) : calcular(d as Record<Campo, bigint> & { dias: number });
    }),
  }));
}

// Lo que no cuadra entre los datos escritos de un período.
export function revisarCifras(d: Datos): string[] {
  const avisos: string[] = [];
  const hay = (...c: Campo[]) => c.every((x) => d[x] !== null);
  if (hay("activos", "pasivos", "patrimonio") && d.activos !== d.pasivos! + d.patrimonio!) avisos.push("El total de activos no es igual a los pasivos más el patrimonio.");
  if (hay("activoCorriente", "activos") && d.activoCorriente! > d.activos!) avisos.push("Los activos corrientes pasan del total de activos.");
  if (hay("pasivoCorriente", "pasivos") && d.pasivoCorriente! > d.pasivos!) avisos.push("Los pasivos corrientes pasan del total de pasivos.");
  if (hay("inventarios", "cxc", "activoCorriente") && d.inventarios! + d.cxc! > d.activoCorriente!) avisos.push("El inventario más las cuentas por cobrar pasan de los activos corrientes.");
  return avisos;
}

export type Analisis = {
  columnas: Datos[];
  razones: Razon[];
  sinDatos: string[];   // períodos sin ningún dato escrito
  avisos: string[];     // lo que no cuadra, con su período
};

export async function armarAnalisis(tx: Tx, desde: string, hasta: string, comparar: Comparativo): Promise<Analisis> {
  const columnas: Datos[] = [];
  for (const c of columnasResultados(desde, hasta, comparar)) columnas.push(columnaDe(c.titulo, c.desde, c.hasta, (await cifrasGuardadas(tx, c.desde, c.hasta)).cifras));
  return {
    columnas,
    razones: calcularRazones(columnas),
    sinDatos: columnas.filter((d) => CAMPOS.every((c) => d[c.clave] === null)).map((d) => d.titulo),
    avisos: columnas.flatMap((d) => revisarCifras(d).map((a) => `${d.titulo}: ${a}`)),
  };
}

export type FiltrosAnalisis = { desde: string; hasta: string; comparar: Comparativo };
export function leerFiltrosAnalisis(sp: Record<string, string | undefined>): FiltrosAnalisis {
  const hoy = hoyISO();
  const hasta = fechaValida(sp.hasta) ? sp.hasta : ultimoDiaMes(hoy);
  const desde = fechaValida(sp.desde) ? sp.desde : `${hoy.slice(0, 4)}-01-01`;
  return {
    desde: desde <= hasta ? desde : `${hasta.slice(0, 7)}-01`, hasta,
    comparar: sp.comparar === "anterior" || sp.comparar === "anio" ? sp.comparar : "ninguno",
  };
}

// ───────────── Observaciones y sugerencias de la firma ─────────────

export type TextoGrupo = { observaciones: string; sugerencias: string };
export type Textos = Record<Grupo, TextoGrupo> & { general: string };
export const MAX_TEXTO = 2000;

export const textosVacios = (): Textos => ({
  liquidez: { observaciones: "", sugerencias: "" }, endeudamiento: { observaciones: "", sugerencias: "" },
  rentabilidad: { observaciones: "", sugerencias: "" }, actividad: { observaciones: "", sugerencias: "" }, general: "",
});

// Lee el formulario: un campo «<grupo>_observaciones» y «<grupo>_sugerencias» por grupo, y «general». Texto plano, sin pasarse del límite.
export function leerTextos(fd: FormData): Textos | string {
  const t = textosVacios();
  const leer = (nombre: string, titulo: string): string => {
    const v = String(fd.get(nombre) ?? "").replace(/\r\n/g, "\n").trim();
    if (v.length > MAX_TEXTO) throw new Error(`${titulo}: pasa de ${MAX_TEXTO} letras.`);
    return v;
  };
  try {
    for (const g of GRUPOS) {
      t[g].observaciones = leer(`${g}_observaciones`, `${NOMBRES_GRUPO[g]} · observaciones`);
      t[g].sugerencias = leer(`${g}_sugerencias`, `${NOMBRES_GRUPO[g]} · sugerencias`);
    }
    t.general = leer("general", "Conclusión general");
  } catch (e) {
    return (e as Error).message;
  }
  return t;
}

// Lo guardado puede venir incompleto o de otra forma: se normaliza.
export function normalizarTextos(crudo: unknown): Textos {
  const t = textosVacios();
  if (!crudo || typeof crudo !== "object") return t;
  const o = crudo as Record<string, unknown>;
  const s = (v: unknown) => (typeof v === "string" ? v : "");
  for (const g of GRUPOS) {
    const x = o[g] as Record<string, unknown> | undefined;
    t[g] = { observaciones: s(x?.observaciones), sugerencias: s(x?.sugerencias) };
  }
  t.general = s(o.general);
  return t;
}

export const hayTextos = (t: Textos) => t.general !== "" || GRUPOS.some((g) => t[g].observaciones !== "" || t[g].sugerencias !== "");

export async function observacionesDe(tx: Tx, desde: string, hasta: string): Promise<{ textos: Textos; por: string | null; en: Date | null }> {
  const [f] = await tx<{ textos: unknown; por: string | null; en: Date }[]>`
    SELECT o.textos, u.nombre AS por, o.actualizado_en AS en
      FROM analisis_observaciones o LEFT JOIN usuarios u ON u.id = o.actualizado_por
     WHERE o.empresa_id = empresa_actual() AND o.desde = ${desde} AND o.hasta = ${hasta}`;
  return f ? { textos: normalizarTextos(f.textos), por: f.por, en: f.en } : { textos: textosVacios(), por: null, en: null };
}

export async function guardarObservaciones(tx: Tx, p: { empresaId: string; usuarioId: string; desde: string; hasta: string; textos: Textos }) {
  await tx`
    INSERT INTO analisis_observaciones (empresa_id, desde, hasta, textos, actualizado_por)
    VALUES (${p.empresaId}, ${p.desde}, ${p.hasta}, ${tx.json(p.textos as never)}, ${p.usuarioId})
    ON CONFLICT (empresa_id, desde, hasta) DO UPDATE SET textos = EXCLUDED.textos, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`;
}
