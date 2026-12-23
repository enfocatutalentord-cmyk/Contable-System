import { listaDeCobros } from "./cobranza.ts";
import type { Tx } from "./db.ts";
import { CATEGORIAS } from "./ficha.ts";
import { aCentavos, verFecha, verMonto } from "./montos.ts";

// Reportes de Facturación (rediseño, entrega 10). Corren en conEmpresa (la empresa que factura). Las ventas son las facturas emitidas
// vigentes, sin impuestos y en pesos (a la tasa de cada factura); las notas de crédito restan.

export const REPORTES_FACTURACION = [
  { clave: "servicios", grupo: "Ventas", nombre: "Ventas por servicio", nota: "Cuánto se vendió de cada servicio" },
  { clave: "clientes", grupo: "Ventas", nombre: "Ventas por cliente", nota: "Lo facturado a cada cliente, de mayor a menor" },
  { clave: "periodo", grupo: "Ventas", nombre: "Ventas por período", nota: "Mes a mes y contra el año anterior" },
  { clave: "sin_facturar", grupo: "Ventas", nombre: "Clientes sin facturar", nota: "Clientes activos sin factura en el período" },
  { clave: "pagos", grupo: "Cobros", nombre: "Pagos por forma y usuario", nota: "Para el cuadre del día" },
  { clave: "anticipos", grupo: "Cobros", nombre: "Anticipos sin aplicar", nota: "Dinero recibido que falta aplicar a una factura" },
  { clave: "promesas", grupo: "Cobros", nombre: "Promesas de pago", nota: "Quién dijo que paga y cuándo" },
] as const;
export type ClaveReporte = (typeof REPORTES_FACTURACION)[number]["clave"];

export type FiltroReporte = { desde: string; hasta: string; cliente: string; tipo: string; categoria: string };
export type Columna = { titulo: string; num?: boolean; ancho: number };
export type Resultado = { columnas: Columna[]; filas: string[][]; totales: { etiqueta: string; valor: string }[]; meses?: { mes: string; actual: bigint; anterior: bigint }[] };

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const anoAntes = (dia: string) => `${Number(dia.slice(0, 4)) - 1}${dia.slice(4)}`.replace("-02-29", "-02-28");
const plata = (c: bigint) => verMonto(c);
const suma = (v: bigint[]) => v.reduce((a, b) => a + b, 0n);

type Venta = { cliente_id: string; cliente: string; fecha: string; monto: string; factura_id: string; signo: number };

async function ventas(tx: Tx, f: FiltroReporte, desde = f.desde, hasta = f.hasta): Promise<Venta[]> {
  return tx<Venta[]>`
    SELECT f.cliente_id, c.nombre AS cliente, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.id AS factura_id,
           CASE WHEN f.tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END AS signo, round(f.subtotal * f.tasa, 2)::text AS monto
      FROM facturas f JOIN clientes c ON c.id = f.cliente_id
     WHERE f.empresa_id = empresa_actual() AND f.estado = 'emitida' AND NOT f.anulada AND f.fecha BETWEEN ${desde}::date AND ${hasta}::date
       AND (${f.cliente} = '' OR c.id::text = ${f.cliente}) AND (${f.tipo} = '' OR c.tipo_cliente = ${f.tipo})
       AND (${f.categoria} = '' OR categoria_vigente(c) = ${f.categoria})
     ORDER BY f.fecha, f.id`;
}
const valor = (v: Venta) => aCentavos(v.monto) * BigInt(v.signo);

export async function reporteFacturacion(tx: Tx, clave: ClaveReporte, f: FiltroReporte, hoy: string): Promise<Resultado> {
  if (clave === "clientes") {
    const m = new Map<string, { nombre: string; n: number; monto: bigint }>();
    for (const v of await ventas(tx, f)) {
      const x = m.get(v.cliente_id) ?? { nombre: v.cliente, n: 0, monto: 0n };
      x.n += v.signo > 0 ? 1 : 0;
      x.monto += valor(v);
      m.set(v.cliente_id, x);
    }
    const filas = [...m.values()].sort((a, b) => (b.monto > a.monto ? 1 : b.monto < a.monto ? -1 : a.nombre.localeCompare(b.nombre)));
    return {
      columnas: [{ titulo: "Cliente", ancho: 50 }, { titulo: "Facturas", num: true, ancho: 12 }, { titulo: "Vendido RD$", num: true, ancho: 18 }],
      filas: filas.map((x) => [x.nombre, String(x.n), plata(x.monto)]),
      totales: [{ etiqueta: "Vendido", valor: `RD$ ${plata(suma(filas.map((x) => x.monto)))}` }, { etiqueta: "Clientes", valor: String(filas.length) }],
    };
  }
  if (clave === "servicios") {
    const lineas = await tx<{ servicio: string; cantidad: string; monto: string }[]>`
      SELECT COALESCE(s.nombre, 'Sin servicio del catálogo') AS servicio,
             sum(l.cantidad * CASE WHEN f.tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END)::text AS cantidad,
             sum(round(l.subtotal * f.tasa, 2) * CASE WHEN f.tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END)::text AS monto
        FROM lineas_factura l JOIN facturas f ON f.id = l.factura_id JOIN clientes c ON c.id = f.cliente_id LEFT JOIN servicios s ON s.id = l.servicio_id
       WHERE f.empresa_id = empresa_actual() AND f.estado = 'emitida' AND NOT f.anulada AND f.fecha BETWEEN ${f.desde}::date AND ${f.hasta}::date
         AND (${f.cliente} = '' OR c.id::text = ${f.cliente}) AND (${f.tipo} = '' OR c.tipo_cliente = ${f.tipo})
         AND (${f.categoria} = '' OR categoria_vigente(c) = ${f.categoria})
       GROUP BY 1 ORDER BY sum(round(l.subtotal * f.tasa, 2) * CASE WHEN f.tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END) DESC, 1`;
    return {
      columnas: [{ titulo: "Servicio", ancho: 55 }, { titulo: "Cantidad", num: true, ancho: 12 }, { titulo: "Vendido RD$", num: true, ancho: 18 }],
      filas: lineas.map((l) => [l.servicio, String(Number(l.cantidad)), plata(aCentavos(l.monto))]),
      totales: [{ etiqueta: "Vendido", valor: `RD$ ${plata(suma(lineas.map((l) => aCentavos(l.monto))))}` }, { etiqueta: "Servicios", valor: String(lineas.length) }],
    };
  }
  if (clave === "periodo") {
    const porMes = (lista: Venta[]) => {
      const m = new Map<string, bigint>();
      for (const v of lista) m.set(v.fecha.slice(0, 7), (m.get(v.fecha.slice(0, 7)) ?? 0n) + valor(v));
      return m;
    };
    const ahora = porMes(await ventas(tx, f));
    const antes = porMes(await ventas(tx, f, anoAntes(f.desde), anoAntes(f.hasta)));
    const meses: string[] = [];
    for (let d = f.desde.slice(0, 7); d <= f.hasta.slice(0, 7) && meses.length < 36;) {
      meses.push(d);
      const [a, m] = d.split("-").map(Number);
      d = m === 12 ? `${a + 1}-01` : `${a}-${String(m + 1).padStart(2, "0")}`;
    }
    const datos = meses.map((mes) => ({ mes, actual: ahora.get(mes) ?? 0n, anterior: antes.get(anoAntes(`${mes}-01`).slice(0, 7)) ?? 0n }));
    const total = suma(datos.map((x) => x.actual)), previo = suma(datos.map((x) => x.anterior));
    return {
      columnas: [{ titulo: "Mes", ancho: 22 }, { titulo: "Vendido RD$", num: true, ancho: 18 }, { titulo: "Año anterior RD$", num: true, ancho: 18 }, { titulo: "Cambio RD$", num: true, ancho: 18 }],
      filas: datos.map((x) => [`${MESES[Number(x.mes.slice(5)) - 1]} ${x.mes.slice(0, 4)}`, plata(x.actual), plata(x.anterior), plata(x.actual - x.anterior)]),
      totales: [{ etiqueta: "Vendido", valor: `RD$ ${plata(total)}` }, { etiqueta: "Año anterior", valor: `RD$ ${plata(previo)}` }],
      meses: datos,
    };
  }
  if (clave === "sin_facturar") {
    const filas = await tx<{ nombre: string; tipo: string | null; categoria: string | null; ultima: string | null }[]>`
      SELECT c.nombre, c.tipo_cliente AS tipo, categoria_vigente(c) AS categoria,
             (SELECT to_char(max(x.fecha), 'YYYY-MM-DD') FROM facturas x WHERE x.cliente_id = c.id AND x.estado = 'emitida' AND NOT x.anulada) AS ultima
        FROM clientes c
       WHERE c.empresa_id = empresa_actual() AND c.activo AND NOT COALESCE(cliente_inactivo_en_firma(c.id), false)
         AND (${f.cliente} = '' OR c.id::text = ${f.cliente}) AND (${f.tipo} = '' OR c.tipo_cliente = ${f.tipo})
         AND (${f.categoria} = '' OR categoria_vigente(c) = ${f.categoria})
         AND NOT EXISTS (SELECT 1 FROM facturas f WHERE f.cliente_id = c.id AND f.estado = 'emitida' AND NOT f.anulada
                          AND f.fecha BETWEEN ${f.desde}::date AND ${f.hasta}::date)
       ORDER BY c.nombre`;
    return {
      columnas: [{ titulo: "Cliente", ancho: 50 }, { titulo: "Categoría", ancho: 16 }, { titulo: "Última factura", ancho: 16 }],
      filas: filas.map((x) => [x.nombre, x.categoria ? CATEGORIAS[x.categoria] : "", x.ultima ? verFecha(x.ultima) : "Nunca"]),
      totales: [{ etiqueta: "Sin facturar", valor: String(filas.length) }],
    };
  }
  if (clave === "pagos") {
    const filas = await tx<{ forma: string; usuario: string; n: number; monto: string }[]>`
      SELECT co.forma_pago AS forma, COALESCE(u.nombre, '') AS usuario, count(*)::int AS n, sum(round(co.recibido * co.tasa, 2))::text AS monto
        FROM cobros co JOIN clientes c ON c.id = co.cliente_id LEFT JOIN usuarios u ON u.id = co.creado_por
       WHERE co.empresa_id = empresa_actual() AND NOT co.anulado AND co.anticipo_id IS NULL AND co.fecha BETWEEN ${f.desde}::date AND ${f.hasta}::date
         AND (${f.cliente} = '' OR c.id::text = ${f.cliente}) AND (${f.tipo} = '' OR c.tipo_cliente = ${f.tipo})
         AND (${f.categoria} = '' OR categoria_vigente(c) = ${f.categoria})
       GROUP BY 1, 2 ORDER BY 1, 2`;
    return {
      columnas: [{ titulo: "Forma de pago", ancho: 22 }, { titulo: "Quién lo registró", ancho: 36 }, { titulo: "Pagos", num: true, ancho: 10 }, { titulo: "Recibido RD$", num: true, ancho: 18 }],
      filas: filas.map((x) => [x.forma.charAt(0).toUpperCase() + x.forma.slice(1), x.usuario, String(x.n), plata(aCentavos(x.monto))]),
      totales: [{ etiqueta: "Recibido", valor: `RD$ ${plata(suma(filas.map((x) => aCentavos(x.monto))))}` }, { etiqueta: "Pagos", valor: String(filas.reduce((a, x) => a + x.n, 0)) }],
    };
  }
  if (clave === "anticipos") {
    const filas = (await anticiposSinAplicar(tx)).filter((a) => !f.cliente || a.clienteId === f.cliente);
    return {
      columnas: [{ titulo: "N.º", ancho: 8 }, { titulo: "Fecha", ancho: 14 }, { titulo: "Cliente", ancho: 44 }, { titulo: "Recibido RD$", num: true, ancho: 16 }, { titulo: "Sin aplicar RD$", num: true, ancho: 16 }],
      filas: filas.map((a) => [String(a.numero), verFecha(a.fecha), a.cliente, plata(a.monto), plata(a.saldo)]),
      totales: [{ etiqueta: "Sin aplicar", valor: `RD$ ${plata(suma(filas.map((a) => a.saldo)))}` }, { etiqueta: "Anticipos", valor: String(filas.length) }],
    };
  }
  const filas = (await listaDeCobros(tx, hoy)).filter((c) => c.seguimiento?.promesa && (!f.cliente || c.clienteId === f.cliente));
  return {
    columnas: [{ titulo: "Cliente", ancho: 40 }, { titulo: "Prometió pagar", ancho: 16 }, { titulo: "Lo que dijo", ancho: 50 }, { titulo: "Debe RD$", num: true, ancho: 16 }],
    filas: filas.map((c) => [c.cliente, verFecha(c.seguimiento!.seguimiento!), c.seguimiento!.nota, plata(c.saldo)]),
    totales: [{ etiqueta: "Promesas", valor: String(filas.length) }, { etiqueta: "Deben", valor: `RD$ ${plata(suma(filas.map((c) => c.saldo)))}` }],
  };
}

// Anticipos con saldo (lo recibido menos lo ya aplicado con cobros vigentes).
export async function anticiposSinAplicar(tx: Tx) {
  const filas = await tx<{ numero: number; fecha: string; cliente_id: string; cliente: string; monto: string; aplicado: string }[]>`
    SELECT a.numero, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.cliente_id, c.nombre AS cliente, a.monto::text AS monto,
           COALESCE((SELECT sum(x.monto) FROM cobros co JOIN aplicaciones_cobro x ON x.cobro_id = co.id WHERE co.anticipo_id = a.id AND NOT co.anulado), 0)::text AS aplicado
      FROM anticipos a JOIN clientes c ON c.id = a.cliente_id
     WHERE a.empresa_id = empresa_actual() AND NOT a.anulado
     ORDER BY a.fecha, a.numero`;
  return filas.map((a) => ({ numero: a.numero, fecha: a.fecha, clienteId: a.cliente_id, cliente: a.cliente, monto: aCentavos(a.monto), saldo: aCentavos(a.monto) - aCentavos(a.aplicado) }))
    .filter((a) => a.saldo > 0n);
}
