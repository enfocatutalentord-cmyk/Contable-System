// Representación impresa del e-CF (Paso 5 de la certificación): un PDF por tipo, con los mismos datos del XML enviado y el código QR de consulta del timbre.
// Todo sale del XML firmado que la DGII ya aceptó: lo impreso no puede diferir de lo enviado.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import QRCode from "qrcode";
import type { Tx } from "./db";
import { armarPdf } from "./exportar.ts";
import { limpiar, logoDe } from "./pdf-analisis.ts";

const VERDE = "#003D19", DORADO = "#B88A40", MARFIL = "#F6F3EC", GRIS = "#5b5b52";

export type Impreso = {
  tipo: string; encf: string; rncEmisor: string; razonEmisor: string; direccionEmisor: string;
  rncComprador: string | null; razonComprador: string | null; fechaEmision: string; vencimiento: string | null;
  fechaFirma: string; codigo: string; total: string; gravado: string | null; exento: string | null; itbis: string | null;
  referencia: { ncf: string; fecha: string; razon: string | null } | null;
  items: { n: string; nombre: string; cantidad: string; precio: string; monto: string }[];
};

function textoDe(el: Element | Document, nombre: string): string | null {
  const x = el.getElementsByTagName(nombre).item(0);
  const t = x?.textContent?.trim();
  return t ? t : null;
}

export function leerImpreso(xml: string): Impreso {
  const doc = new DOMParser({ onError: () => {} } as never).parseFromString(xml.replace(/^\uFEFF/, "").trim(), "text/xml");
  const t = (n: string) => textoDe(doc, n);
  const firma = t("SignatureValue");
  const encf = t("eNCF");
  if (!encf || !firma) throw new Error("El XML no trae e-NCF o firma");
  const items = Array.from(doc.getElementsByTagName("Item")).map((it) => ({
    n: textoDe(it, "NumeroLinea") ?? "", nombre: textoDe(it, "NombreItem") ?? "", cantidad: textoDe(it, "CantidadItem") ?? "",
    precio: textoDe(it, "PrecioUnitarioItem") ?? "", monto: textoDe(it, "MontoItem") ?? "",
  }));
  const ref = t("NCFModificado");
  return {
    tipo: t("TipoeCF") ?? encf.slice(1, 3), encf, rncEmisor: t("RNCEmisor") ?? "", razonEmisor: t("RazonSocialEmisor") ?? "", direccionEmisor: t("DireccionEmisor") ?? "",
    rncComprador: t("RNCComprador") ?? t("IdentificadorExtranjero"), razonComprador: t("RazonSocialComprador"),
    fechaEmision: t("FechaEmision") ?? "", vencimiento: t("FechaVencimientoSecuencia"), fechaFirma: t("FechaHoraFirma") ?? "",
    codigo: firma.replace(/\s+/g, "").slice(0, 6), total: t("MontoTotal") ?? "0.00",
    gravado: t("MontoGravadoTotal"), exento: t("MontoExento"), itbis: t("TotalITBIS"),
    referencia: ref ? { ncf: ref, fecha: t("FechaNCFModificado") ?? "", razon: t("RazonModificacion") } : null, items,
  };
}

// Enlace del QR (Informe Técnico e-CF): consulta del timbre; las facturas de consumo menores de RD$250,000 usan la consulta de resumen (fc.dgii.gov.do).
export function urlDelQr(d: Impreso, ambiente: string): string {
  const pequena = d.tipo === "32" && Number(d.total) < 250000;
  const q = new URLSearchParams();
  if (pequena) {
    q.set("RncEmisor", d.rncEmisor); q.set("ENCF", d.encf); q.set("MontoTotal", d.total); q.set("CodigoSeguridad", d.codigo);
    return `https://fc.dgii.gov.do/${ambiente}/ConsultaTimbreFC?${q.toString().replace(/\+/g, "%20")}`;
  }
  q.set("RncEmisor", d.rncEmisor);
  if (d.rncComprador) q.set("RncComprador", d.rncComprador);
  q.set("ENCF", d.encf); q.set("FechaEmision", d.fechaEmision); q.set("MontoTotal", d.total);
  q.set("FechaFirma", d.fechaFirma); q.set("CodigoSeguridad", d.codigo);
  // La fecha y hora de firma lleva el espacio como %20 y los dos puntos tal cual, como en los ejemplos del Informe Técnico.
  return `https://ecf.dgii.gov.do/${ambiente}/ConsultaTimbre?${q.toString().replace(/\+/g, "%20").replace(/%3A/g, ":")}`;
}

const NOMBRES: Record<string, string> = {
  "31": "Factura de Crédito Fiscal Electrónica", "32": "Factura de Consumo Electrónica", "33": "Nota de Débito Electrónica", "34": "Nota de Crédito Electrónica",
  "41": "Comprobante Electrónico de Compras", "43": "Comprobante Electrónico para Gastos Menores", "44": "Comprobante Electrónico para Regímenes Especiales",
  "45": "Comprobante Electrónico Gubernamental", "46": "Comprobante Electrónico para Exportaciones", "47": "Comprobante Electrónico para Pagos al Exterior",
};

const verMonto = (s: string | null) => (s === null ? "" : Number(s).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// Tipos sin fecha de vencimiento de la secuencia: factura de consumo (32) y nota de crédito (34); la DGII lo exige así en la representación impresa.
export const SIN_VENCIMIENTO = new Set(["32", "34"]);

// Logo de la marca (el de la ficha de la empresa manda; si no tiene, el de Empire).
export async function logoMarca(): Promise<string | null> {
  try { return `data:image/png;base64,${(await readFile(path.join(process.cwd(), "public", "marca", "logo.png"))).toString("base64")}`; } catch { return null; }
}

export async function pdfImpreso(d: Impreso, ambiente: string, logo: string | null): Promise<Buffer> {
  const url = urlDelQr(d, ambiente);
  const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 1, width: 400 });
  const ancho = 532;
  const dato = (a: string, b: string | null) => (b ? { text: [{ text: `${a}  `, color: GRIS, fontSize: 8 }, { text: limpiar(b), bold: true }], margin: [0, 1.5, 0, 1.5] } : null);
  const tarjeta = (contenido: unknown[], relleno = MARFIL) => ({
    table: { widths: ["*"], body: [[{ stack: contenido.filter((x) => x), margin: [10, 8, 10, 8] }]] },
    layout: { hLineWidth: () => 0, vLineWidth: (i: number) => (i === 0 ? 3 : 0), vLineColor: () => DORADO, fillColor: () => relleno },
  });
  const cab = (x: string, a = "left") => ({ text: x, bold: true, color: "#ffffff", fillColor: VERDE, alignment: a, fontSize: 8.5, margin: [0, 2, 0, 2] });
  const conVencimiento = !SIN_VENCIMIENTO.has(d.tipo) && !!d.vencimiento;
  const filasDetalle = d.items.map((i, n) => {
    const fondo = n % 2 ? "#faf8f3" : undefined;
    return [{ text: i.n, fillColor: fondo }, { text: limpiar(i.nombre), fillColor: fondo }, { text: i.cantidad, alignment: "right", fillColor: fondo }, { text: verMonto(i.precio), alignment: "right", fillColor: fondo }, { text: verMonto(i.monto), alignment: "right", fillColor: fondo }];
  });
  const totales = [
    ...(d.gravado ? [["Monto gravado", verMonto(d.gravado)]] : []),
    ...(d.exento ? [["Monto exento", verMonto(d.exento)]] : []),
    ...(d.itbis ? [["ITBIS", verMonto(d.itbis)]] : []),
  ].map(([a, b]) => [{ text: a, color: GRIS }, { text: b, alignment: "right" }]);
  const doc = {
    pageSize: "LETTER", pageMargins: [40, 36, 40, 50], defaultStyle: { font: "Helvetica", fontSize: 9, color: "#1d1d1b" },
    footer: () => ({ text: "Representación impresa de comprobante fiscal electrónico · Empire Tax & Legal", alignment: "center", fontSize: 7.5, color: "#8a8a80", margin: [40, 14, 40, 0] }),
    content: [
      // Encabezado: logo y razón social; a la derecha, el tipo de comprobante en un recuadro verde.
      { columns: [
        { width: 78, stack: [logo ? { image: logo, fit: [70, 72] } : { text: "" }] },
        { width: "*", margin: [8, 4, 0, 0], stack: [
          { text: limpiar(d.razonEmisor), bold: true, fontSize: 14, color: VERDE },
          { text: "Comprobante fiscal electrónico", color: GRIS, fontSize: 8.5, margin: [0, 2, 0, 0] },
        ] },
        { width: 215, table: { widths: ["*"], body: [[{ text: NOMBRES[d.tipo] ?? `e-CF tipo ${d.tipo}`, bold: true, fontSize: 11.5, color: "#ffffff", alignment: "center", margin: [6, 8, 6, 8] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => VERDE } },
      ] },
      { canvas: [{ type: "line", x1: 0, y1: 5, x2: ancho, y2: 5, lineWidth: 1.5, lineColor: DORADO }], margin: [0, 0, 0, 10] },
      // Emisor y fecha de emisión a la izquierda; e-NCF y vencimiento a la derecha.
      { columns: [
        { width: "*", ...tarjeta([dato("RNC", d.rncEmisor), dato("Dirección", d.direccionEmisor), dato("Fecha de emisión", d.fechaEmision)]) },
        { width: 12, text: "" },
        { width: 215, ...tarjeta([
          { text: "e-NCF", color: GRIS, fontSize: 8 },
          { text: d.encf, bold: true, fontSize: 14, color: VERDE, margin: [0, 1, 0, 3] },
          ...(conVencimiento ? [dato("Fecha de vencimiento", d.vencimiento)] : []),
        ]) },
      ] },
      { ...tarjeta([
        { text: "Comprador", bold: true, color: VERDE, fontSize: 9, margin: [0, 0, 0, 2] },
        dato("Razón social", d.razonComprador), dato("RNC / identificación", d.rncComprador),
        d.referencia ? dato("Documento que modifica", `${d.referencia.ncf} (${d.referencia.fecha})`) : null,
        d.referencia?.razon ? dato("Razón de la modificación", d.referencia.razon) : null,
      ], "#ffffff"), margin: [0, 8, 0, 0] },
      { table: { headerRows: 1, widths: [24, "*", 50, 74, 84], body: [[cab("#"), cab("Descripción"), cab("Cant.", "right"), cab("Precio", "right"), cab("Monto", "right")], ...filasDetalle] },
        layout: { hLineWidth: (i: number, n: { table: { body: unknown[] } }) => (i === n.table.body.length ? 0.8 : 0), vLineWidth: () => 0, hLineColor: () => DORADO, paddingTop: () => 4, paddingBottom: () => 4 }, margin: [0, 12, 0, 0] },
      // Totales y, a la izquierda, el código QR con su código de seguridad y la fecha y hora de la firma debajo.
      { columns: [
        { width: 200, margin: [0, 14, 0, 0], unbreakable: true, stack: [
          { image: qr, width: 120 },
          { text: `Código de seguridad: ${d.codigo}`, bold: true, margin: [0, 3, 0, 1], fontSize: 8.5 },
          { text: `Fecha y hora de firma digital: ${d.fechaFirma}`, fontSize: 8 },
        ] },
        { width: "*", text: "" },
        { width: 210, margin: [0, 10, 0, 0], stack: [
          ...(totales.length ? [{ table: { widths: ["*", 90], body: totales }, layout: "noBorders" }] : []),
          { table: { widths: ["*", "auto"], body: [[{ text: "TOTAL", bold: true, color: "#ffffff", margin: [0, 3, 0, 3] }, { text: `RD$ ${verMonto(d.total)}`, bold: true, color: "#ffffff", alignment: "right", fontSize: 11, margin: [0, 2, 0, 2] }]] }, layout: { hLineWidth: () => 0, vLineWidth: () => 0, fillColor: () => VERDE, paddingLeft: () => 10, paddingRight: () => 10 }, margin: [0, 6, 0, 0] },
        ] },
      ] },
    ],
  };
  return armarPdf(doc);
}

// Un PDF por tipo (el primero de cada uno en la simulación aceptada). 32 menor de RD$250,000 es su propio tipo en el portal.
export async function representacionesImpresas(tx: Tx, empresaId: string): Promise<{ nombre: string; pdf: Buffer }[]> {
  const filas = await tx<{ clase: string; tipo: string; encf: string; xml: string; monto_total: string | null }[]>`
    SELECT clase, tipo, encf, xml, monto_total FROM ecf_set_pruebas WHERE etapa = 4 AND clase = 'ecf' ORDER BY tipo, encf`;
  const [e] = await tx<{ ecf_ambiente: string | null }[]>`SELECT ecf_ambiente FROM empresas WHERE id = ${empresaId}`;
  const ambiente = e?.ecf_ambiente ?? "certecf";
  const logo = (await logoDe(tx, empresaId)) ?? (await logoMarca());
  const elegidos = new Map<string, (typeof filas)[number]>();
  for (const r of filas) {
    const clave = r.tipo === "32" && Number(r.monto_total ?? 0) < 250000 ? "32-menor" : r.tipo === "32" ? "32-mayor" : r.tipo;
    if (!elegidos.has(clave)) elegidos.set(clave, r);
  }
  const salida: { nombre: string; pdf: Buffer }[] = [];
  for (const [clave, r] of elegidos) {
    const d = leerImpreso(r.xml);
    salida.push({ nombre: `representacion-${clave}-${r.encf}.pdf`, pdf: await pdfImpreso(d, ambiente, logo) });
  }
  return salida;
}
