// Representación impresa del e-CF (Paso 5 de la certificación): un PDF por tipo, con los mismos datos del XML enviado y el código QR de consulta del timbre.
// Todo sale del XML firmado que la DGII ya aceptó: lo impreso no puede diferir de lo enviado.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { DOMParser } from "@xmldom/xmldom";
import QRCode from "qrcode";
import type { Tx } from "./db";
import { armarPdf } from "./exportar.ts";
import { documentoImpreso, type Datos, type Estilo } from "./ecf-impresa-estilos.ts";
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

export const NOMBRES: Record<string, string> = {
  "31": "Factura de Crédito Fiscal Electrónica", "32": "Factura de Consumo Electrónica", "33": "Nota de Débito Electrónica", "34": "Nota de Crédito Electrónica",
  "41": "Comprobante Electrónico de Compras", "43": "Comprobante Electrónico para Gastos Menores", "44": "Comprobante Electrónico para Regímenes Especiales",
  "45": "Comprobante Electrónico Gubernamental", "46": "Comprobante Electrónico para Exportaciones", "47": "Comprobante Electrónico para Pagos al Exterior",
};

const verMonto = (s: string | null) => (s === null ? "" : Number(s).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));

// Tipos sin fecha de vencimiento de la secuencia: factura de consumo (32) y nota de crédito (34); la DGII lo exige así en la representación impresa.
export const SIN_VENCIMIENTO = new Set(["32", "34"]);

// Logo de la marca (el de la ficha de la empresa manda; si no tiene, el de Empire). El inverso lleva la columna en blanco, para fondos verdes.
export async function logoMarca(inverso = false): Promise<string | null> {
  try { return `data:image/png;base64,${(await readFile(path.join(process.cwd(), "public", "marca", inverso ? "logo-inverso.png" : "logo.png"))).toString("base64")}`; } catch { return null; }
}

export type { Estilo } from "./ecf-impresa-estilos.ts";
export const ESTILO_IMPRESO: Estilo = "diagonal";

export async function pdfImpreso(d: Impreso, ambiente: string, logo: string | null, estilo: Estilo = ESTILO_IMPRESO, logoInverso: string | null = null): Promise<Buffer> {
  const qr = await QRCode.toDataURL(urlDelQr(d, ambiente), { errorCorrectionLevel: "M", margin: 1, width: 400 });
  const datos: Datos = { ...d, nombreTipo: NOMBRES[d.tipo] ?? `e-CF tipo ${d.tipo}` };
  return armarPdf(documentoImpreso(estilo, datos, { qr, logo, logoInverso }, !SIN_VENCIMIENTO.has(d.tipo) && !!d.vencimiento));
}

// Un PDF por tipo (el primero de cada uno en la simulación aceptada). 32 menor de RD$250,000 es su propio tipo en el portal.
export async function representacionesImpresas(tx: Tx, empresaId: string): Promise<{ nombre: string; pdf: Buffer }[]> {
  const filas = await tx<{ clase: string; tipo: string; encf: string; xml: string; monto_total: string | null }[]>`
    SELECT clase, tipo, encf, xml, monto_total FROM ecf_set_pruebas WHERE etapa = 4 AND clase = 'ecf' ORDER BY tipo, encf`;
  const [e] = await tx<{ ecf_ambiente: string | null }[]>`SELECT ecf_ambiente FROM empresas WHERE id = ${empresaId}`;
  const ambiente = e?.ecf_ambiente ?? "certecf";
  const logo = (await logoDe(tx, empresaId)) ?? (await logoMarca());
  const logoInv = await logoMarca(true);
  const elegidos = new Map<string, (typeof filas)[number]>();
  for (const r of filas) {
    const clave = r.tipo === "32" && Number(r.monto_total ?? 0) < 250000 ? "32-menor" : r.tipo === "32" ? "32-mayor" : r.tipo;
    if (!elegidos.has(clave)) elegidos.set(clave, r);
  }
  const salida: { nombre: string; pdf: Buffer }[] = [];
  for (const [clave, r] of elegidos) {
    const d = leerImpreso(r.xml);
    salida.push({ nombre: `representacion-${clave}-${r.encf}.pdf`, pdf: await pdfImpreso(d, ambiente, logo, ESTILO_IMPRESO, logoInv) });
  }
  return salida;
}
