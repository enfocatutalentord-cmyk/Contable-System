import ExcelJS from "exceljs";
import { verMonto } from "./montos.ts";
import { ajustar, dataUrl, type Membrete } from "./membrete.ts";

// Modelo común de los reportes descargables: un encabezado y una tabla.
export type Columna = { titulo: string; num?: boolean; ancho?: number };
export type Celda = string | number | null;
export type Tabla = {
  titulo: string;
  empresa: string;
  detalle: string; // período, filtros
  generado: string; // quién y cuándo
  columnas: Columna[];
  filas: Celda[][];
  totales?: Celda[];
  horizontal?: boolean;
  negritas?: number[]; // filas que van en negrita (títulos y totales de los estados financieros)
  firmas?: { rol: string; nombre: string; detalle?: string }[]; // línea de firmas al pie
  sinMarca?: boolean; // documento de un cliente (su factura): sin los colores ni el nombre de Empire
  membrete?: Membrete; // logo y datos de contacto del cliente, arriba del documento
};

// Colores de la marca Empire Tax & Legal (manual de identidad 1.0).
const VERDE = "003D19", DORADO = "B88A40";
const PRODUCTO = "Empire Tax & Legal · Sistema contable";

const numero = (v: Celda) => (v === null || v === "" ? null : Number(v));

export async function aXlsx(t: Tabla): Promise<Buffer> {
  const libro = new ExcelJS.Workbook();
  libro.creator = PRODUCTO;
  const hoja = libro.addWorksheet(t.titulo.slice(0, 31), { pageSetup: { orientation: t.horizontal ? "landscape" : "portrait", fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
  const logo = t.membrete?.logo;
  if (logo) {
    const { ancho, alto } = ajustar(logo, 180, 60);
    const imagen = libro.addImage({ base64: dataUrl(logo), extension: logo.tipo === "image/png" ? "png" : "jpeg" });
    hoja.addImage(imagen, { tl: { col: 0, row: 0 }, ext: { width: ancho, height: alto } });
    for (let i = 0; i < 3; i++) hoja.addRow([""]); // sitio para el logo
  }
  hoja.addRow([t.empresa]).font = { bold: true, size: 13 };
  for (const d of t.membrete?.datos ?? []) hoja.addRow([d]).font = { color: { argb: "FF555555" } };
  hoja.addRow([t.titulo]).font = { bold: true, size: 12, color: { argb: "FF" + VERDE } };
  hoja.addRow([t.detalle]);
  hoja.addRow([t.generado]).font = { italic: true, color: { argb: "FF666666" } };
  hoja.addRow([]);
  const cab = hoja.addRow(t.columnas.map((c) => c.titulo));
  cab.font = { bold: true, color: { argb: "FFFFFFFF" } };
  cab.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FF" + VERDE } };
    c.border = { bottom: { style: "medium", color: { argb: "FF" + DORADO } } };
  });
  const inicio = hoja.rowCount + 1;
  t.filas.forEach((f, n) => {
    const r = hoja.addRow(f.map((v, i) => (t.columnas[i]?.num ? numero(v) : v)));
    if (t.negritas?.includes(n)) r.font = { bold: true };
  });
  if (t.totales) {
    const r = hoja.addRow(t.totales.map((v, i) => (t.columnas[i]?.num ? numero(v) : v)));
    r.font = { bold: true };
    r.eachCell((c) => { c.border = { top: { style: "thin" } }; });
  }
  t.columnas.forEach((c, i) => {
    const col = hoja.getColumn(i + 1);
    col.width = c.ancho ?? (c.num ? 16 : 24);
    if (c.num) {
      col.numFmt = "#,##0.00;[Red]-#,##0.00";
      col.alignment = { horizontal: "right" };
    }
  });
  if (t.firmas?.length) {
    hoja.addRow([]); hoja.addRow([]);
    hoja.addRow(t.firmas.flatMap(() => ["____________________________", ""]));
    hoja.addRow(t.firmas.flatMap((f) => [f.nombre || " ", ""])).font = { bold: true };
    hoja.addRow(t.firmas.flatMap((f) => [[f.rol, f.detalle].filter(Boolean).join(" · "), ""]));
  }
  hoja.views = [{ state: "frozen", ySplit: inicio - 1 }];
  hoja.autoFilter = { from: { row: inicio - 1, column: 1 }, to: { row: inicio - 1, column: t.columnas.length } };
  return Buffer.from(await libro.xlsx.writeBuffer());
}

type PdfMake = {
  setFonts(f: unknown): void;
  setUrlAccessPolicy(cb: (url: string) => boolean): void;
  setLocalAccessPolicy(cb: (path: string) => boolean): void;
  createPdf(d: unknown): { getBuffer(): Promise<Buffer> };
};

// Crea el PDF con fuentes estándar y sin acceso a recursos externos.
export async function armarPdf(doc: unknown): Promise<Buffer> {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const pdfmake: PdfMake = require("pdfmake");
  // Fuentes estándar del PDF (no se incrustan archivos) y sin acceso a recursos externos.
  const fuentes = { normal: "Helvetica", bold: "Helvetica-Bold", italics: "Helvetica-Oblique", bolditalics: "Helvetica-BoldOblique" };
  pdfmake.setFonts({ Helvetica: fuentes });
  pdfmake.setUrlAccessPolicy(() => false);
  // Solo los nombres de las fuentes estándar; ningún otro archivo local.
  pdfmake.setLocalAccessPolicy((ruta) => (Object.values(fuentes) as string[]).includes(ruta));
  return pdfmake.createPdf(doc).getBuffer();
}

export async function aPdf(t: Tabla): Promise<Buffer> {
  const celda = (v: Celda, i: number, negrita = false) => ({
    text: v === null ? "" : t.columnas[i]?.num ? (v === "" ? "" : verMonto(String(v))) : String(v),
    alignment: t.columnas[i]?.num ? "right" : "left",
    bold: negrita,
  });
  const principal = t.sinMarca ? "333333" : VERDE, linea = t.sinMarca ? "888888" : DORADO;
  const cuerpo = [
    t.columnas.map((c) => ({ text: c.titulo, bold: true, color: "#ffffff", fillColor: `#${principal}`, alignment: c.num ? "right" : "left" })),
    ...t.filas.map((f, n) => f.map((v, i) => celda(v, i, t.negritas?.includes(n)))),
    ...(t.totales ? [t.totales.map((v, i) => celda(v, i, true))] : []),
  ];
  const doc = {
    pageSize: "LETTER",
    pageOrientation: t.horizontal ? "landscape" : "portrait",
    pageMargins: [32, 40, 32, 40],
    defaultStyle: { font: "Helvetica", fontSize: 8 },
    info: { title: `${t.titulo} · ${t.empresa}`, creator: t.sinMarca ? t.empresa : PRODUCTO },
    content: [
      ...(t.membrete?.logo ? [{ image: dataUrl(t.membrete.logo), fit: [130, 55], margin: [0, 0, 0, 6] }] : []),
      { text: t.empresa, bold: true, fontSize: 12 },
      ...(t.membrete?.datos ?? []).map((d) => ({ text: d, color: "#555555", margin: [0, 3, 0, 0] })),
      ...(t.membrete?.datos.length ? [{ text: "", margin: [0, 0, 0, 5] }] : []),
      { text: t.titulo, bold: true, fontSize: 11, color: `#${principal}`, margin: [0, 2, 0, 0] },
      { text: t.detalle, margin: [0, 2, 0, 0] },
      { text: t.generado, italics: true, color: "#666666", margin: [0, 2, 0, 10] },
      {
        table: {
          headerRows: 1,
          widths: t.columnas.map((c) => (c.num ? "auto" : "*")),
          body: cuerpo,
        },
        layout: { hLineWidth: (i: number) => (i === 1 ? 0.8 : 0.3), vLineWidth: () => 0, hLineColor: (i: number) => (i === 1 ? `#${linea}` : "#cccccc"), paddingTop: () => 3, paddingBottom: () => 3 },
      },
      ...(t.firmas?.length ? [{
        columns: t.firmas.map((f) => ({
          stack: [
            { text: "", margin: [0, 48, 0, 0] },
            { canvas: [{ type: "line", x1: 0, y1: 0, x2: 200, y2: 0, lineWidth: 0.6 }] },
            { text: f.nombre || " ", bold: true, margin: [0, 4, 0, 0] },
            { text: [f.rol, f.detalle].filter(Boolean).join(" · "), color: "#444444" },
          ],
        })),
        columnGap: 40, unbreakable: true,
      }] : []),
    ],
    footer: (actual: number, total: number) => ({
      columns: [{ text: t.sinMarca ? t.empresa : PRODUCTO, color: `#${principal}` }, { text: `Página ${actual} de ${total}`, alignment: "right", color: "#666666" }],
      margin: [32, 10, 32, 0], fontSize: 7,
    }),
  };
  return armarPdf(doc);
}

export function aCsv(t: Tabla): string {
  const celda = (v: Celda) => {
    let s = v === null ? "" : String(v);
    if (/^[=+\-@]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s; // evita fórmulas inyectadas en Excel
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const filas = [[t.empresa], [t.titulo], [t.detalle], [t.generado], [], t.columnas.map((c) => c.titulo), ...t.filas, ...(t.totales ? [t.totales] : [])];
  return "﻿" + filas.map((f) => f.map(celda).join(",")).join("\r\n");
}
