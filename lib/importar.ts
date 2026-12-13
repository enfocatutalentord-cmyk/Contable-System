// Importar y exportar con Excel (correcciones del 12-dic, punto 2). Cada lista tiene su plantilla; al subirla se revisa fila por fila y solo se
// guarda si no queda ningún error. Lo que ya existe no se duplica: se avisa (en servicios, se actualizan sus precios).
import ExcelJS from "exceljs";
import { buscarEncabezado, leerCsv, leerXlsx, normal, type Celda } from "./archivos-banco.ts";

export const MAX_FILAS = 500;

export type Columna = { clave: string; titulo: string; obligatoria?: boolean; texto?: boolean; ayuda: string };
export type Valores = Record<string, string>;
export type Revisada = { fila: number; datos: Valores; errores: string[]; aviso: string | null; accion: "crear" | "actualizar" | "omitir"; id?: string };

const c = (clave: string, titulo: string, ayuda: string, extra: Partial<Columna> = {}): Columna => ({ clave, titulo, ayuda, ...extra });
const IDENTIFICACION = c("rnc", "RNC o cédula", "9 dígitos el RNC, 11 la cédula. Los guiones no importan.", { texto: true });
const CONTACTO = [
  c("telefono", "Teléfono", "Opcional.", { texto: true }), c("correo", "Correo", "Opcional."), c("direccion", "Dirección", "Opcional."),
];

export const LISTAS = {
  "clientes-firma": {
    nombre: "Clientes", uno: "cliente",
    columnas: [
      c("nombre", "Nombre o razón social", "Como está en la DGII.", { obligatoria: true }), c("nombre_comercial", "Nombre comercial", "Opcional."),
      IDENTIFICACION, ...CONTACTO,
      c("tipo_cliente", "Tipo de cliente", "Fijo, Esporádico o Por trabajo. Opcional."), c("como_llego", "Cómo llegó", "Opcional: Recomendación, Redes sociales, etc."),
      c("referido_por", "Quién lo refirió", "Solo si llegó referido."),
    ],
  },
  clientes: {
    nombre: "Clientes de facturación", uno: "cliente",
    columnas: [
      c("nombre", "Nombre o razón social", "Obligatorio.", { obligatoria: true }), IDENTIFICACION, ...CONTACTO,
      c("dias_credito", "Días de crédito", "De 0 a 365. Vacío = 0."),
    ],
  },
  proveedores: {
    nombre: "Proveedores", uno: "proveedor",
    columnas: [
      c("nombre", "Nombre o razón social", "Obligatorio.", { obligatoria: true }), IDENTIFICACION, ...CONTACTO,
      c("dias_credito", "Días de crédito", "De 0 a 365. Vacío = 0."),
    ],
  },
  servicios: {
    nombre: "Productos y servicios", uno: "servicio",
    columnas: [
      c("codigo", "Código", "Opcional. Con él se reconoce el servicio que ya existe.", { texto: true }),
      c("nombre", "Nombre", "Obligatorio.", { obligatoria: true }),
      c("grupo", "Grupo", "Opcional: uno de los grupos de la lista de precios."),
      c("precio", "Precio general", "Sin ITBIS. Obligatorio en un servicio nuevo."),
      c("itbis", "ITBIS", "18, 16 o Exento. Vacío en uno nuevo = 18."),
      c("pequena", "Pequeña", "Precio de esa categoría. Opcional."), c("mediana", "Mediana", "Opcional."), c("grande", "Grande", "Opcional."),
      c("emprendedor", "Emprendedor", "Opcional."),
    ],
  },
  empleados: {
    nombre: "Empleados", uno: "empleado",
    columnas: [
      c("nombre", "Nombre", "Obligatorio.", { obligatoria: true }), c("cedula", "Cédula", "11 dígitos.", { texto: true }), c("cargo", "Cargo", "Opcional."),
      c("fecha_ingreso", "Fecha de ingreso", "Día/mes/año. Opcional.", { texto: true }), c("sueldo", "Sueldo mensual", "Opcional."),
    ],
  },
} satisfies Record<string, { nombre: string; uno: string; columnas: Columna[] }>;

export type TipoLista = keyof typeof LISTAS;
export const esLista = (t: string): t is TipoLista => Object.hasOwn(LISTAS, t);

export class ErrorImportar extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

const fechaTexto = (d: Date) => d.toISOString().slice(0, 10);
const enTexto = (v: Celda): string => (v === null ? "" : v instanceof Date ? fechaTexto(v) : typeof v === "number" ? String(Math.round(v * 10000) / 10000) : String(v).trim());

// Lee la plantilla (Excel o CSV) y devuelve sus filas por clave de columna, con el número de fila que se ve en Excel.
export async function leerLista(tipo: TipoLista, b: Uint8Array): Promise<{ fila: number; datos: Valores }[]> {
  const excel = b[0] === 0x50 && b[1] === 0x4b;
  if (b[0] === 0xd0 && b[1] === 0xcf) throw new ErrorImportar("Ese archivo es de Excel 97-2003 (.xls). Guárdalo como «Libro de Excel (.xlsx)».");
  let filas: Celda[][];
  try {
    filas = excel ? await leerXlsx(b) : leerCsv(new TextDecoder("utf-8", { fatal: true }).decode(b));
  } catch {
    throw new ErrorImportar("No se pudo leer el archivo. Usa la plantilla en Excel (.xlsx) o CSV.");
  }
  const columnas: Columna[] = LISTAS[tipo].columnas;
  const titulos = new Map(columnas.map((x) => [normal(x.titulo), x.clave]));
  const inicio = filas.slice(0, 20).findIndex((f) => f.some((v) => titulos.get(normal(v)) === "nombre"));
  const encabezado = inicio >= 0 ? inicio : filas.length ? buscarEncabezado(filas) : 0;
  const claves = (filas[encabezado] ?? []).map((v) => titulos.get(normal(v)) ?? null);
  const faltan = columnas.filter((x) => x.obligatoria && !claves.includes(x.clave));
  if (faltan.length) throw new ErrorImportar(`Al archivo le falta la columna «${faltan[0].titulo}». Descarga la plantilla y llénala.`);
  const salida = filas.slice(encabezado + 1).map((f, i) => ({
    fila: encabezado + 2 + i,
    datos: Object.fromEntries(columnas.map((x) => [x.clave, claves.includes(x.clave) ? enTexto(f[claves.indexOf(x.clave)] ?? null) : ""])) as Valores,
  })).filter((f) => Object.values(f.datos).some(Boolean));
  if (!salida.length) throw new ErrorImportar("El archivo no tiene filas para importar.");
  if (salida.length > MAX_FILAS) throw new ErrorImportar(`El archivo tiene ${salida.length} filas; se importan hasta ${MAX_FILAS} por vez.`);
  return salida;
}

// La plantilla vacía, o la lista actual en el mismo formato (para corregir y volver a subir).
export async function libroDeLista(tipo: TipoLista, filas: Valores[] = []): Promise<Uint8Array> {
  const def = LISTAS[tipo];
  const columnas: Columna[] = def.columnas;
  const libro = new ExcelJS.Workbook();
  const hoja = libro.addWorksheet(def.nombre.slice(0, 31), { views: [{ state: "frozen", ySplit: 1 }] });
  hoja.columns = columnas.map((x) => ({ header: x.titulo, key: x.clave, width: Math.max(16, x.titulo.length + 4), style: x.texto ? { numFmt: "@" } : {} }));
  hoja.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
  hoja.getRow(1).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF003D19" } };
  for (const f of filas) hoja.addRow(f);
  const ayuda = libro.addWorksheet("Cómo llenarla");
  ayuda.columns = [{ header: "Columna", width: 28 }, { header: "Qué se escribe", width: 70 }, { header: "Obligatoria", width: 12 }];
  ayuda.getRow(1).font = { bold: true };
  for (const x of columnas) ayuda.addRow([x.titulo, x.ayuda, x.obligatoria ? "Sí" : ""]);
  return new Uint8Array(await libro.xlsx.writeBuffer());
}

export const soloDigitos = (v: string) => v.replace(/[^0-9]/g, "");

// RNC o cédula escrita en la hoja: vacío, 9 u 11 dígitos. Excel suele comerse el cero de delante: se dice en vez de adivinar.
export function identificacion(v: string): { rnc: string | null; tipo: "rnc" | "cedula" | null; error: string | null } {
  if (!v) return { rnc: null, tipo: null, error: null };
  const d = v.replace(/[\s-]/g, "");
  if (/^\d{9}$/.test(d)) return { rnc: d, tipo: "rnc", error: null };
  if (/^\d{11}$/.test(d)) return { rnc: d, tipo: "cedula", error: null };
  return { rnc: null, tipo: null, error: `«${v}» no es un RNC (9 dígitos) ni una cédula (11). Si Excel le quitó un cero, escríbelo como texto.` };
}

export const correoMalo = (v: string) => (v && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(v) ? `El correo «${v}» no es válido.` : null);

// Repetidos dentro del mismo archivo: la segunda vez es un error.
export function repetidos(filas: Revisada[], clave: (f: Revisada) => string | null, que: string) {
  const vistas = new Map<string, number>();
  for (const f of filas) {
    const k = clave(f);
    if (!k) continue;
    const antes = vistas.get(k);
    if (antes !== undefined) f.errores.push(`${que} repetido: ya está en la fila ${antes}.`);
    else vistas.set(k, f.fila);
  }
}

// «31/12/2026», «31-12-2026» o «2026-12-31» → AAAA-MM-DD; null si no es una fecha.
export function fechaDeHoja(v: string): string | null {
  const m = v.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  const f = m ? `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}` : v;
  return /^\d{4}-\d{2}-\d{2}$/.test(f) && !Number.isNaN(Date.parse(f)) && new Date(f).toISOString().slice(0, 10) === f ? f : null;
}
