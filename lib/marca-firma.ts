import { db } from "./db.ts";
import { imagenLegible } from "./imagenes-pdf.ts";

// Fase 2, entrega 13a: cada firma con su logo y sus colores. Sin nada guardado se ve la marca de Empire.
export const LOGO_MAXIMO = 300 * 1024;

export class ErrorMarca extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

const luz = (hex: string) => {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
};
// Contraste entre dos colores (WCAG): 1 es el mismo color, 21 es blanco sobre negro.
export const contraste = (a: string, b: string) => {
  const [x, y] = [luz(a), luz(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};

// Que se pueda leer: el principal lleva letras blancas encima y el de acento se ve sobre el principal y en el tema oscuro.
export function revisarColores(color: string, acento: string) {
  if (!/^#[0-9a-f]{6}$/.test(color) || !/^#[0-9a-f]{6}$/.test(acento)) throw new ErrorMarca("Los colores no son válidos.");
  if (contraste(color, "#ffffff") < 4.5) throw new ErrorMarca("El color principal es muy claro: las letras blancas no se leerían. Elige uno más oscuro.");
  if (contraste(acento, "#0c1510") < 4.5) throw new ErrorMarca("El color de acento es muy oscuro: no se vería en el tema oscuro. Elige uno más claro.");
  if (contraste(acento, color) < 2.5) throw new ErrorMarca("El color de acento se parece mucho al principal. Elige uno que resalte sobre él.");
}

export type Marca = { logo: string | null; color: string | null; acento: string | null };

export async function marcaDe(firmaId: string): Promise<Marca> {
  const [f] = await db()<{ logo: Buffer | null; tipo: string | null; color: string | null; acento: string | null }[]>`
    SELECT marca_logo AS logo, marca_logo_tipo AS tipo, marca_color AS color, marca_acento AS acento FROM firmas WHERE id = ${firmaId}`;
  return { logo: f?.logo ? `data:${f.tipo};base64,${f.logo.toString("base64")}` : null, color: f?.color ?? null, acento: f?.acento ?? null };
}

// Los colores de la firma encima de los del sistema, en claro y en oscuro. Solo entran valores #rrggbb (la base lo exige).
export const estiloDeMarca = ({ color, acento }: Marca) =>
  color && acento && /^#[0-9a-f]{6}$/.test(color) && /^#[0-9a-f]{6}$/.test(acento)
    ? `html:root:root{--verde:${color};--dorado:${acento};--menu-fondo:${color}}` : null;

export async function guardarMarca(firmaId: string, fd: FormData): Promise<void> {
  const propios = fd.get("colores_propios") === "on";
  const color = propios ? String(fd.get("color") ?? "").toLowerCase() : null, acento = propios ? String(fd.get("acento") ?? "").toLowerCase() : null;
  if (propios) revisarColores(color!, acento!);
  const a = fd.get("logo");
  let logo: { bytes: Buffer; tipo: string } | null = null;
  if (a instanceof File && a.size > 0) {
    if (a.size > LOGO_MAXIMO) throw new ErrorMarca("El logo pesa demasiado. Usa una imagen más pequeña (hasta 300 KB).");
    const bytes = Buffer.from(await a.arrayBuffer());
    const tipo = bytes[0] === 0x89 ? "image/png" : bytes[0] === 0xff ? "image/jpeg" : null;
    if (!tipo || !imagenLegible(tipo, bytes)) throw new ErrorMarca("El logo tiene que ser una imagen PNG o JPG.");
    logo = { bytes, tipo };
  }
  await db()`UPDATE firmas SET marca_color = ${color}, marca_acento = ${acento} WHERE id = ${firmaId}`;
  if (logo) await db()`UPDATE firmas SET marca_logo = ${logo.bytes}, marca_logo_tipo = ${logo.tipo} WHERE id = ${firmaId}`;
  else if (fd.get("quitar_logo") === "on") await db()`UPDATE firmas SET marca_logo = NULL, marca_logo_tipo = NULL WHERE id = ${firmaId}`;
}
