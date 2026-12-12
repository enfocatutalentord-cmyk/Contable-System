import { ErrorContable } from "./asientos.ts";
import type { Tx } from "./db";
import { CATEGORIAS } from "./ficha.ts";
import { montoEn, periodoDe, sumarDias, sumarMeses, type CambioMonto } from "./igualas.ts";
import { aCentavos } from "./montos.ts";
import { precioPara, preciosVigentes } from "./precios.ts";

// Ajustes del 11-dic-2026, entrega 4: la iguala sale de la lista de precios según la categoría; el emprendedor lo es seis meses y después
// pasa solo a la categoría elegida; lo pactado por debajo de la lista se avisa; un cambio de la lista se puede llevar a los clientes.
// Todo corre en la empresa que factura.

export const MESES_EMPRENDEDOR = 6;
export const esCategoria = (c: string) => Object.hasOwn(CATEGORIAS, c);

// El precio de lista de un servicio para una categoría (o el general). Null si el servicio no tiene precio.
export async function precioDeLista(tx: Tx, servicioId: string, categoria: string | null, hoy: string): Promise<string | null> {
  const [s] = await tx<{ precio: string }[]>`SELECT precio::text FROM servicios WHERE id = ${servicioId}`;
  if (!s) return null;
  const { precio } = precioPara(s.precio, (await preciosVigentes(tx, hoy)).get(servicioId), categoria);
  return aCentavos(precio) > 0n ? precio : null;
}

export async function precioObligatorio(tx: Tx, servicioId: string, categoria: string | null, hoy: string): Promise<string> {
  const p = await precioDeLista(tx, servicioId, categoria, hoy);
  if (p === null) throw new ErrorContable("La lista de precios no tiene precio de ese servicio para esa categoría: ponlo en la lista o escribe el monto pactado.");
  return p;
}

// Las fechas del emprendedor: el plazo termina el día antes del séptimo mes, y ese mes la iguala ya es la de la categoría siguiente.
export function plazoEmprendedor(inicio: string): { hasta: string; periodo: string } {
  const periodo = sumarMeses(periodoDe(inicio), MESES_EMPRENDEDOR);
  return { periodo, hasta: sumarDias(`${periodo.slice(0, 4)}-${periodo.slice(4)}-01`, -1) };
}

export async function ponerCategoria(tx: Tx, d: { clienteId: string; categoria: string; despues: string | null; inicio: string }) {
  if (d.categoria !== "emprendedor") {
    await tx`UPDATE clientes SET categoria_despues = NULL, emprendedor_hasta = NULL WHERE id = ${d.clienteId}`;
    return null;
  }
  if (!d.despues || !esCategoria(d.despues) || d.despues === "emprendedor") throw new ErrorContable("Elige a qué categoría pasa el emprendedor después de los 6 meses.");
  const plazo = plazoEmprendedor(d.inicio);
  await tx`UPDATE clientes SET categoria_despues = ${d.despues}, emprendedor_hasta = ${plazo.hasta} WHERE id = ${d.clienteId}`;
  return plazo;
}

export type BajoLista = { clienteId: string; empresaId: string | null; cliente: string; monto: string; lista: string };

export async function igualasBajoLista(tx: Tx, hoy: string): Promise<BajoLista[]> {
  const filas = await tx<{ cliente_id: string; empresa_id: string | null; cliente: string; servicio_id: string; categoria: string | null; monto: string; cambios: CambioMonto[] }[]>`
    SELECT c.id AS cliente_id, c.empresa_vinculada_id AS empresa_id, c.nombre AS cliente, a.servicio_id, categoria_vigente(c) AS categoria, a.monto::text, a.cambios
      FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
     WHERE a.activo AND a.tipo <> 'cero' AND NOT cliente_inactivo_en_firma(c.id) ORDER BY c.nombre`;
  const bajo: BajoLista[] = [];
  for (const f of filas) {
    const lista = f.categoria ? await precioDeLista(tx, f.servicio_id, f.categoria, hoy) : null;
    const monto = montoEn(f, periodoDe(hoy));
    if (lista !== null && aCentavos(monto) < aCentavos(lista)) bajo.push({ clienteId: f.cliente_id, empresaId: f.empresa_id, cliente: f.cliente, monto, lista });
  }
  return bajo;
}

// Emprendedores cuyo plazo termina en los próximos dos meses (o terminó hace menos de uno).
export const emprendedoresPorTerminar = (tx: Tx, hoy: string) => tx<{ empresa_id: string | null; cliente: string; hasta: string; despues: string }[]>`
  SELECT empresa_vinculada_id AS empresa_id, nombre AS cliente, to_char(emprendedor_hasta, 'YYYY-MM-DD') AS hasta, categoria_despues AS despues
    FROM clientes c WHERE activo AND categoria = 'emprendedor' AND emprendedor_hasta BETWEEN ${hoy}::date - 30 AND ${hoy}::date + 62
     AND NOT cliente_inactivo_en_firma(c.id) ORDER BY emprendedor_hasta, nombre`;

// ───── Cambio de precios en la lista ─────

export type Afectado = { acuerdoId: string; empresaId: string | null; cliente: string; categoria: string | null; actual: string; nuevo: string };

// Un precio puesto para más adelante también se puede llevar: se compara con el último de la lista.
export async function fechaDeLista(tx: Tx, servicioId: string, hoy: string): Promise<string> {
  const [{ f }] = await tx<{ f: string }[]>`
    SELECT to_char(GREATEST(max(vigente_desde), ${hoy}::date), 'YYYY-MM-DD') AS f FROM precios_servicio WHERE servicio_id = ${servicioId}`;
  return f;
}

export async function afectadosPorPrecio(tx: Tx, servicioId: string, hoy: string): Promise<Afectado[]> {
  const fecha = await fechaDeLista(tx, servicioId, hoy);
  const filas = await tx<{ id: string; empresa_id: string | null; cliente: string; categoria: string | null; monto: string; cambios: CambioMonto[] }[]>`
    SELECT a.id, c.empresa_vinculada_id AS empresa_id, c.nombre AS cliente, categoria_vigente(c) AS categoria, a.monto::text, a.cambios
      FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
     WHERE a.activo AND a.tipo <> 'cero' AND a.servicio_id = ${servicioId} AND NOT cliente_inactivo_en_firma(c.id) ORDER BY c.nombre`;
  const r: Afectado[] = [];
  for (const f of filas) {
    const nuevo = await precioDeLista(tx, servicioId, f.categoria, fecha);
    if (nuevo !== null) r.push({ acuerdoId: f.id, empresaId: f.empresa_id, cliente: f.cliente, categoria: f.categoria, actual: montoEn(f, periodoDe(hoy)), nuevo });
  }
  return r;
}

// Desde el mes elegido el monto es el de la lista. Un emprendedor conserva su paso a la categoría siguiente, con el precio de hoy de esa.
export async function aplicarPrecio(tx: Tx, d: { servicioId: string; acuerdos: string[]; desde: string; hoy: string }): Promise<number> {
  if (!/^\d{4}(0[1-9]|1[0-2])$/.test(d.desde) || d.desde < periodoDe(d.hoy)) throw new ErrorContable("Elige desde qué mes: este o uno que venga.");
  if (!d.acuerdos.length) throw new ErrorContable("Marca al menos un cliente.");
  let n = 0;
  for (const a of await afectadosPorPrecio(tx, d.servicioId, d.hoy)) {
    if (!d.acuerdos.includes(a.acuerdoId)) continue;
    const [f] = await tx<{ cambios: CambioMonto[]; hasta: string | null; despues: string | null }[]>`
      SELECT x.cambios, to_char(c.emprendedor_hasta, 'YYYY-MM-DD') AS hasta, c.categoria_despues AS despues
        FROM acuerdos_cliente x JOIN clientes c ON c.id = x.cliente_id WHERE x.id = ${a.acuerdoId}`;
    const cambios = [...f.cambios.filter((c) => c.periodo < d.desde), { periodo: d.desde, monto: a.nuevo }];
    const pasa = f.hasta ? periodoDe(sumarDias(f.hasta, 1)) : null;
    if (pasa && pasa > d.desde) cambios.push({ periodo: pasa, monto: await precioObligatorio(tx, d.servicioId, f.despues, d.hoy) });
    await tx`UPDATE acuerdos_cliente SET cambios = ${tx.json(cambios)} WHERE id = ${a.acuerdoId}`;
    n++;
  }
  return n;
}

// Cotejo al facturar (ajustes del 11-dic): las condiciones del cliente junto a la factura, antes de emitirla.
export type Cotejo = { categoria: string | null; pactado: string | null; lista: string | null; diaPago: number | null; descuento: string | null; bajo: boolean };

export async function cotejoDeCliente(tx: Tx, clienteId: string, hoy: string): Promise<Cotejo | null> {
  const [c] = await tx<{ categoria: string | null }[]>`
    SELECT categoria_vigente(clientes) AS categoria FROM clientes WHERE id = ${clienteId} AND empresa_vinculada_id IS NOT NULL`;
  if (!c) return null;
  const [a] = await tx<{ servicio_id: string; monto: string; cambios: CambioMonto[]; dia_pago: number; tipo: string; tarifa: string | null }[]>`
    SELECT servicio_id, monto::text, cambios, dia_pago, tipo,
           CASE WHEN tarifa_hasta >= ${hoy}::date THEN tarifa_especial::text END AS tarifa
      FROM acuerdos_cliente WHERE cliente_id = ${clienteId} AND activo`;
  const pactado = a ? montoEn(a, periodoDe(hoy)) : null;
  const lista = a && a.tipo !== "cero" && c.categoria ? await precioDeLista(tx, a.servicio_id, c.categoria, hoy) : null;
  return {
    categoria: c.categoria, pactado, lista, diaPago: a?.dia_pago ?? null, descuento: a?.tarifa ?? null,
    bajo: pactado !== null && lista !== null && aCentavos(pactado) < aCentavos(lista),
  };
}
