import type { Tx } from "./db.ts";
import { imagenLegible, medidasImagen } from "./imagenes-pdf.ts";

// El membrete de un cliente para lo que sale a su nombre (nómina y cartas de trabajo): el logo de su ficha y sus datos de contacto.
export type Logo = { tipo: "image/png" | "image/jpeg"; bytes: Uint8Array; ancho: number; alto: number };
export type Membrete = { logo: Logo | null; datos: string[] };

// El tamaño con que se dibuja: cabe en la caja sin deformarse.
export function ajustar(l: { ancho: number; alto: number }, maxAncho: number, maxAlto: number) {
  const k = Math.min(maxAncho / l.ancho, maxAlto / l.alto);
  return { ancho: Math.max(1, Math.round(l.ancho * k)), alto: Math.max(1, Math.round(l.alto * k)) };
}

export const dataUrl = (l: Logo) => `data:${l.tipo};base64,${Buffer.from(l.bytes).toString("base64")}`;

export async function membreteDe(tx: Tx, empresaId: string): Promise<Membrete> {
  const [e] = await tx<{ direccion: string | null; telefono: string | null; correo: string | null }[]>`
    SELECT direccion, telefono, correo FROM empresas WHERE id = ${empresaId}`;
  const [l] = await tx<{ tipo: string; contenido: Buffer }[]>`
    SELECT tipo, contenido FROM documentos WHERE entidad = 'empresa' AND entidad_id = ${empresaId} AND descripcion = 'logo' AND NOT eliminado
     ORDER BY subido_en DESC LIMIT 1`;
  let logo: Logo | null = null;
  // Un logo dañado se ignora: el documento sale sin él.
  if (l && (l.tipo === "image/png" || l.tipo === "image/jpeg") && imagenLegible(l.tipo, l.contenido)) {
    const m = medidasImagen(l.tipo, l.contenido);
    if (m) logo = { tipo: l.tipo, bytes: new Uint8Array(l.contenido), ...m };
  }
  const contacto = [e?.telefono ? `Tel. ${e.telefono}` : "", e?.correo ?? ""].filter(Boolean).join(" · ");
  return { logo, datos: [e?.direccion ?? "", contacto].filter(Boolean) };
}
