// Consulta del timbre de un comprobante electrónico en la página pública de la DGII: la misma a la que lleva el código QR de la factura
// (https://ecf.dgii.gov.do/ecf/ConsultaTimbre?RncEmisor=…&ENCF=…; las facturas de consumo menores de RD$250,000 usan fc.dgii.gov.do).
// Reconstrucción, entrega 7. La página devuelve un texto («No fue encontrada la factura (e-CF).» cuando no existe); el texto de una factura
// que sí existe no se ha podido ver, así que solo se afirma lo que se reconoce y, si no, se devuelve lo que dijo la DGII sin decidir.
// La función de red se puede cambiar en las pruebas. Nada de esto sirve para el NCF de serie B: esa consulta de la DGII no se deja usar
// desde un programa (responde 403), por eso un NCF de serie B solo se revisa en su forma.

export const HOSTS_TIMBRE = ["ecf.dgii.gov.do", "fc.dgii.gov.do"];
// Los datos del timbre, con los nombres que usa la DGII en la dirección del QR.
export const PARAMETROS = ["RncEmisor", "RncComprador", "ENCF", "FechaEmision", "MontoTotal", "FechaFirma", "CodigoSeguridad"] as const;
export type ParametroTimbre = (typeof PARAMETROS)[number];

// Dirección de la consulta a partir de los datos sueltos. Los de consumo menores de RD$250,000 van a la consulta «FC».
export function urlDeTimbre(datos: Partial<Record<ParametroTimbre, string>>, consumo = false): string {
  const q = new URLSearchParams();
  for (const k of PARAMETROS) { const v = datos[k]?.trim(); if (v) q.set(k, v); }
  return consumo ? `https://fc.dgii.gov.do/eCF/ConsultaTimbreFC?${q}` : `https://ecf.dgii.gov.do/ecf/ConsultaTimbre?${q}`;
}

// La dirección que trae el QR, reconstruida con solo los datos conocidos y solo si es de la DGII: nada de lo que escriba un cliente se usa
// para decidir a dónde se conecta el servidor.
export function urlDelQr(texto: string): string | null {
  let u: URL;
  try { u = new URL(texto.trim()); } catch { return null; }
  if (u.protocol !== "https:" || !HOSTS_TIMBRE.includes(u.hostname.toLowerCase())) return null;
  if (!/\/consultatimbre(fc)?$/i.test(u.pathname)) return null;
  const q = new URLSearchParams();
  for (const [k, v] of u.searchParams) {
    const nombre = PARAMETROS.find((p) => p.toLowerCase() === k.toLowerCase());
    if (nombre && v.trim()) q.set(nombre, v.trim().slice(0, 100));
  }
  if (!q.get("ENCF")) return null;
  return `https://${u.hostname.toLowerCase()}${u.pathname}?${q}`;
}

export type EstadoTimbre = "aceptada" | "rechazada" | "no_encontrada" | "indeterminada";
export type Timbre = { estado: EstadoTimbre; texto: string };

const limpio = (html: string) => html
  .replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ").replace(/<[^>]+>/g, "\n")
  .replace(/&#xF3;|&oacute;/gi, "ó").replace(/&#xE9;|&eacute;/gi, "é").replace(/&#xED;|&iacute;/gi, "í").replace(/&#xE1;|&aacute;/gi, "á").replace(/&#xFA;|&uacute;/gi, "ú")
  .replace(/&#xF1;|&ntilde;/gi, "ñ").replace(/&amp;/g, "&").replace(/&nbsp;/g, " ").replace(/&#x[0-9a-f]+;|&#\d+;/gi, " ")
  .split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter(Boolean).join("\n");

// Lo que dice la página: el cuerpo después del título «Verificación e-NCF».
export function leerTimbre(html: string): Timbre {
  const todo = limpio(html);
  const i = todo.search(/verificaci[oó]n e-?ncf/i);
  const texto = (i >= 0 ? todo.slice(i) : todo).slice(0, 700);
  const cuerpo = texto.replace(/^verificaci[oó]n e-?ncf\s*/i, "");
  if (/no fue encontrada|no encontrad/i.test(cuerpo)) return { estado: "no_encontrada", texto: cuerpo };
  if (/rechazad/i.test(cuerpo)) return { estado: "rechazada", texto: cuerpo };
  if (/aceptad|aprobad/i.test(cuerpo)) return { estado: "aceptada", texto: cuerpo };
  return { estado: "indeterminada", texto: cuerpo };
}

export type Pedir = (url: string, init: RequestInit) => Promise<Response>;
export type Consulta = ({ ok: true } & Timbre) | { ok: false; motivo: string };

export async function consultarTimbre(url: string, o: { pedir?: Pedir; tiempo?: number } = {}): Promise<Consulta> {
  const dir = urlDelQr(url);
  if (!dir) return { ok: false, motivo: "Esa dirección no es de la consulta de la DGII." };
  try {
    const r = await (o.pedir ?? fetch)(dir, { method: "GET", headers: { accept: "text/html" }, signal: AbortSignal.timeout(o.tiempo ?? 15_000), redirect: "follow" });
    if (!r.ok) return { ok: false, motivo: `La DGII respondió ${r.status}.` };
    return { ok: true, ...leerTimbre(await r.text()) };
  } catch (e) {
    const causa = String((e as { cause?: { code?: string } })?.cause?.code ?? (e as Error)?.name ?? e);
    return { ok: false, motivo: `No se pudo conectar con la DGII desde el servidor del sistema (${causa}). Es posible que sus servicios no acepten conexiones de fuera del país.` };
  }
}
