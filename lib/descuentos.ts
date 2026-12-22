import { ErrorContable } from "./asientos.ts";
import { cargoDelCliente, conCargo } from "./cargo-aplicacion.ts";
import { db, type Tx } from "./db.ts";
import { redondearDiv } from "./calculos.ts";
import { aCentavos, leerMonto, verMonto } from "./montos.ts";
import { preciosVigentes } from "./precios.ts";

// Facturar en Empire (reconstrucción 3c): el precio es el del catálogo y no se cambia al facturar; un descuento se pone aparte, la factura lo
// muestra y solo lo autoriza la dueña. Mientras no lo autorice, la factura queda en espera (lo cuida también la base, migración 096).

// «500» es un monto; «10%» es el porcentaje del importe de la línea. Vacío = sin descuento. Devuelve centavos, o null si no se entiende.
export function leerDescuento(texto: string, importe: bigint): bigint | null {
  const t = texto.trim().replace(/\s/g, "");
  if (!t) return 0n;
  const porciento = t.endsWith("%");
  const n = leerMonto(porciento ? t.slice(0, -1) : t);
  if (n === null) return null;
  const v = aCentavos(n);
  if (v < 0n) return null;
  const d = porciento ? (importe * v + 5000n) / 10000n : v;
  return d > importe ? null : d;
}

// El precio del catálogo para un cliente: el de su categoría o el general, con el cargo por la aplicación si la usa. 0 = el catálogo no tiene precio.
export async function precioDeCatalogo(tx: Tx, d: { servicioId: string; clienteId: string; hoy: string }): Promise<bigint> {
  const [r] = await tx<{ precio: string; categoria: string | null }[]>`
    SELECT s.precio::text, (SELECT categoria_vigente(clientes) FROM clientes WHERE id = ${d.clienteId}) AS categoria FROM servicios s WHERE s.id = ${d.servicioId}`;
  if (!r) throw new ErrorContable("El producto o servicio no existe");
  const porCategoria = r.categoria ? (await preciosVigentes(tx, d.hoy)).get(d.servicioId)?.[r.categoria as "pequena"] : undefined;
  const base = aCentavos(porCategoria ?? r.precio);
  const cargo = await cargoDelCliente(tx, d.clienteId);
  return cargo && base > 0n ? conCargo(base, cargo) : base;
}

// Revisa los precios de una factura hecha a mano en Empire. Lo que ya venía en el borrador (una iguala, un trabajo con precio acordado) se
// respeta. En una línea nueva o cambiada con precio en el catálogo: igual al catálogo pasa; más alto pasa, pero hace falta decir por qué
// (`aumento`); más bajo se convierte en un descuento sobre el precio de lista (entonces lo autoriza la dueña, con su motivo). Sin precio en el
// catálogo se escribe; una línea libre o en dólares solo la pone quien autoriza descuentos.
export async function ajustarPrecios<T extends { servicioId: string | null; precio: bigint; cantidad: bigint; descuento?: bigint }>(tx: Tx, d: {
  clienteId: string; moneda: string; hoy: string; autoriza: boolean; facturaId: string | null; lineas: T[];
}): Promise<{ lineas: T[]; aumento: boolean; rebaja: boolean }> {
  const previas = new Set(d.facturaId
    ? (await tx<{ servicio_id: string | null; precio: string }[]>`SELECT servicio_id, precio::text FROM lineas_factura WHERE factura_id = ${d.facturaId}`)
      .map((l) => `${l.servicio_id ?? ""}|${aCentavos(l.precio)}`)
    : []);
  let aumento = false, rebaja = false;
  const lineas: T[] = [];
  for (const [n, l] of d.lineas.entries()) {
    const donde = `Línea ${n + 1}`;
    if (!l.servicioId || d.moneda !== "DOP") {
      if (!previas.has(`${l.servicioId ?? ""}|${l.precio}`) && !d.autoriza) {
        throw new ErrorContable(l.servicioId ? `${donde}: en dólares el precio lo pone quien autoriza descuentos` : `${donde}: elige el servicio del catálogo`);
      }
      lineas.push(l);
      continue;
    }
    const catalogo = await precioDeCatalogo(tx, { servicioId: l.servicioId, clienteId: d.clienteId, hoy: d.hoy });
    if (catalogo <= 0n || l.precio === catalogo) { lineas.push(l); continue; }
    if (l.precio > catalogo) {
      if (!previas.has(`${l.servicioId}|${l.precio}`)) aumento = true;
      lineas.push(l);
      continue;
    }
    // Por debajo del catálogo: queda el precio de lista y la diferencia va como descuento (suma al que ya hubiera).
    const lista = redondearDiv(l.cantidad * catalogo, 10000n), pedido = redondearDiv(l.cantidad * l.precio, 10000n);
    rebaja = true;
    lineas.push({ ...l, precio: catalogo, descuento: (l.descuento ?? 0n) + (lista - pedido) });
  }
  return { lineas, aumento, rebaja };
}

export type DescuentoPendiente = { id: string; cliente: string; moneda: string; descuento: string; total: string; motivo: string | null; pedido_por: string | null; fecha: string; servicios: string; base: string };

export const descuentosPorAutorizar = (tx: Tx) => tx<DescuentoPendiente[]>`
  SELECT f.id, c.nombre AS cliente, f.moneda, (SELECT sum(l.descuento) FROM lineas_factura l WHERE l.factura_id = f.id)::text AS descuento, f.total::text,
         f.descuento_motivo AS motivo, u.nombre AS pedido_por, to_char(f.fecha, 'YYYY-MM-DD') AS fecha,
         (SELECT string_agg(l.descripcion, ' · ' ORDER BY l.orden) FROM lineas_factura l WHERE l.factura_id = f.id AND l.descuento > 0) AS servicios,
         (SELECT sum(round(l.cantidad * l.precio, 2)) FROM lineas_factura l WHERE l.factura_id = f.id AND l.descuento > 0)::numeric(18,2)::text AS base
    FROM facturas f JOIN clientes c ON c.id = f.cliente_id LEFT JOIN usuarios u ON u.id = f.descuento_pedido_por
   WHERE f.estado = 'borrador' AND f.descuento_estado = 'pedido'
   ORDER BY f.fecha, c.nombre`;

// Las alertas de los descuentos que esperan: solo para quien los autoriza (administradora de la firma sin la marca «sin negocio»).
export async function avisosDeDescuentos(tx: Tx, d: { firmaId: string; usuarioId: string; base: string }) {
  const [mf] = await db()<{ autoriza: boolean }[]>`
    SELECT administrador AND NOT sin_negocio AS autoriza FROM miembros_firma WHERE firma_id = ${d.firmaId} AND usuario_id = ${d.usuarioId}`;
  if (!mf?.autoriza) return [];
  return (await descuentosPorAutorizar(tx)).map((p) => ({
    tipo: "descuento", nivel: "aviso" as const, orden: p.fecha, enlace: `${d.base}/facturas/${p.id}`,
    texto: `Descuento de ${p.moneda === "DOP" ? "RD$" : "US$"}${verMonto(p.descuento)} esperando tu autorización: ${p.cliente}`,
  }));
}

export async function autorizarDescuento(tx: Tx, d: { usuarioId: string; facturaId: string }) {
  const r = await tx`
    UPDATE facturas SET descuento_estado = 'autorizado', descuento_resuelto_por = ${d.usuarioId}, descuento_resuelto_en = now()
     WHERE id = ${d.facturaId} AND estado = 'borrador' AND descuento_estado = 'pedido'`;
  if (r.count === 0) throw new ErrorContable("Esa factura no tiene un descuento esperando autorización");
}
