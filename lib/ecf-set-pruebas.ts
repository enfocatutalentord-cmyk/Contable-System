// Set de pruebas de la certificación de la DGII (portal CerteCF, Paso 2): un Excel con los datos de cada caso (hoja «ECF») y los
// resúmenes de factura de consumo menores a RD$250,000 (hoja «RFCE»). Aquí se lee el Excel y se arma el XML de cada caso siguiendo el
// orden de los XSD oficiales de cada tipo (lib/ecf-esquemas.json, generado por herramientas/ecf/esquemas.py); las columnas del Excel
// se llaman igual que las etiquetas del XML, con el número de repetición entre corchetes: FormaPago[2], TipoCodigo[1][3].
import ExcelJS from "exceljs";
import esquemas from "./ecf-esquemas.json" with { type: "json" };
import type { Certificado } from "./ecf-certificado.ts";
import { codigoSeguridad, firmarXml } from "./ecf-firma.ts";
import { escapar, fechaHoraFirma } from "./ecf-xml.ts";

type Nodo = { n: string; min: number; max: number; h?: Nodo[] };
const ESQUEMAS = esquemas as unknown as Record<string, Nodo>;

export class ErrorSet extends Error {}

export type Fila = {
  caso: string;
  valores: Map<string, string>;       // columna (sin espacios, en minúsculas) → valor
  columnas: Map<string, string>;      // columna normalizada → nombre original
};
export type SetLeido = { ecf: Fila[]; rfce: Fila[] };

const MARCA_VACIO = "#e";
const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
// Nombres del Excel que no coinciden con la etiqueta del XML (padre/etiqueta → columna).
const ALIAS: Record<string, string> = { "descuentoorecargo/numerolinea": "NumeroLineaDoR" };

export async function leerSet(datos: ArrayBuffer | Uint8Array): Promise<SetLeido> {
  const libro = new ExcelJS.Workbook();
  try {
    await libro.xlsx.load(datos as never);
  } catch {
    throw new ErrorSet("El archivo no es un Excel (.xlsx) válido");
  }
  const hoja = (nombre: string) => libro.worksheets.find((h) => h.name.trim().toLowerCase() === nombre.toLowerCase());
  const filasDe = (nombre: string, obligatoria: boolean): Fila[] => {
    const h = hoja(nombre);
    if (!h) {
      if (obligatoria) throw new ErrorSet(`El Excel no trae la hoja «${nombre}»: ¿es el set de pruebas que se descarga del portal de certificación?`);
      return [];
    }
    const nombres: string[] = [];
    h.getRow(1).eachCell({ includeEmpty: false }, (c, n) => { nombres[n] = c.text.trim(); });
    const out: Fila[] = [];
    h.eachRow({ includeEmpty: false }, (row, r) => {
      if (r === 1) return;
      const valores = new Map<string, string>();
      const columnas = new Map<string, string>();
      row.eachCell({ includeEmpty: false }, (c, n) => {
        const col = nombres[n];
        const v = c.text.trim();
        if (!col || !v || v.toLowerCase() === MARCA_VACIO) return;
        valores.set(norm(col), v);
        columnas.set(norm(col), col);
      });
      const caso = valores.get("casoprueba");
      if (!caso) return;
      out.push({ caso, valores, columnas });
    });
    return out;
  };
  return { ecf: filasDe("ECF", true), rfce: filasDe("RFCE", false) };
}

// ───── Armado del XML ─────

export type ResultadoXml = { xml: string; sinUsar: string[]; faltan: string[] };

export function armarDesdeFila(esquema: string, fila: Fila, o: { ahora: Date; codigoSeguridadeCF?: string }): ResultadoXml {
  const raiz = ESQUEMAS[esquema];
  if (!raiz) throw new ErrorSet(`No hay esquema para el tipo ${esquema}`);
  const usadas = new Set<string>();
  const faltan: string[] = [];

  const valor = (nombre: string, idx: number[], padre: string): string | null => {
    const col = ALIAS[`${padre}/${nombre}`.toLowerCase()] ?? nombre;
    const con = norm(col) + idx.map((i) => `[${i}]`).join("");
    let v = fila.valores.get(con);
    let clave = con;
    // Sin número de repetición (Subtotales, por ejemplo, tiene una sola columna para el primero).
    if (v === undefined && idx.length && idx.every((i) => i === 1)) { clave = norm(col); v = fila.valores.get(clave); }
    if (v === undefined) return null;
    usadas.add(clave);
    return v;
  };

  function dibujar(n: Nodo, idx: number[], padre: string, ruta: string): string {
    const una = (ix: number[]): string => {
      if (!n.h) {
        let v: string | null;
        if (n.n === "FechaHoraFirma") v = fechaHoraFirma(o.ahora);
        else if (n.n === "CodigoSeguridadeCF" && o.codigoSeguridadeCF) v = o.codigoSeguridadeCF;
        else v = valor(n.n, ix, padre);
        return v === null ? "" : `<${n.n}>${escapar(v)}</${n.n}>`;
      }
      const hijos = n.h.map((h) => ({ h, x: dibujar(h, ix, n.n, `${ruta}/${n.n}`) }));
      const dentro = hijos.map((c) => c.x).join("");
      if (!dentro) return "";
      for (const c of hijos) if (!c.x && c.h.min >= 1) faltan.push(`${ruta}/${n.n}/${c.h.n}`.replace(/^\//, ""));
      return `<${n.n}>${dentro}</${n.n}>`;
    };
    if (n.max <= 1) return una(idx);
    let out = "";
    for (let i = 1; i <= Math.min(n.max, 1000); i++) {
      const x = una([...idx, i]);
      if (!x) break;
      out += x;
    }
    return out;
  }

  const cuerpo = dibujar(raiz, [], "", "");
  if (!cuerpo) throw new ErrorSet(`El caso ${fila.caso} no trae datos`);
  const sinUsar = [...fila.valores.keys()].filter((k) => !usadas.has(k) && k !== "casoprueba").map((k) => fila.columnas.get(k) ?? k);
  return { xml: `<?xml version="1.0" encoding="utf-8"?>${cuerpo}`, sinUsar, faltan: [...new Set(faltan)] };
}

// ───── El set completo ─────

export type CasoPrueba = {
  caso: string;
  clase: "ecf" | "rfce";
  tipo: string;
  encf: string;
  montoTotal: string | null;
  xmlFirmado: string;
  codigoSeguridad: string;
  archivo: string;                    // RNCEmisorEncf.xml, como lo pide la DGII
  sinUsar: string[];
  faltan: string[];
};

const valorDe = (f: Fila, col: string) => f.valores.get(norm(col)) ?? null;

export function generarCasos(set: SetLeido, cert: Pick<Certificado, "llavePem" | "certBase64">, ahora: Date): CasoPrueba[] {
  const out: CasoPrueba[] = [];
  const codigos = new Map<string, string>();
  for (const f of set.ecf) {
    const tipo = valorDe(f, "TipoeCF"), encf = valorDe(f, "ENCF");
    if (!tipo || !encf) throw new ErrorSet(`El caso ${f.caso} no trae TipoeCF o ENCF`);
    if (!ESQUEMAS[tipo] || tipo === "RFCE") throw new ErrorSet(`El caso ${f.caso} es del tipo ${tipo}, que no tiene esquema`);
    const r = armarDesdeFila(tipo, f, { ahora });
    const firmado = firmarXml(r.xml, cert);
    const codigo = codigoSeguridad(firmado);
    codigos.set(encf, codigo);
    out.push({
      caso: f.caso, clase: "ecf", tipo, encf, montoTotal: valorDe(f, "MontoTotal"), xmlFirmado: firmado, codigoSeguridad: codigo,
      archivo: `${valorDe(f, "RNCEmisor") ?? ""}${encf}.xml`, sinUsar: r.sinUsar, faltan: r.faltan,
    });
  }
  // El resumen de una factura de consumo menor a RD$250,000 lleva el código de seguridad de la factura íntegra del mismo e-NCF.
  for (const f of set.rfce) {
    const tipo = valorDe(f, "TipoeCF") ?? "32", encf = valorDe(f, "ENCF");
    if (!encf) throw new ErrorSet(`El resumen ${f.caso} no trae ENCF`);
    const codigo = codigos.get(encf);
    if (!codigo) throw new ErrorSet(`El resumen ${f.caso} (${encf}) no tiene su factura íntegra en la hoja «ECF»`);
    const r = armarDesdeFila("RFCE", f, { ahora, codigoSeguridadeCF: codigo });
    const firmado = firmarXml(r.xml, cert);
    out.push({
      caso: f.caso, clase: "rfce", tipo, encf, montoTotal: valorDe(f, "MontoTotal"), xmlFirmado: firmado, codigoSeguridad: codigo,
      archivo: `${valorDe(f, "RNCEmisor") ?? ""}${encf}.xml`, sinUsar: r.sinUsar, faltan: r.faltan,
    });
  }
  return out;
}
