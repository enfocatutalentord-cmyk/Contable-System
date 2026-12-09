import { ErrorContable, insertarAsiento } from "./asientos.ts";
import type { Tx } from "./db.ts";
import { cuentaBajo } from "./empresa-propia.ts";
import { aCentavos } from "./montos.ts";
import { agregarCategoria } from "./presupuesto.ts";
import { cuentasParaSalida } from "./salidas.ts";

// La pestaña «Configuración» del presupuesto (9-dic-2026): la firma crea con sus palabras todo lo que lleva el presupuesto, y cada cosa
// queda unida sola a la contabilidad. Al elegirla para anotar un gasto o un ingreso, su asiento sale sin tener que saber de cuentas.

export type TipoPartida = "oficina" | "ingreso";

// Dónde nace la cuenta de cada partida nueva: los gastos en «Gastos generales y administrativos», los ingresos en «Ventas y servicios».
const GRUPO: Record<TipoPartida, string> = { oficina: "6102", ingreso: "4101" };

// La cuenta propia de una partida: una nueva con su nombre, o la que ya se llame así si no es de otra partida (dos partidas en una
// misma cuenta se sumarían en una sola línea del presupuesto).
export async function cuentaPropia(tx: Tx, empresaId: string, tipo: TipoPartida, nombre: string): Promise<string> {
  for (const intento of [nombre, `${nombre} (presupuesto)`]) {
    const id = await cuentaBajo(tx, empresaId, GRUPO[tipo], intento, []);
    if (!id) break;
    const [deOtra] = await tx`
      SELECT 1 FROM presupuesto_categorias WHERE cuenta_id = ${id} AND lower(btrim(nombre)) <> lower(btrim(${nombre})) LIMIT 1`;
    if (!deOtra) return id;
  }
  throw new ErrorContable(`No se pudo crear la cuenta de «${nombre}» en el catálogo. Elige una cuenta que ya exista.`);
}

// Crea la partida (o devuelve la que se había quitado). Sin cuenta elegida, se le crea la suya.
export async function crearPartida(tx: Tx, empresaId: string, tipo: TipoPartida, nombre: string, cuentaId: string | null = null) {
  const n = nombre.trim();
  if (n.length < 1 || n.length > 80) throw new ErrorContable("Escribe el nombre (hasta 80 letras).");
  const [ya] = await tx<{ activa: boolean; cuenta_id: string | null }[]>`
    SELECT activa, cuenta_id FROM presupuesto_categorias WHERE lista = ${tipo} AND lower(btrim(nombre)) = lower(${n})`;
  if (ya?.activa) throw new ErrorContable(`Ya existe «${n}».`);
  await agregarCategoria(tx, empresaId, tipo, n, cuentaId ?? ya?.cuenta_id ?? (await cuentaPropia(tx, empresaId, tipo, n)));
}

// Las partidas de gasto que quedaron sin cuenta reciben cada una la suya. Devuelve cuáles.
export async function crearCuentasQueFaltan(tx: Tx, empresaId: string): Promise<string[]> {
  const sin = await tx<{ id: string; nombre: string }[]>`
    SELECT id, nombre FROM presupuesto_categorias WHERE lista = 'oficina' AND activa AND cuenta_id IS NULL ORDER BY orden, nombre`;
  for (const p of sin) {
    await tx`UPDATE presupuesto_categorias SET cuenta_id = ${await cuentaPropia(tx, empresaId, "oficina", p.nombre)} WHERE id = ${p.id}`;
  }
  return sin.map((p) => p.nombre);
}

export const cuentasDeIngreso = (tx: Tx) => tx<{ id: string; codigo: string; nombre: string }[]>`
  SELECT id, codigo, nombre FROM cuentas WHERE de_detalle AND activa AND tipo = 'ingreso' ORDER BY codigo`;

// Dinero que entra sin factura del sistema: se elige su nombre y el banco, y queda el asiento (banco contra la cuenta del ingreso).
// Lo cobrado de las facturas no se anota aquí: ya entra solo.
export async function anotarIngreso(tx: Tx, empresaId: string, usuarioId: string, d: {
  partidaId: string; monto: bigint; fecha: string; bancoId: string; descripcion?: string | null; referencia?: string | null;
}) {
  if (d.monto <= 0n) throw new ErrorContable("Escribe cuánto entró.");
  const [p] = await tx<{ nombre: string; cuenta_id: string | null }[]>`
    SELECT nombre, cuenta_id FROM presupuesto_categorias WHERE id = ${d.partidaId} AND lista = 'ingreso' AND activa`;
  if (!p?.cuenta_id) throw new ErrorContable("Elige de qué es el ingreso.");
  if (!(await cuentasParaSalida(tx)).efectivo.some((c) => c.id === d.bancoId)) throw new ErrorContable("Elige el banco o la caja en pesos donde entró.");
  const concepto = d.descripcion?.trim() ? `${p.nombre}: ${d.descripcion.trim()}` : p.nombre;
  return insertarAsiento(tx, {
    empresaId, usuarioId, fecha: d.fecha, concepto: concepto.slice(0, 300), referencia: d.referencia?.trim() || null, origen: "manual",
    lineas: [{ cuentaId: d.bancoId, debe: d.monto, haber: 0n }, { cuentaId: p.cuenta_id, debe: 0n, haber: d.monto }],
  });
}

// Cuánto entró en el período con cada nombre de ingreso, anotado a mano o desde el banco (una reversión lo resta).
export async function ingresosPorPartida(tx: Tx, desde: string, hasta: string): Promise<{ nombre: string; monto: bigint }[]> {
  const filas = await tx<{ nombre: string; monto: string }[]>`
    SELECT p.nombre, sum(l.haber - l.debe)::text AS monto
      FROM asientos a
      LEFT JOIN asientos o ON o.id = a.revierte_a
      JOIN lineas_asiento l ON l.asiento_id = a.id
      JOIN LATERAL (SELECT nombre FROM presupuesto_categorias WHERE cuenta_id = l.cuenta_id AND lista = 'ingreso'
                     ORDER BY activa DESC, orden, nombre LIMIT 1) p ON true
     WHERE a.estado = 'contabilizado' AND a.fecha BETWEEN ${desde} AND ${hasta} AND COALESCE(o.origen, a.origen) IN ('manual', 'banco')
       AND EXISTS (SELECT 1 FROM lineas_asiento le JOIN cuentas ce ON ce.id = le.cuenta_id
                    WHERE le.asiento_id = a.id AND (ce.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = ce.id)))
     GROUP BY p.nombre ORDER BY p.nombre`;
  return filas.map((f) => ({ nombre: f.nombre, monto: aCentavos(f.monto) })).filter((f) => f.monto !== 0n);
}
