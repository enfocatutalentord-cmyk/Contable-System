import type { Tx } from "./db.ts";
import { TIPOS_CLIENTE } from "./ficha.ts";
import { aCentavos } from "./montos.ts";
import { GRUPOS_SERVICIO } from "./precios.ts";
import { ingresosDelAnio, MESES, montosDelAnio, realDelAnio, repartir, sumar, totalIngresos } from "./presupuesto.ts";
import { comprasPorPagar } from "./presupuesto-centro.ts";
import { listarDeudas, saldosDeBancos } from "./presupuesto-metas.ts";
import { ingresosPorPartida } from "./presupuesto-partidas.ts";
import { listarPendientes } from "./presupuesto-pendientes.ts";

// Reconstrucción, entrega 9a: «Reportes del negocio», el reporte interno de la dueña sobre cómo va Empire. Solo lee. Los ingresos son lo
// cobrado y los gastos lo pagado, con las mismas reglas del presupuesto, para que las cifras de las dos pantallas coincidan.

// ---------- Período ----------

export const TIPOS_PERIODO = { mes: "Mes", trimestre: "Trimestre", anio: "Año" } as const;
export type TipoPeriodo = keyof typeof TIPOS_PERIODO;
export type PeriodoNegocio = {
  tipo: TipoPeriodo;
  ancla: string; // el mes que se eligió (AAAA-MM); al cambiar de mes a trimestre y volver no se pierde
  desde: string; hasta: string; meses: string[]; nombre: string;
};

export function moverMeses(mes: string, n: number): string {
  return new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)) - 1 + n, 1)).toISOString().slice(0, 7);
}
const finDe = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
export const nombreDeMes = (mes: string) => `${MESES[Number(mes.slice(5, 7)) - 1].toLowerCase()} ${mes.slice(0, 4)}`;

export function periodoDe(tipo: TipoPeriodo, ancla: string): PeriodoNegocio {
  const anio = ancla.slice(0, 4), n = Number(ancla.slice(5, 7));
  const largo = tipo === "mes" ? 1 : tipo === "trimestre" ? 3 : 12;
  const primero = tipo === "mes" ? n : tipo === "trimestre" ? Math.floor((n - 1) / 3) * 3 + 1 : 1;
  const inicio = `${anio}-${String(primero).padStart(2, "0")}`;
  const meses = Array.from({ length: largo }, (_, i) => moverMeses(inicio, i));
  const nombre = tipo === "mes" ? nombreDeMes(inicio)
    : tipo === "trimestre" ? `${MESES[primero - 1].toLowerCase()} a ${MESES[primero + 1].toLowerCase()} ${anio}` : `el año ${anio}`;
  return { tipo, ancla, desde: `${inicio}-01`, hasta: finDe(meses[largo - 1]), meses, nombre };
}

export const moverPeriodo = (p: PeriodoNegocio, n: number) => periodoDe(p.tipo, moverMeses(p.ancla, n * p.meses.length));

// Contra qué se compara: el período de antes y el mismo del año pasado (en un año completo son el mismo, así que va una sola vez).
export function comparaciones(p: PeriodoNegocio): { texto: string; periodo: PeriodoNegocio }[] {
  const anterior = { texto: p.tipo === "mes" ? "el mes anterior" : p.tipo === "trimestre" ? "el trimestre anterior" : "el año anterior", periodo: moverPeriodo(p, -1) };
  if (p.tipo === "anio") return [anterior];
  return [anterior, { texto: p.tipo === "mes" ? "el mismo mes del año pasado" : "el mismo trimestre del año pasado", periodo: periodoDe(p.tipo, moverMeses(p.ancla, -12)) }];
}

// Cuánto subió o bajó, en porcentaje con un decimal. Sin nada con qué comparar, null.
export function cambio(ahora: bigint, antes: bigint): { texto: string; sube: boolean | null } | null {
  if (antes === 0n) return null;
  const base = antes < 0n ? -antes : antes;
  const d = ((ahora - antes) * 1000n) / base; // décimas de punto
  const abs = d < 0n ? -d : d;
  return { texto: `${d > 0n ? "+" : d < 0n ? "-" : ""}${abs / 10n}.${abs % 10n} %`, sube: d === 0n ? null : d > 0n };
}

export type Consulta = { p?: string; m?: string; cliente?: string; tipo?: string };

// Lo que viene en la dirección de la pantalla: el período y los filtros. Lo que no se entienda se ignora.
export function leerConsulta(q: Consulta, hoy: string): { periodo: PeriodoNegocio; filtro: Filtro } {
  const tipo: TipoPeriodo = q.p === "trimestre" || q.p === "anio" ? q.p : "mes";
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(q.m ?? "") ? q.m! : hoy.slice(0, 7);
  return {
    periodo: periodoDe(tipo, mes),
    filtro: {
      clienteId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(q.cliente ?? "") ? q.cliente! : null,
      tipoCliente: q.tipo === SIN_TIPO || Object.hasOwn(TIPOS_CLIENTE, q.tipo ?? "") ? q.tipo! : null,
    },
  };
}

export function aConsulta(p: PeriodoNegocio, f?: Filtro): string {
  const q = new URLSearchParams({ p: p.tipo, m: p.ancla });
  if (f?.clienteId) q.set("cliente", f.clienteId);
  if (f?.tipoCliente) q.set("tipo", f.tipoCliente);
  return q.toString();
}

// Los meses que dibuja la gráfica de evolución: los doce que terminan donde termina el período.
export function ultimosDoce(p: PeriodoNegocio): string[] {
  const fin = p.meses[p.meses.length - 1];
  return Array.from({ length: 12 }, (_, i) => moverMeses(fin, i - 11));
}

// ---------- Dinero por mes ----------

export type MesDinero = {
  mes: string; ingresos: bigint; gastos: bigint; utilidad: bigint; ahorro: bigint; deuda: bigint;
  otrosIngresos: bigint; // lo que entró sin factura (banco y asientos)
  gastoPorCategoria: Map<string, bigint>;
  presupuesto: Map<string, bigint>; // lo presupuestado de gastos, por categoría
};

export async function dineroDe(tx: Tx, meses: string[]): Promise<Map<string, MesDinero>> {
  const anios = new Map<number, { ingresos: Awaited<ReturnType<typeof ingresosDelAnio>>; real: Awaited<ReturnType<typeof realDelAnio>>; montos: Awaited<ReturnType<typeof montosDelAnio>> }>();
  for (const a of new Set(meses.map((m) => Number(m.slice(0, 4))))) {
    anios.set(a, { ingresos: await ingresosDelAnio(tx, a), real: await realDelAnio(tx, a), montos: await montosDelAnio(tx, a) });
  }
  return new Map(meses.map((mes) => {
    const d = anios.get(Number(mes.slice(0, 4)))!, n = Number(mes.slice(5, 7));
    const ingresos = totalIngresos(d.ingresos[n - 1]), real = d.real[n - 1], gastos = sumar(real.oficina);
    const presupuesto = new Map<string, bigint>();
    for (const [clave, monto] of d.montos) {
      const [lista, categoria, m] = clave.split("|");
      if (lista === "oficina" && Number(m) === n) presupuesto.set(categoria, monto);
    }
    return [mes, { mes, ingresos, gastos, utilidad: ingresos - gastos, ahorro: real.ahorro, deuda: real.deuda, otrosIngresos: d.ingresos[n - 1].otros, gastoPorCategoria: real.oficina, presupuesto }];
  }));
}

export type Totales = { ingresos: bigint; gastos: bigint; utilidad: bigint; ahorro: bigint; deuda: bigint; presupuestado: bigint };
export function totalesDe(dinero: Map<string, MesDinero>, meses: string[]): Totales {
  const t: Totales = { ingresos: 0n, gastos: 0n, utilidad: 0n, ahorro: 0n, deuda: 0n, presupuestado: 0n };
  for (const m of meses) {
    const d = dinero.get(m);
    if (!d) continue;
    t.ingresos += d.ingresos; t.gastos += d.gastos; t.utilidad += d.utilidad; t.ahorro += d.ahorro; t.deuda += d.deuda; t.presupuestado += sumar(d.presupuesto);
  }
  return t;
}

// Lo presupuestado contra lo gastado de cada categoría en los meses del período. El nombre manda sin importar mayúsculas.
export function contraPresupuesto(dinero: Map<string, MesDinero>, meses: string[]): { categoria: string; presupuesto: bigint; real: bigint }[] {
  const filas = new Map<string, { categoria: string; presupuesto: bigint; real: bigint }>();
  const fila = (nombre: string) => {
    const k = nombre.trim().toUpperCase();
    const f = filas.get(k) ?? { categoria: nombre.trim(), presupuesto: 0n, real: 0n };
    filas.set(k, f);
    return f;
  };
  for (const m of meses) {
    const d = dinero.get(m);
    if (!d) continue;
    for (const [c, v] of d.presupuesto) fila(c).presupuesto += v;
    for (const [c, v] of d.gastoPorCategoria) fila(c).real += v;
  }
  return [...filas.values()].filter((f) => f.presupuesto !== 0n || f.real !== 0n)
    .sort((a, b) => (a.real === b.real ? a.categoria.localeCompare(b.categoria) : a.real > b.real ? -1 : 1));
}

// Lo que venció (o vence) hasta el final del período y sigue sin pagar: facturas de suplidores, gastos anotados y cuotas de deudas.
export type SinPagar = { quien: string; detalle: string; fecha: string; monto: bigint };
export async function sinPagarHasta(tx: Tx, hasta: string, hoy: string): Promise<SinPagar[]> {
  const lista: SinPagar[] = [];
  for (const c of await comprasPorPagar(tx)) lista.push({ quien: c.proveedor, detalle: `Factura ${c.ncf} · ${c.categoria}`, fecha: c.vence, monto: c.saldoPesos });
  for (const g of await listarPendientes(tx)) {
    if (g.tipo === "oficina") lista.push({ quien: g.categoria ?? g.cuenta, detalle: g.descripcion || "Gasto anotado", fecha: g.fecha, monto: g.monto });
  }
  for (const x of await listarDeudas(tx, hoy)) {
    if (x.activa && x.deNegocio && x.cuota) lista.push({ quien: x.acreedor, detalle: "Cuota de deuda", fecha: x.cuota.fecha, monto: x.cuota.debe });
  }
  return lista.filter((x) => x.fecha <= hasta).sort((a, b) => a.fecha.localeCompare(b.fecha) || a.quien.localeCompare(b.quien));
}

export const saldoDeCadaBanco = async (tx: Tx, p: PeriodoNegocio) =>
  (await saldosDeBancos(tx, p.desde, p.hasta)).filter((b) => b.saldo !== 0n || b.entradas !== 0n || b.salidas !== 0n);

// ---------- Ingresos con su detalle ----------

export type Filtro = { clienteId: string | null; tipoCliente: string | null };
export const SIN_TIPO = "sin";
export const nombreTipoCliente = (t: string | null) => (t && TIPOS_CLIENTE[t]) || "Sin tipo";
export const pasaFiltro = (x: { clienteId: string | null; tipoCliente: string | null }, f: Filtro) =>
  (!f.clienteId || x.clienteId === f.clienteId) && (!f.tipoCliente || (x.clienteId !== null && (x.tipoCliente ?? SIN_TIPO) === f.tipoCliente));

export type Ingreso = {
  mes: string;
  clienteId: string | null; // el cliente en la facturación de Empire; null = entró sin factura
  cliente: string; empresaId: string | null; tipoCliente: string | null;
  tipoServicio: string; servicio: string; monto: bigint;
};

const IGUALA = "Igualas y sistema";
export const ANTICIPOS = "Anticipos (sin factura todavía)";
export const SIN_FACTURA = "Otros ingresos (banco y asientos)";

// Cada peso cobrado en el período, con quién lo pagó y por qué servicio (un cobro se reparte entre las líneas de su factura).
export async function ingresosDetalle(tx: Tx, p: PeriodoNegocio, dinero: Map<string, MesDinero>): Promise<Ingreso[]> {
  const lineas = await tx<{
    aplicacion: string; mes: string; aplicado: string; cliente_id: string; cliente: string; empresa_id: string | null; tipo_cliente: string | null;
    iguala: boolean; linea: string; servicio: string | null; grupo: string | null;
  }[]>`
    SELECT a.cobro_id || '/' || a.factura_id AS aplicacion, to_char(c.fecha, 'YYYY-MM') AS mes, a.monto::text AS aplicado, cl.id AS cliente_id,
           cl.nombre AS cliente, cl.empresa_vinculada_id AS empresa_id, cl.tipo_cliente, (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL) AS iguala,
           (l.subtotal + l.itbis)::text AS linea, s.nombre AS servicio, s.grupo
      FROM cobros c
      JOIN aplicaciones_cobro a ON a.cobro_id = c.id
      JOIN facturas f ON f.id = a.factura_id
      JOIN clientes cl ON cl.id = f.cliente_id
      JOIN lineas_factura l ON l.factura_id = f.id
      LEFT JOIN servicios s ON s.id = l.servicio_id
     WHERE NOT c.anulado AND c.anticipo_id IS NULL AND c.fecha BETWEEN ${p.desde} AND ${p.hasta}
     ORDER BY 1, l.orden`;
  const porAplicacion = new Map<string, typeof lineas[number][]>();
  for (const l of lineas) porAplicacion.set(l.aplicacion, [...(porAplicacion.get(l.aplicacion) ?? []), l]);

  const lista: Ingreso[] = [];
  const cliente = (x: { cliente_id: string; cliente: string; empresa_id: string | null; tipo_cliente: string | null }) =>
    ({ clienteId: x.cliente_id, cliente: x.cliente, empresaId: x.empresa_id, tipoCliente: x.tipo_cliente });
  for (const grupo of porAplicacion.values()) {
    const partes = repartir(aCentavos(grupo[0].aplicado), grupo.map((l) => aCentavos(l.linea)));
    grupo.forEach((l, i) => {
      if (partes[i] === 0n) return;
      lista.push({
        mes: l.mes, ...cliente(l), monto: partes[i],
        tipoServicio: l.iguala ? IGUALA : l.grupo ? GRUPOS_SERVICIO[l.grupo] ?? "Otros" : "Sin grupo en el catálogo",
        servicio: l.servicio ?? "Escrito a mano en la factura",
      });
    });
  }

  const anticipos = await tx<{ mes: string; monto: string; cliente_id: string; cliente: string; empresa_id: string | null; tipo_cliente: string | null }[]>`
    SELECT to_char(a.fecha, 'YYYY-MM') AS mes, a.monto::text, cl.id AS cliente_id, cl.nombre AS cliente, cl.empresa_vinculada_id AS empresa_id, cl.tipo_cliente
      FROM anticipos a JOIN clientes cl ON cl.id = a.cliente_id
     WHERE NOT a.anulado AND a.fecha BETWEEN ${p.desde} AND ${p.hasta}`;
  for (const a of anticipos) lista.push({ mes: a.mes, ...cliente(a), monto: aCentavos(a.monto), tipoServicio: ANTICIPOS, servicio: ANTICIPOS });

  // Lo que entró sin factura no es de ningún cliente: va con el nombre del ingreso del presupuesto y lo demás junto.
  const sinCliente = { clienteId: null, cliente: "Sin cliente", empresaId: null, tipoCliente: null, tipoServicio: SIN_FACTURA, mes: p.meses[0] };
  let resto = p.meses.reduce((s, m) => s + (dinero.get(m)?.otrosIngresos ?? 0n), 0n);
  for (const x of await ingresosPorPartida(tx, p.desde, p.hasta)) {
    lista.push({ ...sinCliente, servicio: x.nombre, monto: x.monto });
    resto -= x.monto;
  }
  if (resto !== 0n) lista.push({ ...sinCliente, servicio: "Anotado en el banco o en asientos", monto: resto });
  return lista;
}

export type Parte = { clave: string; nombre: string; monto: bigint };

// Suma por grupo, de mayor a menor.
export function agrupar<T>(lista: T[], clave: (x: T) => string, nombre: (x: T) => string, monto: (x: T) => bigint): Parte[] {
  const m = new Map<string, Parte>();
  for (const x of lista) {
    const k = clave(x);
    const p = m.get(k) ?? { clave: k, nombre: nombre(x), monto: 0n };
    p.monto += monto(x);
    m.set(k, p);
  }
  return [...m.values()].sort((a, b) => (a.monto === b.monto ? a.nombre.localeCompare(b.nombre) : a.monto > b.monto ? -1 : 1));
}

// Para la gráfica: las primeras y, juntas, las demás. La tabla muestra todas.
export function lasPrimeras(partes: Parte[], cuantas = 8): Parte[] {
  const conMonto = partes.filter((p) => p.monto !== 0n);
  if (conMonto.length <= cuantas) return conMonto;
  const resto = conMonto.slice(cuantas - 1);
  return [...conMonto.slice(0, cuantas - 1), { clave: "resto", nombre: `Los demás (${resto.length})`, monto: resto.reduce((s, p) => s + p.monto, 0n) }];
}

// Todos los clientes de la facturación, para el filtro.
export const clientesDeLaFacturacion = (tx: Tx) => tx<{ id: string; nombre: string; empresa_id: string | null; tipo_cliente: string | null }[]>`
  SELECT id, nombre, empresa_vinculada_id AS empresa_id, tipo_cliente FROM clientes ORDER BY lower(nombre)`;

// ---------- Descuentos ----------

export type Descuento = {
  facturaId: string; fecha: string; ncf: string | null; clienteId: string; cliente: string; tipoCliente: string | null; moneda: string;
  descuento: bigint; antes: bigint; // el importe de esas líneas antes de descontar
  motivo: string | null; autorizo: string | null;
};

// Los descuentos de las facturas emitidas en el período (las anuladas no cuentan).
export async function descuentosDe(tx: Tx, p: PeriodoNegocio): Promise<Descuento[]> {
  const filas = await tx<{
    id: string; fecha: string; ncf: string | null; cliente_id: string; cliente: string; tipo_cliente: string | null; moneda: string;
    descuento: string; antes: string; motivo: string | null; autorizo: string | null;
  }[]>`
    SELECT f.id, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.ncf, cl.id AS cliente_id, COALESCE(f.cliente_nombre, cl.nombre) AS cliente, cl.tipo_cliente,
           f.moneda, sum(l.descuento)::text AS descuento, sum(l.subtotal + l.descuento)::text AS antes, f.descuento_motivo AS motivo, u.nombre AS autorizo
      FROM facturas f
      JOIN clientes cl ON cl.id = f.cliente_id
      JOIN lineas_factura l ON l.factura_id = f.id
      LEFT JOIN usuarios u ON u.id = f.descuento_resuelto_por
     WHERE f.estado = 'emitida' AND NOT f.anulada AND f.fecha BETWEEN ${p.desde} AND ${p.hasta}
     GROUP BY f.id, cl.id, u.nombre
    HAVING sum(l.descuento) > 0
     ORDER BY f.fecha DESC, cliente`;
  return filas.map((f) => ({
    facturaId: f.id, fecha: f.fecha, ncf: f.ncf, clienteId: f.cliente_id, cliente: f.cliente, tipoCliente: f.tipo_cliente, moneda: f.moneda,
    descuento: aCentavos(f.descuento), antes: aCentavos(f.antes), motivo: f.motivo, autorizo: f.autorizo,
  }));
}
