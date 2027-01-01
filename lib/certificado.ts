import { randomBytes } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PDFDocument, rgb, StandardFonts, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import type { Tx } from "./db.ts";
import { huella } from "./documentos.ts";
import { imagenLegible } from "./imagenes-pdf.ts";
import { hoyISO } from "./montos.ts";
import { reglasDe } from "./talleres.ts";
import { cumplimientoDe, ErrorAula, participantesDe } from "./talleres-aula.ts";

// El certificado de participación, con el formato oficial que entregó la administradora (fase 3, entrega 16). Lo que dice queda
// guardado al generarlo: nombre como se inscribió, taller, descripción corta, fechas, lugar y fecha de emisión.

const mal = (m: string) => new ErrorAula(m);

export type Certificado = {
  id: string; inscripcion_id: string; nombre: string; taller: string; descripcion: string | null; fechas: string[]; lugar: string | null;
  emitido: string; enviado: string | null;
};

const columnas = (tx: Tx) => tx`id, inscripcion_id, nombre, taller, descripcion, fechas, lugar, to_char(emitido, 'YYYY-MM-DD') AS emitido, to_char(enviado_en, 'YYYY-MM-DD') AS enviado`;

export const certificadosDe = (tx: Tx, edicionId: string) => tx<Certificado[]>`
  SELECT ${columnas(tx)} FROM taller_certificados WHERE empresa_id = empresa_actual()
     AND inscripcion_id IN (SELECT id FROM taller_inscripciones WHERE edicion_id = ${edicionId})`;

export async function certificadoDe(tx: Tx, id: string): Promise<Certificado | null> {
  const [c] = await tx<Certificado[]>`SELECT ${columnas(tx)} FROM taller_certificados WHERE id = ${id} AND empresa_id = empresa_actual()`;
  return c ?? null;
}

export async function generarCertificado(tx: Tx, empresaId: string, edicionId: string, inscripcionId: string): Promise<string> {
  const p = (await participantesDe(tx, edicionId)).find((x) => x.id === inscripcionId);
  if (!p) throw mal("Esa persona no está en este grupo.");
  const c = (await cumplimientoDe(tx, edicionId, (await reglasDe(tx)).asistencia_minima)).get(inscripcionId)!;
  if (!c.cumple) throw mal(`${p.nombre} todavía no cumple: ${c.falta!.toLowerCase()}.`);
  const [e] = await tx<{ taller: string; descripcion: string | null; modalidad: string | null; lugar: string | null; fechas: string[] }[]>`
    SELECT t.nombre AS taller, t.descripcion_certificado AS descripcion, e.modalidad, e.lugar,
           ARRAY(SELECT to_char(s.fecha, 'YYYY-MM-DD') FROM edicion_sesiones s WHERE s.edicion_id = e.id ORDER BY s.fecha) AS fechas
      FROM taller_ediciones e JOIN talleres t ON t.id = e.taller_id WHERE e.id = ${edicionId}`;
  await tx`INSERT INTO taller_certificados ${tx({
    empresa_id: empresaId, inscripcion_id: inscripcionId, nombre: p.nombre, taller: e.taller, descripcion: e.descripcion,
    fechas: tx.json(e.fechas) as never, lugar: e.modalidad === "virtual" ? "modalidad virtual" : e.lugar, emitido: hoyISO(),
  })} ON CONFLICT (inscripcion_id) DO NOTHING`;
  const [{ id }] = await tx<{ id: string }[]>`SELECT id FROM taller_certificados WHERE inscripcion_id = ${inscripcionId}`;
  return id;
}

export async function quitarCertificado(tx: Tx, id: string) {
  await tx`DELETE FROM taller_certificados WHERE id = ${id} AND empresa_id = empresa_actual()`;
}

// Un enlace nuevo para descargarlo sin sesión (el anterior deja de servir).
export async function enlaceDeCertificado(tx: Tx, id: string): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  const r = await tx`UPDATE taller_certificados SET token_hash = ${huella(Buffer.from(token))}, enviado_en = now() WHERE id = ${id} AND empresa_id = empresa_actual()`;
  if (r.count === 0) throw mal("Ese certificado ya no existe.");
  return token;
}

// Sin sesión: `tx` es la conexión dueña y se busca solo por el código.
export async function certificadoPublico(tx: Tx, token: string): Promise<{ id: string; empresa_id: string } | null> {
  const [c] = await tx<{ id: string; empresa_id: string }[]>`SELECT id, empresa_id FROM taller_certificados WHERE token_hash = ${huella(Buffer.from(token))}`;
  return c ?? null;
}

// ───────────── El dibujo ─────────────

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const lista = (v: string[]) => (v.length < 2 ? v.join("") : `${v.slice(0, -1).join(", ")} y ${v[v.length - 1]}`);

export const fechaEnPalabras = (iso: string) => `${Number(iso.slice(8, 10))} de ${MESES[Number(iso.slice(5, 7)) - 1]} de ${iso.slice(0, 4)}`;

// «24 y 31 de octubre de 2026»; si cruzan de mes, «30 de enero y 6 de febrero de 2027».
export function fechasEnPalabras(fechas: string[]): string {
  const porMes = new Map<string, number[]>();
  for (const f of [...fechas].sort()) (porMes.get(f.slice(0, 7)) ?? porMes.set(f.slice(0, 7), []).get(f.slice(0, 7))!).push(Number(f.slice(8, 10)));
  const meses = [...porMes.keys()];
  const unAnio = new Set(meses.map((m) => m.slice(0, 4))).size === 1;
  const partes = meses.map((m) => `${lista(porMes.get(m)!.map(String))} de ${MESES[Number(m.slice(5, 7)) - 1]}${unAnio ? "" : ` de ${m.slice(0, 4)}`}`);
  return unAnio && meses.length ? `${lista(partes)} de ${meses[0].slice(0, 4)}` : lista(partes);
}

// El texto del certificado, en tramos (el nombre del taller va en negrita).
export function textoCertificado(c: Pick<Certificado, "taller" | "descripcion" | "fechas" | "lugar">): { t: string; negrita?: boolean }[] {
  const yaDice = /^(taller|curso|programa|seminario|diplomado|charla|capacitaci)/i.test(c.taller);
  const descripcion = c.descripcion?.trim().replace(/\.+$/, "");
  return [
    { t: `por haber completado satisfactoriamente ${/^(capacitaci|charla)/i.test(c.taller) ? "la" : yaDice ? "el" : "el taller"} ` },
    { t: c.taller, negrita: true },
    { t: `${descripcion ? `: ${descripcion}` : ""}${c.fechas.length ? `, realizado el ${fechasEnPalabras(c.fechas)}` : ""}${c.lugar ? ` en ${c.lugar.replace(/\.+$/, "")}` : ""}.` },
  ];
}

const VERDE = rgb(0.059, 0.176, 0.118), DORADO = rgb(0.788, 0.635, 0.153), ORO = rgb(0.541, 0.427, 0.078), TEXTO = rgb(0.18, 0.227, 0.2);
// Las letras estándar del PDF no dibujan cualquier signo: lo que no puedan, se quita.
const limpio = (f: PDFFont, t: string) => [...t.normalize("NFC")].filter((ch) => { try { f.encodeText(ch); return true; } catch { return false; } }).join("");

export type Firma = { nombre: string; cargo: string; firma: Uint8Array | null; sello: Uint8Array | null };

export async function pdfCertificado(c: Pick<Certificado, "nombre" | "taller" | "descripcion" | "fechas" | "lugar" | "emitido">, firma: Firma): Promise<Uint8Array> {
  const pdf = await PDFDocument.create();
  pdf.setTitle(`Certificado · ${c.nombre}`);
  // Las medidas son las del formato oficial (1430 × 1105), llevadas a una hoja carta apaisada.
  const W = 1430, H = 1105, s = 792 / W;
  const page: PDFPage = pdf.addPage([792, H * s]);
  const Y = (y: number) => (H - y) * s;
  const [titulo, cursiva, normal, negrita] = await Promise.all([StandardFonts.TimesRomanBold, StandardFonts.TimesRomanBoldItalic, StandardFonts.Helvetica, StandardFonts.HelveticaBold].map((f) => pdf.embedFont(f)));

  const marco = (m: number, color: typeof VERDE, grosor: number) =>
    page.drawRectangle({ x: m * s, y: m * s, width: (W - 2 * m) * s, height: (H - 2 * m) * s, borderColor: color, borderWidth: grosor * s });
  marco(26, VERDE, 4);
  marco(38, DORADO, 1);
  const linea = (x1: number, y1: number, x2: number, y2: number, color = DORADO, grosor = 5) =>
    page.drawLine({ start: { x: x1 * s, y: Y(y1) }, end: { x: x2 * s, y: Y(y2) }, color, thickness: grosor * s });
  for (const [x, dx] of [[51, 1], [W - 51, -1]] as const) for (const [y, dy] of [[51, 1], [H - 51, -1]] as const) {
    linea(x - dx * 2.5, y, x + dx * 71, y);
    linea(x, y, x, y + dy * 71);
  }

  // Texto centrado en x, con separación entre letras.
  const ancho = (f: PDFFont, t: string, tam: number, sep = 0) => f.widthOfTextAtSize(t, tam * s) + Math.max(0, t.length - 1) * sep * s;
  const centrar = (texto: string, x: number, y: number, tam: number, f: PDFFont, color = TEXTO, sep = 0, maximo = W - 160) => {
    const t = limpio(f, texto);
    while (ancho(f, t, tam, sep) > maximo * s && tam > 10) tam -= 1;
    let px = x * s - ancho(f, t, tam, sep) / 2;
    if (!sep) { page.drawText(t, { x: px, y: Y(y), size: tam * s, font: f, color }); return; }
    for (const ch of t) { page.drawText(ch, { x: px, y: Y(y), size: tam * s, font: f, color }); px += f.widthOfTextAtSize(ch, tam * s) + sep * s; }
  };

  const logo = await pdf.embedPng(await readFile(path.join(process.cwd(), "public", "marca", "laboratorio.png")));
  const alto = 240;
  const anchoLogo = (logo.width / logo.height) * alto;
  page.drawImage(logo, { x: (W / 2 - anchoLogo / 2) * s, y: Y(84 + alto), width: anchoLogo * s, height: alto * s });

  centrar("CERTIFICADO", W / 2, 412, 78, titulo, VERDE, 12);
  centrar("DE PARTICIPACIÓN", W / 2, 460, 26, negrita, ORO, 8);
  linea(417, 451, 512, 451, DORADO, 2);
  linea(918, 451, 1013, 451, DORADO, 2);
  centrar("Se otorga el presente certificado a", W / 2, 525, 28, normal);
  centrar(c.nombre, W / 2, 625, 96, cursiva, VERDE, 0, 1000);
  linea(309, 656, 1121, 656, DORADO, 3);

  // El párrafo: se parte en líneas respetando qué palabras van en negrita.
  const tam = 27;
  const palabras = textoCertificado(c).flatMap((tr) => tr.t.split(/(\s+)/).filter(Boolean).map((t) => ({ f: tr.negrita ? negrita : normal, t: /^\s+$/.test(t) ? " " : limpio(tr.negrita ? negrita : normal, t), negrita: tr.negrita })));
  const renglones: (typeof palabras)[] = [[]];
  let largo = 0;
  for (const p of palabras) {
    const w = p.f.widthOfTextAtSize(p.t, tam * s);
    if (p.t !== " " && largo + w > 1110 * s && renglones[renglones.length - 1].length) { renglones.push([]); largo = 0; }
    if (p.t === " " && !renglones[renglones.length - 1].length) continue;
    renglones[renglones.length - 1].push(p);
    largo += w;
  }
  renglones.slice(0, 5).forEach((r, n) => {
    while (r.length && r[r.length - 1].t === " ") r.pop();
    let x = (W / 2) * s - r.reduce((a, p) => a + p.f.widthOfTextAtSize(p.t, tam * s), 0) / 2;
    for (const p of r) {
      page.drawText(p.t, { x, y: Y(710 + n * 41), size: tam * s, font: p.f, color: p.negrita ? VERDE : TEXTO });
      x += p.f.widthOfTextAtSize(p.t, tam * s);
    }
  });

  centrar(fechaEnPalabras(c.emitido), 374, 960, 26, normal, VERDE);
  linea(172, 978, 578, 978, VERDE, 1.5);
  centrar("FECHA", 374, 1009, 20, negrita, TEXTO, 5);
  linea(852, 942, 1258, 942, VERDE, 2);
  centrar(firma.nombre, 1055, 980, 27, negrita, VERDE, 0, 420);
  centrar(firma.cargo, 1055, 1010, 21, normal, TEXTO, 0, 420);

  // La firma sobre su línea y el sello al lado. Una imagen que no se pueda leer se deja fuera.
  const imagen = async (b: Uint8Array | null): Promise<PDFImage | null> => (b && imagenLegible("image/png", b) ? pdf.embedPng(b).catch(() => null) : null);
  const poner = (i: PDFImage | null, x: number, base: number, maxAncho: number, maxAlto: number) => {
    if (!i) return;
    const k = Math.min(maxAncho / i.width, maxAlto / i.height);
    page.drawImage(i, { x: (x - (i.width * k) / 2) * s, y: Y(base), width: i.width * k * s, height: i.height * k * s });
  };
  poner(await imagen(firma.firma), 1000, 950, 280, 110);
  poner(await imagen(firma.sello), 1215, 955, 130, 130);

  return pdf.save();
}

// El PDF de un certificado guardado, con la firma y el sello que estén cargados.
export async function archivoDeCertificado(tx: Tx, id: string): Promise<{ bytes: Uint8Array; nombre: string } | null> {
  const c = await certificadoDe(tx, id);
  if (!c) return null;
  const g = await reglasDe(tx);
  const [img] = await tx<{ firma_imagen: Buffer | null; sello_imagen: Buffer | null }[]>`SELECT firma_imagen, sello_imagen FROM talleres_reglas`;
  const bytes = await pdfCertificado(c, { nombre: g.firma_nombre, cargo: g.firma_cargo, firma: img?.firma_imagen ?? null, sello: img?.sello_imagen ?? null });
  return { bytes, nombre: `Certificado ${c.nombre}.pdf` };
}
