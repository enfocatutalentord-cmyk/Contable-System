// Representación impresa del e-CF (Paso 5 de la certificación): un PDF por tipo, con los mismos datos del XML enviado y el código QR de consulta del timbre.
// Todo sale del XML firmado que la DGII ya aceptó: lo impreso no puede diferir de lo enviado.
import { DOMParser } from "@xmldom/xmldom";
import QRCode from "qrcode";
import type { Tx } from "./db";
import { armarPdf } from "./exportar.ts";
import { limpiar, logoDe } from "./pdf-analisis.ts";

const VERDE = "#003D19", DORADO = "#B88A40";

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

export async function pdfImpreso(d: Impreso, ambiente: string, logo: string | null): Promise<Buffer> {
  const url = urlDelQr(d, ambiente);
  const qr = await QRCode.toDataURL(url, { errorCorrectionLevel: "M", margin: 2, width: 360 });
  const linea = (a: string, b: string | null) => (b ? { text: [{ text: `${a}: `, bold: true, color: "#555555" }, { text: limpiar(b) }], margin: [0, 1, 0, 1] } : null);
  const cab = (x: string, a = "left") => ({ text: x, bold: true, color: "#ffffff", fillColor: VERDE, alignment: a });
  const izquierda = [
    logo ? { image: logo, fit: [130, 55], margin: [0, 0, 0, 4] } : null,
    { text: limpiar(d.razonEmisor), bold: true, fontSize: 11, color: VERDE },
    linea("RNC", d.rncEmisor), linea("Dirección", d.direccionEmisor),
    linea("Fecha de emisión", d.fechaEmision),   // a la izquierda, bajo los datos del emisor
  ].filter((x) => x);
  const derecha = [
    { text: NOMBRES[d.tipo] ?? `e-CF tipo ${d.tipo}`, bold: true, fontSize: 13, color: VERDE, alignment: "right" },
    { text: `e-NCF: ${d.encf}`, bold: true, fontSize: 11, alignment: "right", margin: [0, 3, 0, 0] },
    ...(!SIN_VENCIMIENTO.has(d.tipo) && d.vencimiento ? [{ text: `Fecha de vencimiento: ${d.vencimiento}`, alignment: "right", margin: [0, 2, 0, 0] }] : []),
  ];
  const comprador = [
    linea("Razón social del comprador", d.razonComprador), linea("RNC / identificación del comprador", d.rncComprador),
    d.referencia ? linea("Documento que modifica", `${d.referencia.ncf} (${d.referencia.fecha})`) : null,
    d.referencia?.razon ? linea("Razón de la modificación", d.referencia.razon) : null,
  ].filter((x) => x);
  const doc = {
    pageSize: "LETTER", pageMargins: [40, 40, 40, 40], defaultStyle: { font: "Helvetica", fontSize: 9 },
    content: [
      { columns: [{ stack: izquierda, width: "*" }, { stack: derecha, width: 230 }] },
      { canvas: [{ type: "line", x1: 0, y1: 4, x2: 532, y2: 4, lineWidth: 1.2, lineColor: DORADO }], margin: [0, 2, 0, 6] },
      ...(comprador.length ? [{ stack: comprador }] : []),
      { text: "Detalle", bold: true, fontSize: 11, color: VERDE, margin: [0, 12, 0, 3] },
      { table: { headerRows: 1, widths: [24, "*", 50, 70, 80], body: [
        [cab("#"), cab("Descripción"), cab("Cant.", "right"), cab("Precio", "right"), cab("Monto", "right")],
        ...d.items.map((i) => [i.n, limpiar(i.nombre), { text: i.cantidad, alignment: "right" }, { text: verMonto(i.precio), alignment: "right" }, { text: verMonto(i.monto), alignment: "right" }]),
      ] }, layout: { hLineWidth: (i: number) => (i === 1 ? 0.8 : 0.3), vLineWidth: () => 0, hLineColor: (i: number) => (i === 1 ? DORADO : "#cccccc") } },
      { table: { widths: ["*", 100], body: [
        ...(d.gravado ? [["Monto gravado", { text: verMonto(d.gravado), alignment: "right" }]] : []),
        ...(d.exento ? [["Monto exento", { text: verMonto(d.exento), alignment: "right" }]] : []),
        ...(d.itbis ? [["ITBIS", { text: verMonto(d.itbis), alignment: "right" }]] : []),
        [{ text: "Total", bold: true }, { text: `RD$ ${verMonto(d.total)}`, bold: true, alignment: "right" }],
      ] }, layout: "noBorders", margin: [300, 8, 0, 0] },
      // Código QR y, debajo de él, el código de seguridad y la fecha y hora de la firma digital.
      { stack: [
        { image: qr, width: 130 },
        { text: `Código de seguridad: ${d.codigo}`, bold: true, margin: [0, 2, 0, 1] },
        { text: `Fecha y hora de firma digital: ${d.fechaFirma}` },
      ], margin: [0, 18, 0, 0], unbreakable: true },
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
  const logo = await logoDe(tx, empresaId);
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
