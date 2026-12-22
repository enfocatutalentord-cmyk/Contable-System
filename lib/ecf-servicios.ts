// Servicios propios de factura electrónica (postulación de Facturador Electrónico, Paso 1): autenticación (semilla y token),
// recepción de e-CF y aprobación comercial. Formatos según los XSD oficiales Semilla v1.0, ARECF v1.0 y ACECF v1.0.
import { createHash, randomBytes } from "node:crypto";
import { DOMParser } from "@xmldom/xmldom";
import forge from "node-forge";
import { db } from "./db.ts";
import { descifrar } from "./ecf-cifrado.ts";
import { leerP12, type Certificado } from "./ecf-certificado.ts";
import { firmarXml, firmaValida } from "./ecf-firma.ts";

export const TAMANO_MAXIMO = 5 * 1024 * 1024; // un e-CF pesa unos KB; 5 MB cubre los de muchas líneas
export const VIDA_SEMILLA_MIN = 5;
export const VIDA_TOKEN_MIN = 60;

export class ErrorServicio extends Error {
  estado: number;
  constructor(mensaje: string, estado: number) { super(mensaje); this.estado = estado; }
}

// ───── Utilidades puras ─────

// «DD-MM-AAAA HH:MM:SS» en hora de República Dominicana (UTC-4, sin horario de verano).
export function fechaHoraRD(d: Date): string {
  const r = new Date(d.getTime() - 4 * 3600_000);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${p(r.getUTCDate())}-${p(r.getUTCMonth() + 1)}-${r.getUTCFullYear()} ${p(r.getUTCHours())}:${p(r.getUTCMinutes())}:${p(r.getUTCSeconds())}`;
}

export const soloDigitos = (s: string | null | undefined) => (s ?? "").replace(/\D/g, "");
export const rncValido = (s: string) => /^(\d{9}|\d{11})$/.test(s);
export const encfValido = (s: string) => /^([a-zA-Z0-9]{13}|[a-zA-Z0-9]{11}|[a-zA-Z0-9]{9})$/.test(s);
export const montoValido = (s: string) => /^[0-9]+\.[0-9]{2}$/.test(s);
export const fechaValida = (s: string) => /^(3[01]|[12][0-9]|0?[1-9])-(1[012]|0?[1-9])-20\d{2}$/.test(s);

export function leerXml(texto: string): Document {
  const errores: string[] = [];
  const doc = new DOMParser({ onError: (_n: string, m: string) => { errores.push(m); } } as never).parseFromString(texto.replace(/^\uFEFF/, "").trim(), "text/xml");
  if (errores.length || !doc?.documentElement) throw new ErrorServicio("El XML no está bien formado", 400);
  return doc;
}

// Texto de la primera etiqueta con ese nombre (los e-CF no repiten estas etiquetas en el nivel que se consulta).
export function etiqueta(doc: Document, nombre: string): string | null {
  const e = doc.getElementsByTagName(nombre).item(0);
  const t = e?.textContent?.trim();
  return t ? t : null;
}

// Certificado que viene dentro de la firma (KeyInfo › X509Data).
export function certificadoDelXml(xml: string): forge.pki.Certificate | null {
  const m = /<X509Certificate>\s*([A-Za-z0-9+/=\s]+?)\s*<\/X509Certificate>/.exec(xml);
  if (!m) return null;
  try {
    const der = forge.util.decode64(m[1].replace(/\s/g, ""));
    return forge.pki.certificateFromAsn1(forge.asn1.fromDer(der));
  } catch { return null; }
}

export type FirmaRevisada = { ok: true; titular: string; identificacion: string | null } | { ok: false; motivo: string };

// Revisa que el XML lleve una sola firma sobre todo el documento, hecha con el certificado que trae y vigente.
export function revisarFirma(xml: string, ahora = new Date()): FirmaRevisada {
  if ((xml.match(/<Signature[\s>]/g) ?? []).length !== 1) return { ok: false, motivo: "El XML debe llevar una sola firma" };
  if (!/<Reference[^>]*URI\s*=\s*(""|'')/.test(xml)) return { ok: false, motivo: "La firma debe cubrir todo el documento" };
  const cert = certificadoDelXml(xml);
  if (!cert) return { ok: false, motivo: "La firma no trae el certificado" };
  if (ahora < cert.validity.notBefore || ahora > cert.validity.notAfter) return { ok: false, motivo: "El certificado no está vigente" };
  if (!firmaValida(xml, forge.pki.certificateToPem(cert))) return { ok: false, motivo: "La firma digital no es válida" };
  const campo = (...n: string[]) => cert.subject.attributes.find((a) => n.includes(a.name ?? "") || n.includes(a.shortName ?? "") || n.includes(a.type ?? ""))?.value as string | undefined;
  return { ok: true, titular: campo("commonName", "CN") ?? "Sin nombre", identificacion: campo("serialNumber", "2.5.4.5") ?? null };
}

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

// ───── Autenticación ─────

export async function nuevaSemilla(ahora = new Date()): Promise<string> {
  const valor = randomBytes(48).toString("base64");
  const sql = db();
  await sql`INSERT INTO ecf_semillas (valor, creada_en) VALUES (${valor}, ${ahora})`;
  // Limpieza de lo vencido (barato: la tabla es chica).
  await sql`DELETE FROM ecf_semillas WHERE creada_en < ${new Date(ahora.getTime() - 24 * 3600_000)}`;
  return `<?xml version="1.0" encoding="utf-8"?><SemillaModel xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xmlns:xsd="http://www.w3.org/2001/XMLSchema"><valor>${valor}</valor><fecha>${ahora.toISOString()}</fecha></SemillaModel>`;
}

// Cambia la semilla firmada por un permiso de acceso. La semilla se gasta aunque la firma falle a medias.
export async function validarSemilla(xml: string, ahora = new Date()): Promise<{ token: string; expira: string; expedido: string }> {
  const doc = leerXml(xml);
  if (doc.documentElement.nodeName !== "SemillaModel") throw new ErrorServicio("El XML no es una semilla", 400);
  const valor = etiqueta(doc, "valor");
  if (!valor) throw new ErrorServicio("La semilla no trae su valor", 400);
  const sql = db();
  const [gastada] = await sql<{ valor: string }[]>`
    UPDATE ecf_semillas SET usada_en = ${ahora}
     WHERE valor = ${valor} AND usada_en IS NULL AND creada_en > ${new Date(ahora.getTime() - VIDA_SEMILLA_MIN * 60_000)}
    RETURNING valor`;
  if (!gastada) throw new ErrorServicio("La semilla no existe, ya se usó o venció", 401);
  const f = revisarFirma(xml, ahora);
  if (!f.ok) throw new ErrorServicio(f.motivo, 401);
  const token = randomBytes(32).toString("base64url");
  const expira = new Date(ahora.getTime() + VIDA_TOKEN_MIN * 60_000);
  await sql`INSERT INTO ecf_tokens (hash, identificacion, titular, creado_en, expira_en) VALUES (${hash(token)}, ${f.identificacion}, ${f.titular}, ${ahora}, ${expira})`;
  await sql`DELETE FROM ecf_tokens WHERE expira_en < ${new Date(ahora.getTime() - 24 * 3600_000)}`;
  return { token, expira: expira.toISOString(), expedido: ahora.toISOString() };
}

// Revisa el encabezado «Authorization: Bearer <token>».
export async function tokenValido(autorizacion: string | null, ahora = new Date()): Promise<boolean> {
  const m = /^Bearer\s+(\S+)$/i.exec(autorizacion ?? "");
  if (!m) return false;
  const [t] = await db()<{ hash: string }[]>`SELECT hash FROM ecf_tokens WHERE hash = ${hash(m[1])} AND expira_en > ${ahora}`;
  return !!t;
}

// ───── Certificado de la empresa que responde ─────

async function certificadoDeRespuesta(empresaId: string): Promise<Certificado | null> {
  const [c] = await db()<{ archivo: Buffer; clave: Buffer }[]>`
    SELECT archivo, clave FROM certificados_ecf WHERE empresa_id = ${empresaId} AND activo ORDER BY principal DESC, subido_en DESC LIMIT 1`;
  if (!c) return null;
  return leerP12(descifrar(c.archivo), descifrar(c.clave).toString("utf8"));
}

async function empresaPorRnc(rnc: string): Promise<string | null> {
  const [e] = await db()<{ id: string }[]>`SELECT id FROM empresas WHERE regexp_replace(COALESCE(rnc, ''), '\D', '', 'g') = ${rnc} ORDER BY creada LIMIT 1`;
  return e?.id ?? null;
}

// ───── Recepción de e-CF (somos el comprador) ─────

export type Acuse = { estado: 0 | 1; motivo: 1 | 2 | 3 | 4 | null; xml: string };

function armarAcuse(d: { emisor: string; comprador: string; encf: string; estado: 0 | 1; motivo: 1 | 2 | 3 | 4 | null }, ahora: Date, cert: Certificado | null): string {
  const xml = `<?xml version="1.0" encoding="utf-8"?><ARECF><DetalleAcusedeRecibo><Version>1.0</Version><RNCEmisor>${d.emisor}</RNCEmisor><RNCComprador>${d.comprador}</RNCComprador><eNCF>${d.encf}</eNCF><Estado>${d.estado}</Estado>${d.motivo ? `<CodigoMotivoNoRecibido>${d.motivo}</CodigoMotivoNoRecibido>` : ""}<FechaHoraAcuseRecibo>${fechaHoraRD(ahora)}</FechaHoraAcuseRecibo></DetalleAcusedeRecibo></ARECF>`;
  return cert ? firmarXml(xml, cert) : xml;
}

// Recibe un e-CF firmado. Responde siempre con un acuse de recibo (ARECF): recibido, o no recibido con su motivo.
export async function recibirEcf(xml: string, ahora = new Date()): Promise<Acuse> {
  const doc = leerXml(xml);
  const raiz = doc.documentElement.nodeName;
  if (raiz !== "ECF" && raiz !== "RFCE") throw new ErrorServicio("El XML no es un e-CF", 400);
  const emisor = soloDigitos(etiqueta(doc, "RNCEmisor"));
  const comprador = soloDigitos(etiqueta(doc, "RNCComprador"));
  const encf = etiqueta(doc, "eNCF") ?? "";
  if (!rncValido(emisor) || !encfValido(encf)) throw new ErrorServicio("El e-CF no trae el RNC del emisor o su e-NCF", 400);
  const sql = db();
  const empresaId = rncValido(comprador) ? await empresaPorRnc(comprador) : null;
  const cert = empresaId ? await certificadoDeRespuesta(empresaId) : null;
  // Sin RNC de comprador que sea nuestro no hay quien firme el acuse: se responde sin firma (motivo 4).
  const dec = async (estado: 0 | 1, motivo: 1 | 2 | 3 | 4 | null) => {
    const acuse = armarAcuse({ emisor, comprador: rncValido(comprador) ? comprador : "000000000", encf, estado, motivo }, ahora, cert);
    await sql`INSERT INTO ecf_recibidos (empresa_id, rnc_emisor, rnc_comprador, encf, estado, motivo, xml, acuse, recibido_en)
              VALUES (${empresaId}, ${emisor}, ${comprador || null}, ${encf}, ${estado}, ${motivo}, ${xml}, ${acuse}, ${ahora})`;
    return { estado, motivo, xml: acuse } as Acuse;
  };
  if (!empresaId) return dec(1, 4);
  const f = revisarFirma(xml, ahora);
  if (!f.ok) return dec(1, 2);
  const [repetido] = await sql`SELECT 1 FROM ecf_recibidos WHERE empresa_id = ${empresaId} AND rnc_emisor = ${emisor} AND encf = ${encf} AND estado = 0`;
  if (repetido) return dec(1, 3);
  return dec(0, null);
}

// ───── Aprobación comercial (nos aprueban o rechazan lo que emitimos) ─────

export async function recibirAprobacion(xml: string, ahora = new Date()): Promise<{ empresaId: string; encf: string; estado: 1 | 2 }> {
  const doc = leerXml(xml);
  if (doc.documentElement.nodeName !== "ACECF") throw new ErrorServicio("El XML no es una aprobación comercial", 400);
  const emisor = soloDigitos(etiqueta(doc, "RNCEmisor"));
  const comprador = soloDigitos(etiqueta(doc, "RNCComprador"));
  const encf = etiqueta(doc, "eNCF") ?? "";
  const estado = Number(etiqueta(doc, "Estado"));
  const monto = etiqueta(doc, "MontoTotal") ?? "";
  const fecha = etiqueta(doc, "FechaEmision") ?? "";
  const motivo = etiqueta(doc, "DetalleMotivoRechazo");
  if (!rncValido(emisor) || !rncValido(comprador) || !encfValido(encf)) throw new ErrorServicio("Faltan o son inválidos el RNC o el e-NCF", 400);
  if (estado !== 1 && estado !== 2) throw new ErrorServicio("El estado debe ser 1 (aceptado) o 2 (rechazado)", 400);
  if (!montoValido(monto) || !fechaValida(fecha)) throw new ErrorServicio("El monto o la fecha de emisión no tienen el formato del XSD", 400);
  if (motivo && motivo.length > 250) throw new ErrorServicio("El motivo pasa de 250 caracteres", 400);
  if (etiqueta(doc, "FechaHoraAprobacionComercial") === null) throw new ErrorServicio("Falta la fecha y hora de la aprobación", 400);
  const f = revisarFirma(xml, ahora);
  if (!f.ok) throw new ErrorServicio(f.motivo, 401);
  const empresaId = await empresaPorRnc(emisor);
  if (!empresaId) throw new ErrorServicio("El RNC del emisor no corresponde a una empresa de este sistema", 400);
  await db()`INSERT INTO ecf_aprobaciones (empresa_id, rnc_emisor, rnc_comprador, encf, estado, motivo, xml, recibido_en)
             VALUES (${empresaId}, ${emisor}, ${comprador}, ${encf}, ${estado}, ${motivo}, ${xml}, ${ahora})`;
  return { empresaId, encf, estado };
}
