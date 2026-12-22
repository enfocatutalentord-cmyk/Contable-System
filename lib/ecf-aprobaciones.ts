// Paso 3 de la certificación (portal CerteCF): «Aprobaciones comerciales». El portal da un Excel con los comprobantes que nosotros,
// como comprador, aprobamos o rechazamos. Se arma el ACECF de cada fila (formato del XSD oficial ACECF v1.0), se firma con el
// certificado de quien lo pide y se manda al servicio de aprobación comercial de certificación.
import ExcelJS from "exceljs";
import type { Tx } from "./db";
import { bitacora, ErrorContable } from "./asientos.ts";
import { enviarAprobacion, obtenerToken, ErrorDgii, type Opciones } from "./ecf-dgii.ts";
import { abrirCertificado } from "./ecf-emision.ts";
import { firmarXml } from "./ecf-firma.ts";
import { escapar } from "./ecf-xml.ts";

export type FilaAprobacion = { encf: string; emisor: string; fecha: string; monto: string; comprador: string; estado: 1 | 2; motivo: string | null; hora: string | null };

const fechaHoraRD = (d: Date) => {
  const r = new Date(d.getTime() - 4 * 3600_000), p = (n: number) => String(n).padStart(2, "0");
  return `${p(r.getUTCDate())}-${p(r.getUTCMonth() + 1)}-${r.getUTCFullYear()} ${p(r.getUTCHours())}:${p(r.getUTCMinutes())}:${p(r.getUTCSeconds())}`;
};

const texto = (v: unknown): string => {
  if (v == null) return "";
  if (v instanceof Date) { const p = (n: number) => String(n).padStart(2, "0"); return `${p(v.getUTCDate())}-${p(v.getUTCMonth() + 1)}-${v.getUTCFullYear()}`; }
  if (typeof v === "object" && v && "result" in v) return texto((v as { result: unknown }).result);
  return String(v).trim();
};

// La DGII compara la hora de la aprobación con la que entrega en el Excel: se manda esa misma, no la de ahora.
function horaDelExcel(v: unknown): string | null {
  if (v instanceof Date) return fechaHoraRD(new Date(v.getTime() + 4 * 3600_000));
  const t = texto(v);
  const m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4})\s+(\d{1,2}):(\d{2}):(\d{2})$/.exec(t);
  if (!m) return t || null;
  const p = (x: string) => x.padStart(2, "0");
  return `${p(m[1])}-${p(m[2])}-${m[3]} ${p(m[4])}:${m[5]}:${m[6]}`;
}

export async function leerAprobaciones(datos: ArrayBuffer | Uint8Array): Promise<FilaAprobacion[]> {
  const libro = new ExcelJS.Workbook();
  try { await libro.xlsx.load(datos as ArrayBuffer); } catch { throw new ErrorContable("No se pudo abrir el Excel de aprobaciones comerciales"); }
  const hoja = libro.worksheets[0];
  if (!hoja) throw new ErrorContable("El Excel no tiene hojas");
  const cab = new Map<string, number>();
  hoja.getRow(1).eachCell((c, i) => cab.set(texto(c.value).toLowerCase(), i));
  const col = (n: string) => { const i = cab.get(n.toLowerCase()); if (!i) throw new ErrorContable(`Al Excel le falta la columna «${n}»: ¿es el de Aprobaciones Comerciales?`); return i; };
  const [ce, cr, cf, cm, cc, cs, cd] = ["eNCF", "RNCEmisor", "FechaEmision", "MontoTotal", "RNCComprador", "Estado", "DetalleMotivoRechazo"].map(col);
  const ch = cab.get("fechahoraaprobacioncomercial");
  const filas: FilaAprobacion[] = [];
  hoja.eachRow((r, n) => {
    if (n === 1) return;
    const encf = texto(r.getCell(ce).value);
    if (!encf) return;
    const estado = Number(texto(r.getCell(cs).value));
    if (estado !== 1 && estado !== 2) throw new ErrorContable(`Fila ${n}: el estado debe ser 1 (aceptado) o 2 (rechazado)`);
    const monto = Number(texto(r.getCell(cm).value));
    if (!Number.isFinite(monto)) throw new ErrorContable(`Fila ${n}: el monto no es un número`);
    filas.push({ encf, emisor: texto(r.getCell(cr).value).replace(/\D/g, ""), fecha: texto(r.getCell(cf).value), monto: monto.toFixed(2),
      comprador: texto(r.getCell(cc).value).replace(/\D/g, ""), estado: estado as 1 | 2, motivo: texto(r.getCell(cd).value) || null,
      hora: ch ? horaDelExcel(r.getCell(ch).value) : null });
  });
  if (!filas.length) throw new ErrorContable("El Excel no trae aprobaciones");
  return filas;
}

export const armarAcecf = (f: FilaAprobacion, ahora: Date) =>
  `<?xml version="1.0" encoding="utf-8"?><ACECF><DetalleAprobacionComercial><Version>1.0</Version><RNCEmisor>${f.emisor}</RNCEmisor><eNCF>${escapar(f.encf)}</eNCF><FechaEmision>${f.fecha}</FechaEmision><MontoTotal>${f.monto}</MontoTotal><RNCComprador>${f.comprador}</RNCComprador><Estado>${f.estado}</Estado>${f.motivo ? `<DetalleMotivoRechazo>${escapar(f.motivo.slice(0, 250))}</DetalleMotivoRechazo>` : ""}<FechaHoraAprobacionComercial>${f.hora ?? fechaHoraRD(ahora)}</FechaHoraAprobacionComercial></DetalleAprobacionComercial></ACECF>`;

export type ResultadoAprobacion = { encf: string; ok: boolean; respuesta: string };

export async function enviarAprobaciones(tx: Tx, d: { empresaId: string; usuarioId: string; datos: Uint8Array; ahora?: Date }, o: Opciones = {}): Promise<ResultadoAprobacion[]> {
  const [e] = await tx<{ rnc: string | null }[]>`SELECT rnc FROM empresas WHERE id = ${d.empresaId}`;
  const rnc = (e?.rnc ?? "").replace(/\D/g, "");
  const filas = await leerAprobaciones(d.datos);
  const ajenas = filas.filter((f) => f.comprador !== rnc);
  if (ajenas.length) throw new ErrorContable(`El Excel es del comprador ${ajenas[0].comprador} y esta empresa es ${rnc}: sube el que descargaste con el RNC de esta empresa`);
  const { cert } = await abrirCertificado(tx, d.usuarioId);
  const token = (await obtenerToken("certecf", cert, o)).token;
  const ahora = d.ahora ?? new Date();
  const salida: ResultadoAprobacion[] = [];
  for (const f of filas) {
    try {
      const xml = firmarXml(armarAcecf(f, ahora), cert);
      const r = await enviarAprobacion("certecf", token, `${f.comprador}${f.encf}.xml`, xml, o);
      salida.push({ encf: f.encf, ok: true, respuesta: r });
    } catch (err) {
      salida.push({ encf: f.encf, ok: false, respuesta: err instanceof ErrorDgii ? err.message : "No se pudo enviar" });
    }
  }
  await bitacora(tx, d.empresaId, d.usuarioId, "ecf_aprobaciones_enviadas", { total: salida.length, ok: salida.filter((s) => s.ok).length });
  return salida;
}
