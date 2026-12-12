import type { Tx } from "./db";
import { verFecha } from "./montos.ts";
import { CATEGORIAS } from "./ficha.ts";

// Precios por cliente con plazo (voz de Patricia, 10-dic-2026): a clientes que ya existen se les pone, hasta una fecha, la lista de precios de
// otra categoría y/o un monto temporal de iguala. Al pasar la fecha vuelven solos a lo normal y se avisa.

export class ErrorPrecio extends Error {}

export type ClientePrecio = {
  id: string; nombre: string; categoria: string | null; especial: string | null; hasta: string | null;
  iguala: string | null; tarifa: string | null; tarifa_hasta: string | null;
};

export const preciosDeClientes = (tx: Tx) => tx<ClientePrecio[]>`
  SELECT c.id, c.nombre, c.categoria, c.categoria_especial AS especial, to_char(c.categoria_especial_hasta, 'YYYY-MM-DD') AS hasta,
         a.monto::text AS iguala, a.tarifa_especial::text AS tarifa, to_char(a.tarifa_hasta, 'YYYY-MM-DD') AS tarifa_hasta
    FROM clientes c LEFT JOIN acuerdos_cliente a ON a.cliente_id = c.id AND a.activo
   WHERE c.activo AND NOT cliente_inactivo_en_firma(c.id)
   ORDER BY c.nombre`;

export async function ponerPrecio(tx: Tx, d: { clientes: string[]; categoria: string | null; monto: string | null; hasta: string; hoy: string }) {
  if (!d.clientes.length) throw new ErrorPrecio("Marca al menos un cliente.");
  if (!d.categoria && d.monto === null) throw new ErrorPrecio("Elige los precios de qué categoría o escribe el monto temporal de la iguala.");
  if (d.categoria && !(d.categoria in CATEGORIAS)) throw new ErrorPrecio("Elige la categoría de la lista.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.hasta) || d.hasta < d.hoy) throw new ErrorPrecio("Escribe hasta cuándo rige: hoy o una fecha posterior.");
  let conIguala = 0;
  if (d.categoria) {
    await tx`UPDATE clientes SET categoria_especial = ${d.categoria}, categoria_especial_hasta = ${d.hasta} WHERE id = ANY(${d.clientes}::uuid[])`;
  }
  if (d.monto !== null) {
    conIguala = (await tx`UPDATE acuerdos_cliente SET tarifa_especial = ${d.monto}, tarifa_hasta = ${d.hasta} WHERE activo AND cliente_id = ANY(${d.clientes}::uuid[])`).count;
    if (!conIguala && !d.categoria) throw new ErrorPrecio("Ninguno de los marcados tiene iguala activa: el monto temporal no se puso.");
  }
  return { sinIguala: d.monto === null ? 0 : d.clientes.length - conIguala };
}

// Volver hoy a lo normal.
export async function quitarPrecio(tx: Tx, clienteId: string) {
  await tx`UPDATE clientes SET categoria_especial = NULL, categoria_especial_hasta = NULL WHERE id = ${clienteId}`;
  await tx`UPDATE acuerdos_cliente SET tarifa_especial = NULL, tarifa_hasta = NULL WHERE activo AND cliente_id = ${clienteId}`;
}

// Aviso un mes antes de que termine y durante un mes después de haber vuelto a lo normal.
export async function avisosDePrecios(tx: Tx, hoy: string): Promise<{ texto: string; hasta: string }[]> {
  const filas = await tx<{ nombre: string; categoria: string | null; especial: string; hasta: string }[]>`
    SELECT nombre, categoria, categoria_especial AS especial, to_char(categoria_especial_hasta, 'YYYY-MM-DD') AS hasta FROM clientes c
     WHERE activo AND categoria_especial_hasta BETWEEN ${hoy}::date - 30 AND ${hoy}::date + 30 AND NOT cliente_inactivo_en_firma(c.id)
     ORDER BY categoria_especial_hasta, nombre`;
  return filas.map((f) => {
    const temporal = CATEGORIAS[f.especial as keyof typeof CATEGORIAS];
    const normal = f.categoria ? CATEGORIAS[f.categoria as keyof typeof CATEGORIAS] : "el precio general";
    return { hasta: f.hasta, texto: f.hasta >= hoy
      ? `${f.nombre}: los precios de ${temporal} terminan el ${verFecha(f.hasta)}; después vuelve a ${normal}.`
      : `${f.nombre}: los precios de ${temporal} terminaron el ${verFecha(f.hasta)}; ya se le cobra con ${normal}.` };
  });
}
