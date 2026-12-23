import { crearFacturaAnticipo, facturaDeAnticipo, ligarAnticipo, restarAnticipo } from "./anticipo-factura.ts";
import { aplicarAnticipo, registrarAnticipo } from "./anticipos.ts";
import { solicitarAprobacion, tituloDe } from "./aprobaciones.ts";
import { cargoDelCliente, conCargo } from "./cargo-aplicacion.ts";
import { permitirSuspendido, type Tx } from "./db.ts";
import { leerDescuento, precioDeCatalogo } from "./descuentos.ts";
import { huella, nombreSeguro } from "./documentos.ts";
import { aCentavos, deCentavos, leerMonto, verMonto } from "./montos.ts";
import { registrarPagoConVoucher, revisarVoucher, type Voucher } from "./pago-voucher.ts";
import { precioPara, preciosVigentes } from "./precios.ts";
import { facturarAnticipoDePropuesta } from "./propuestas.ts";
import { ErrorTrabajo } from "./trabajos.ts";
import { comprobanteHabitual, calcularLineas, emisorEcf, emitir, guardarBorradorFactura, tocaEcf, totales, type LineaEntrada, type TipoFactura } from "./ventas.ts";

// La factura de un trabajo (la solicitud de un cliente) vive en la empresa propia. Se genera desde el trabajo, viéndola antes (reconstrucción
// 3d), o sola en borrador cuando el trabajo se marca entregado. Un trabajo «incluido en la iguala» no se factura. Todo corre en una transacción de dos empresas (conEmpresas): `en` cambia la empresa activa.

type En = (empresaId: string) => Promise<unknown>;

// Precio pactado del trabajo (correcciones del 12-dic): si es mayor que el de la lista, es el que se cobra; si es menor, la factura
// muestra el de la lista y la diferencia como descuento, que se autoriza como cualquier otro. Sin precio en la lista, es el pactado.
export function precioPactado(catalogo: bigint, pactado: bigint | null): { precio: bigint; descuento: bigint } {
  if (pactado === null || pactado <= 0n) return { precio: catalogo, descuento: 0n };
  return catalogo > pactado ? { precio: catalogo, descuento: catalogo - pactado } : { precio: pactado, descuento: 0n };
}
const PACTADO = "Precio pactado en el trabajo";
export type DatosFactura = { empresaId: string; propiaId: string; solicitudId: string; usuarioId: string; hoy: string };

type Trabajo = {
  estado: string; servicio_id: string | null; servicio: string | null; descripcion: string; precio: string | null; factura_id: string | null;
  propuesta_id: string | null; cobro: Cobro | null;
};
export type Cobro = "iguala" | "aparte";
type Cliente = { id: string; categoria: string | null; rnc: string | null; ncf_predeterminado: TipoFactura | null; dias_credito: number; tipo_ingreso: string };
type Servicio = { id: string; nombre: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null; unidad_id: string | null };

// El trabajo queda bloqueado hasta el final de la transacción, para que dos clics no hagan dos facturas.
async function trabajoDe(tx: Tx, en: En, d: DatosFactura): Promise<Trabajo> {
  await en(d.empresaId);
  const [s] = await tx<Trabajo[]>`
    SELECT estado, servicio_id, servicio, descripcion, precio::text, factura_id, propuesta_id, cobro FROM solicitudes WHERE id = ${d.solicitudId} FOR UPDATE`;
  if (!s) throw new ErrorTrabajo("Ese trabajo no existe.");
  return s;
}

// Un borrador descartado ya no existe: ese trabajo se puede volver a facturar.
async function sigueLaFactura(tx: Tx, en: En, propiaId: string, facturaId: string) {
  await en(propiaId);
  return (await tx`SELECT 1 FROM facturas WHERE id = ${facturaId}`).length > 0;
}

async function precioDelTrabajo(tx: Tx, en: En, d: DatosFactura, s: Trabajo) {
  await en(d.propiaId);
  const [cliente] = await tx<Cliente[]>`
    SELECT id, categoria_vigente(clientes) AS categoria, rnc, ncf_predeterminado, dias_credito, tipo_ingreso FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
  if (!cliente) return null;
  const [servicio] = s.servicio_id ? await tx<Servicio[]>`
    SELECT id, nombre, precio::text, impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE id = ${s.servicio_id}` : [];
  // El precio de la lista lleva el cargo por la aplicación si el cliente la usa; el precio acordado se respeta tal cual.
  const deLista = s.precio === null && !!servicio;
  const base = s.precio ?? (servicio ? precioPara(servicio.precio, (await preciosVigentes(tx, d.hoy)).get(servicio.id), cliente.categoria).precio : "0.00");
  return { cliente, servicio: servicio as Servicio | undefined, deLista, base };
}

async function crearBorrador(tx: Tx, en: En, d: DatosFactura, s: Trabajo, p: NonNullable<Awaited<ReturnType<typeof precioDelTrabajo>>>): Promise<string> {
  const { cliente: c, servicio: sv, deLista, base } = p;
  if (aCentavos(base) <= 0n) throw new ErrorTrabajo("Escribe el precio del trabajo: el servicio no tiene precio en la lista.");
  await en(d.propiaId);
  const [itbis] = await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'itbis' AND activo ORDER BY tasa DESC LIMIT 1`;
  const impuestoId = sv?.impuesto_id ?? itbis?.id;
  if (!impuestoId) throw new ErrorTrabajo("La empresa propia no tiene configurado el ITBIS.");
  const cargo = deLista ? await cargoDelCliente(tx, c.id) : null;
  const conSuCargo = cargo ? conCargo(aCentavos(base), cargo) : aCentavos(base);
  const catalogo = !deLista && sv ? await precioDeCatalogo(tx, { servicioId: sv.id, clienteId: c.id, hoy: d.hoy }) : 0n;
  const { precio, descuento } = deLista ? { precio: conSuCargo, descuento: 0n } : precioPactado(catalogo, conSuCargo);
  const vence = new Date(Date.parse(`${d.hoy}T00:00:00Z`) + c.dias_credito * 86400000).toISOString().slice(0, 10);
  const lineaTotal: LineaEntrada = {
    servicioId: sv?.id ?? null, cantidad: 10000n, precio, descuento, unidadId: sv?.unidad_id ?? null,
    impuestoIds: [impuestoId, ...(sv?.impuesto_adicional_id ? [sv.impuesto_adicional_id] : [])], descripcion: sv?.nombre ?? s.servicio ?? s.descripcion.slice(0, 200),
  };
  const final = await restarAnticipo(tx, [d.solicitudId, s.propuesta_id], [lineaTotal]);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: c.id, tipo: comprobanteHabitual(c), fecha: d.hoy, vence,
    moneda: "DOP", tasa: 10000n, notas: `Trabajo: ${s.descripcion}`.slice(0, 500), tipoIngreso: c.tipo_ingreso, cargoAppPct: cargo,
    autorizaDescuento: false, motivoDescuento: descuento > 0n ? PACTADO : null,
    lineas: final.lineas,
  });
  await ligarAnticipo(tx, facturaId, final.anticipo);
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET factura_id = ${facturaId}, facturado_en = now(), precio = COALESCE(precio, ${deCentavos(precio - descuento)}) WHERE id = ${d.solicitudId}`;
  return facturaId;
}

// Solo cuenta la iguala de un cliente que sigue como fijo: al esporádico o por trabajo se le factura cada trabajo.
export async function tieneIguala(tx: Tx, clienteId: string): Promise<boolean> {
  return (await tx`SELECT 1 FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
                    WHERE a.cliente_id = ${clienteId} AND a.activo AND NOT COALESCE(c.tipo_cliente IN ('esporadico', 'por_trabajo'), false)`).length > 0;
}

// El precio que se le dio al cliente, sin ITBIS. Vacío = el de la lista.
export async function fijarPrecio(tx: Tx, en: En, d: DatosFactura, texto: string) {
  const s = await trabajoDe(tx, en, d);
  if (s.factura_id && (await sigueLaFactura(tx, en, d.propiaId, s.factura_id))) throw new ErrorTrabajo("Este trabajo ya tiene factura.");
  const t = texto.replace(/^\s*RD\$/i, "").trim();
  const precio = t ? leerMonto(t) : null;
  if (t && (precio === null || aCentavos(precio) <= 0n)) throw new ErrorTrabajo("El precio no es un número válido.");
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET precio = ${precio} WHERE id = ${d.solicitudId}`;
}

// Se dice cómo se cobra el trabajo: incluido en la iguala (solo si la tiene) o aparte.
export async function marcarCobro(tx: Tx, en: En, d: DatosFactura, cobro: Cobro) {
  const s = await trabajoDe(tx, en, d);
  if (s.factura_id && (await sigueLaFactura(tx, en, d.propiaId, s.factura_id))) throw new ErrorTrabajo("Este trabajo ya tiene factura.");
  if (cobro === "iguala") {
    await en(d.propiaId);
    const [c] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
    if (!c || !(await tieneIguala(tx, c.id))) throw new ErrorTrabajo("Este cliente no tiene una iguala activa: el trabajo se cobra aparte.");
  }
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET cobro = ${cobro} WHERE id = ${d.solicitudId}`;
}

// Un trámite que no nació de una solicitud se cobra por la suya: se crea una vez y quedan ligados. Corre en la empresa del cliente.
export async function solicitudDeTramite(tx: Tx, d: { empresaId: string; tramiteId: string; usuarioId: string; servicio: { id: string; nombre: string } | null }): Promise<string> {
  const [t] = await tx<{ tipo: string; solicitud_id: string | null }[]>`SELECT tipo, solicitud_id FROM tramites WHERE id = ${d.tramiteId} FOR UPDATE`;
  if (!t) throw new ErrorTrabajo("Ese trámite no existe.");
  if (t.solicitud_id) return t.solicitud_id;
  await permitirSuspendido(tx); // el trámite ya estaba abierto: esto solo le pone cómo cobrarlo
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO solicitudes (empresa_id, origen, servicio_id, servicio, descripcion, estado, creado_por)
    VALUES (${d.empresaId}, 'tramite', ${d.servicio?.id ?? null}, ${d.servicio?.nombre.slice(0, 200) ?? null}, ${t.tipo}, 'en_proceso', ${d.usuarioId})
    RETURNING id`;
  await tx`UPDATE tramites SET solicitud_id = ${id} WHERE id = ${d.tramiteId}`;
  return id;
}

// Lo que se escoge al generar la factura: el servicio, el precio solo si el catálogo no lo tiene, el descuento y si lleva ITBIS.
export type Venta = { servicioId: string | null; precio: string; descuento: string; motivo: string; sinItbis: boolean; fiscal?: boolean };
type DatosVenta = DatosFactura & { venta: Venta; autoriza: boolean };

// Los mismos nombres de campo en la dirección (para verla) y en el formulario (para generarla).
export const leerVenta = (c: Record<string, string | undefined>): Venta => ({
  servicioId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.servicio ?? "") ? c.servicio! : null,
  precio: String(c.precio ?? "").trim(), descuento: String(c.descuento ?? "").trim(), motivo: String(c.motivo ?? "").trim(), sinItbis: c.sin_itbis === "1",
  ...(c.fiscal === "1" || c.fiscal === "0" ? { fiscal: c.fiscal === "1" } : {}),
});

async function armarVenta(tx: Tx, en: En, d: DatosVenta, s: Trabajo) {
  const v = d.venta;
  await en(d.propiaId);
  const [cliente] = await tx<(Cliente & { nombre: string })[]>`
    SELECT id, nombre, categoria_vigente(clientes) AS categoria, rnc, ncf_predeterminado, dias_credito, tipo_ingreso FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
  if (!cliente) throw new ErrorTrabajo("Este cliente todavía no está en la facturación de la empresa propia.");
  const [sv] = v.servicioId ? await tx<Servicio[]>`
    SELECT id, nombre, precio::text, impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE id = ${v.servicioId} AND activo` : [];
  if (v.servicioId && !sv) throw new ErrorTrabajo("Ese servicio ya no está en el catálogo.");
  if (!sv && !d.autoriza) throw new ErrorTrabajo("Elige el servicio del catálogo.");
  const catalogo = sv ? await precioDeCatalogo(tx, { servicioId: sv.id, clienteId: cliente.id, hoy: d.hoy }) : 0n;
  // Lo escrito al facturar manda sobre lo pactado antes en el trabajo.
  const escrito = v.precio.trim() ? leerMonto(v.precio.replace(/^RD\$/i, "").trim()) : null;
  if (v.precio.trim() && escrito === null) throw new ErrorTrabajo("El precio no es un número válido.");
  const pactado = escrito ?? s.precio;
  const { precio, descuento: rebaja } = precioPactado(catalogo, pactado === null ? null : aCentavos(pactado));
  if (precio <= 0n) throw new ErrorTrabajo("Escribe el precio: este trabajo no tiene precio en el catálogo.");
  const extra = leerDescuento(v.descuento, precio - rebaja);
  if (extra === null) throw new ErrorTrabajo("El descuento es un monto o un porcentaje, y no puede pasar del precio.");
  const descuento = rebaja + extra;
  const [impuesto] = v.sinItbis
    ? await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'exento' AND activo ORDER BY nombre LIMIT 1`
    : sv?.impuesto_id ? [{ id: sv.impuesto_id }] : await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'itbis' AND activo ORDER BY tasa DESC LIMIT 1`;
  if (!impuesto) throw new ErrorTrabajo(v.sinItbis ? "La empresa propia no tiene configurado el Exento." : "La empresa propia no tiene configurado el ITBIS.");
  const linea: LineaEntrada = {
    servicioId: sv?.id ?? null, descripcion: sv?.nombre ?? s.servicio ?? s.descripcion.slice(0, 200), cantidad: 10000n, precio, descuento,
    unidadId: sv?.unidad_id ?? null, impuestoIds: [impuesto.id, ...(sv?.impuesto_adicional_id ? [sv.impuesto_adicional_id] : [])],
  };
  return {
    cliente, linea, pactado: rebaja > 0n, servicio: sv as Servicio | undefined, cargo: catalogo > 0n && precio === catalogo ? await cargoDelCliente(tx, cliente.id) : null,
    // «Con valor fiscal» usa el comprobante del cliente o, si no tiene, crédito fiscal con RNC y consumo sin él.
    tipo: v.fiscal && comprobanteHabitual(cliente) === "SC" ? (cliente.rnc ? ("B01" as const) : ("B02" as const))
      : v.fiscal === false ? ("SC" as const) : comprobanteHabitual(cliente),
    vence: new Date(Date.parse(`${d.hoy}T00:00:00Z`) + cliente.dias_credito * 86400000).toISOString().slice(0, 10),
  };
}

// Que el trabajo se pueda facturar: lo revisan la vista previa y el momento de generarla. Devuelve la cotización que quedará facturada.
async function sePuedeFacturar(tx: Tx, en: En, d: DatosFactura, s: Trabajo): Promise<string | null> {
  if (s.estado === "descartada" || s.estado === "cancelada") throw new ErrorTrabajo("Un trabajo descartado o cancelado no se factura.");
  if (s.cobro === "iguala") throw new ErrorTrabajo("Está marcado como incluido en la iguala: márcalo «Se cobra aparte» para facturarlo.");
  // Una factura anulada no cuenta: se puede generar otra.
  if (s.factura_id) {
    await en(d.propiaId);
    if ((await tx`SELECT 1 FROM facturas WHERE id = ${s.factura_id} AND NOT anulada`).length) throw new ErrorTrabajo("Este trabajo ya tiene factura.");
  }
  // Si hay cotización, no se factura dos veces ni se pierde un descuento que se le ofreció allí.
  if (!s.propuesta_id) return null;
  await en(d.propiaId);
  const [p] = await tx<{ numero: number; estado: string; factura_id: string | null; acuerdo_id: string | null; rebaja: boolean }[]>`
    SELECT numero, estado, (SELECT f.id FROM facturas f WHERE f.id = p.factura_id AND NOT f.anulada) AS factura_id, acuerdo_id,
           EXISTS (SELECT 1 FROM lineas_propuesta l WHERE l.propuesta_id = p.id AND l.descuento > 0) AS rebaja
      FROM propuestas p WHERE id = ${s.propuesta_id} FOR UPDATE`;
  if (!p || p.estado === "rechazada") return null;
  if (p.factura_id) throw new ErrorTrabajo(`Ya se facturó desde la cotización n.º ${p.numero}.`);
  if (p.acuerdo_id) throw new ErrorTrabajo(`La cotización n.º ${p.numero} se convirtió en iguala: no se factura aparte.`);
  if (p.rebaja && s.precio === null) throw new ErrorTrabajo(`La cotización n.º ${p.numero} tiene descuento: conviértela en factura desde Propuestas, o márcala rechazada allí.`);
  return s.propuesta_id;
}

// La factura tal como va a quedar, sin guardar nada.
export async function previaDeVenta(tx: Tx, en: En, d: DatosVenta) {
  const s = await trabajoDe(tx, en, d);
  await sePuedeFacturar(tx, en, d, s);
  const a = await armarVenta(tx, en, d, s);
  const r = await restarAnticipo(tx, [d.solicitudId, s.propuesta_id], [a.linea]);
  const t = totales(await calcularLineas(tx, d.hoy, r.lineas));
  return {
    anticipo: r.anticipo ? { ncf: r.anticipo.ncf, monto: r.anticipo.neto } : null,
    pactado: a.pactado, abonos: await abonosSinAplicar(tx, d.solicitudId),
    clienteId: a.cliente.id, cliente: a.cliente.nombre, rnc: a.cliente.rnc, tipo: a.tipo, vence: a.vence, descripcion: a.linea.descripcion,
    precio: a.linea.precio, descuento: a.linea.descuento!, ...t,
  };
}

// «Generar la factura»: el borrador ligado al trabajo. Emitirlo y aplicar el abono lo hace quien llama, según sus permisos.
export async function generarFactura(tx: Tx, en: En, d: DatosVenta): Promise<{ facturaId: string; clienteId: string; descuentoPendiente: boolean }> {
  const s = await trabajoDe(tx, en, d);
  const cotizacion = await sePuedeFacturar(tx, en, d, s);
  const a = await armarVenta(tx, en, d, s);
  const r = await restarAnticipo(tx, [d.solicitudId, s.propuesta_id], [a.linea]);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: a.cliente.id, tipo: a.tipo, fecha: d.hoy, vence: a.vence, moneda: "DOP", tasa: 10000n,
    notas: `Trabajo: ${s.descripcion}`.slice(0, 500), tipoIngreso: a.cliente.tipo_ingreso, cargoAppPct: a.cargo, lineas: r.lineas,
    autorizaDescuento: d.autoriza, motivoDescuento: d.venta.motivo || (a.pactado ? PACTADO : ""),
  });
  await ligarAnticipo(tx, facturaId, r.anticipo);
  if (cotizacion) await tx`UPDATE propuestas SET factura_id = ${facturaId}, estado = 'aceptada' WHERE id = ${cotizacion}`;
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET factura_id = ${facturaId}, facturado_en = now(), cobro = 'aparte', precio = ${deCentavos(a.linea.precio - a.linea.descuento!)},
                                  servicio_id = ${a.servicio?.id ?? s.servicio_id}, servicio = ${s.servicio ?? a.servicio?.nombre.slice(0, 200) ?? null}
            WHERE id = ${d.solicitudId}`;
  return { facturaId, clienteId: a.cliente.id, descuentoPendiente: a.linea.descuento! > 0n && !d.autoriza };
}

// Por qué la factura recién generada se quedó en borrador.
export const EN_BORRADOR = {
  descuento: "espera que autoricen el descuento",
  ecf: "se emite como factura electrónica y se registra con su e-NCF",
  aprobacion: "espera la aprobación",
  permiso: "la emite quien tenga el permiso",
} as const;
export type EnBorrador = keyof typeof EN_BORRADOR;

export type Abono = { monto: bigint; forma: string; cuentaId: string | null; referencia: string | null; voucher: Voucher | null };

// Generar, emitir (si quien lo hace puede) y aplicar el abono con su comprobante, todo o nada: con abono la factura tiene que quedar emitida.
export async function generarYCobrar(tx: Tx, en: En, d: DatosVenta & { puedeEmitir: boolean; pideAprobacion: boolean; abono: Abono | null; abonoComoAnticipo?: boolean }):
  Promise<{ facturaId: string; enBorrador: EnBorrador | null; recibo: number | null }> {
  const abono = d.abono && d.abono.monto > 0n ? d.abono : null;
  if (abono) revisarVoucher(abono.voucher);
  const f = await generarFactura(tx, en, d);
  await en(d.propiaId);
  const [{ tipo_ncf: tipo, total }] = await tx<{ tipo_ncf: string; total: string }[]>`SELECT tipo_ncf, total::text FROM facturas WHERE id = ${f.facturaId}`;
  const enBorrador: EnBorrador | null = f.descuentoPendiente ? "descuento"
    : tocaEcf(await emisorEcf(tx, d.propiaId), d.hoy, tipo) ? "ecf"
    : d.pideAprobacion ? "aprobacion"
    : !d.puedeEmitir ? "permiso" : null;
  if (abono && enBorrador && !d.abonoComoAnticipo) throw new ErrorTrabajo(`La factura quedaría en borrador (${EN_BORRADOR[enBorrador]}): quita el abono y anótalo cuando esté emitida.`);
  const falta = aCentavos(total) - (await abonosSinAplicar(tx, d.solicitudId));
  if (abono && abono.monto > falta) throw new ErrorTrabajo(`El abono no puede pasar de lo que falta (RD$${verMonto(deCentavos(falta > 0n ? falta : 0n))}).`);
  if (enBorrador === "aprobacion") {
    await solicitarAprobacion(tx, { empresaId: d.propiaId, usuarioId: d.usuarioId, tipo: "factura", referenciaId: f.facturaId, ...(await tituloDe(tx, "factura", f.facturaId)) });
  }
  if (enBorrador) {
    // Al crear el trabajo (correcciones del 12-dic) el abono no se pierde: entra como anticipo y rebaja la factura cuando se emita.
    if (abono) await abonarTrabajo(tx, en, { ...d, abono });
    return { facturaId: f.facturaId, enBorrador, recibo: null };
  }
  await emitir(tx, { empresaId: d.propiaId, usuarioId: d.usuarioId, facturaId: f.facturaId });
  await aplicarAbonos(tx, en, d, f.facturaId);
  if (!abono) return { facturaId: f.facturaId, enBorrador: null, recibo: null };
  const { numero } = await registrarPagoConVoucher(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: f.clienteId, facturaIds: [f.facturaId], fecha: d.hoy, forma: abono.forma,
    recibido: abono.monto, retenciones: [], cuentaDestinoId: abono.cuentaId, referencia: abono.referencia, voucher: abono.voucher,
  });
  return { facturaId: f.facturaId, enBorrador: null, recibo: numero };
}

// ───── Abonos antes de facturar (correcciones del 12-dic) ─────
// Lo que el cliente va pagando mientras el trabajo avanza entra como anticipo ligado al trabajo, con su comprobante, y rebaja la factura
// al emitirla. Corren con la empresa propia activa.
export async function abonosSinAplicar(tx: Tx, solicitudId: string): Promise<bigint> {
  const [r] = await tx<{ saldo: string }[]>`
    SELECT COALESCE(sum(a.monto - COALESCE((SELECT sum(c.recibido) FROM cobros c WHERE c.anticipo_id = a.id AND NOT c.anulado), 0)), 0)::text AS saldo
      FROM anticipos a WHERE a.solicitud_id = ${solicitudId} AND NOT a.anulado`;
  return aCentavos(r.saldo);
}

export async function abonarTrabajo(tx: Tx, en: En, d: DatosFactura & { abono: Abono }): Promise<number> {
  const s = await trabajoDe(tx, en, d);
  if (s.estado === "descartada" || s.estado === "cancelada") throw new ErrorTrabajo("Un trabajo descartado o cancelado no recibe abonos.");
  if (s.cobro === "iguala") throw new ErrorTrabajo("Está incluido en la iguala: márcalo «Se cobra aparte» para recibir abonos.");
  const tipo = revisarVoucher(d.abono.voucher);
  await en(d.propiaId);
  const [cliente] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
  if (!cliente) throw new ErrorTrabajo("Este cliente todavía no está en la facturación de la empresa propia.");
  if (s.factura_id && (await tx`SELECT 1 FROM facturas WHERE id = ${s.factura_id} AND estado = 'emitida' AND NOT anulada`).length) {
    throw new ErrorTrabajo("Ya tiene factura emitida: registra el pago sobre la factura.");
  }
  const { id, numero } = await registrarAnticipo(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: cliente.id, fecha: d.hoy, monto: d.abono.monto, cuentaDestinoId: d.abono.cuentaId ?? "00000000-0000-0000-0000-000000000000",
    formaPago: d.abono.forma, referencia: d.abono.referencia, notas: `Abono de: ${s.descripcion}`.slice(0, 500), propuestaId: null, solicitudId: d.solicitudId,
  });
  const v = d.abono.voucher!;
  await tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, descripcion, subido_por)
    VALUES (${d.propiaId}, 'anticipo', ${id}, ${nombreSeguro(v.nombre)}, ${tipo}, ${v.bytes.length}, ${huella(v.bytes)}, ${Buffer.from(v.bytes)},
            'Voucher del abono', ${d.usuarioId})`;
  return numero;
}

// Pasa a la factura emitida lo que quede de los abonos del trabajo. Devuelve lo aplicado.
export async function aplicarAbonos(tx: Tx, en: En, d: DatosFactura, facturaId: string): Promise<bigint> {
  await en(d.propiaId);
  const [f] = await tx<{ saldo: string }[]>`SELECT saldo::text FROM saldos_factura WHERE factura_id = ${facturaId}`;
  let falta = f ? aCentavos(f.saldo) : 0n, aplicado = 0n;
  const abonos = await tx<{ id: string; saldo: string }[]>`
    SELECT a.id, (a.monto - COALESCE((SELECT sum(c.recibido) FROM cobros c WHERE c.anticipo_id = a.id AND NOT c.anulado), 0))::text AS saldo
      FROM anticipos a WHERE a.solicitud_id = ${d.solicitudId} AND NOT a.anulado ORDER BY a.fecha, a.numero`;
  for (const a of abonos) {
    const monto = aCentavos(a.saldo) < falta ? aCentavos(a.saldo) : falta;
    if (monto <= 0n) continue;
    await aplicarAnticipo(tx, { empresaId: d.propiaId, usuarioId: d.usuarioId, anticipoId: a.id, facturaId, monto, fecha: d.hoy });
    falta -= monto;
    aplicado += monto;
  }
  return aplicado;
}

// Cómo va el cobro de un trabajo: para la pantalla del trabajo y la del trámite.
export async function datosDeCobro(tx: Tx, en: En, d: { empresaId: string; propiaId: string; solicitudId: string; hoy?: string }) {
  await en(d.empresaId);
  const [s] = await tx<(Trabajo & { propuesta_numero: number | null })[]>`
    SELECT estado, servicio_id, servicio, descripcion, precio::text, factura_id, propuesta_id, propuesta_numero, cobro FROM solicitudes WHERE id = ${d.solicitudId}`;
  if (!s) return null;
  await en(d.propiaId);
  const [cliente] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
  const [propuesta] = s.propuesta_id ? await tx<{ estado: string; factura_id: string | null; acuerdo_id: string | null }[]>`
    SELECT estado, factura_id, acuerdo_id FROM propuestas WHERE id = ${s.propuesta_id}` : [];
  // Si la factura salió de la cotización, también es la de este trabajo.
  const facturaId = s.factura_id ?? propuesta?.factura_id ?? null;
  const [factura] = facturaId ? await tx<{ estado: string; ncf: string | null; total: string; saldo: string | null; anulada: boolean; descuento_estado: string | null }[]>`
    SELECT f.estado, f.ncf, f.total::text, s.saldo::text, f.anulada, f.descuento_estado
      FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id WHERE f.id = ${facturaId}` : [];
  const pagos = factura ? await tx<{ numero: number; fecha: string; monto: string }[]>`
    SELECT c.numero, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, a.monto::text
      FROM aplicaciones_cobro a JOIN cobros c ON c.id = a.cobro_id WHERE a.factura_id = ${facturaId} AND NOT c.anulado ORDER BY c.fecha, c.numero` : [];
  const abonos = await tx<{ numero: number; fecha: string; monto: string }[]>`
    SELECT numero, to_char(fecha, 'YYYY-MM-DD') AS fecha, monto::text FROM anticipos WHERE solicitud_id = ${d.solicitudId} AND NOT anulado ORDER BY fecha, numero`;
  const catalogo = cliente && s.servicio_id && d.hoy ? await precioDeCatalogo(tx, { servicioId: s.servicio_id, clienteId: cliente.id, hoy: d.hoy }) : 0n;
  const anticipo = await facturaDeAnticipo(tx, [d.solicitudId, s.propuesta_id]);
  return {
    anticipo, abonos, sinAplicar: await abonosSinAplicar(tx, d.solicitudId), catalogo,
    trabajo: { ...s, factura_id: facturaId }, clienteId: cliente?.id ?? null, iguala: cliente ? await tieneIguala(tx, cliente.id) : false,
    factura: factura ?? null, pagos, propuesta: propuesta ?? null,
  };
}

// «Facturar el anticipo» desde el trabajo (entrega 11). Con cotización aceptada sale de ella; si no, del servicio y precio del trabajo.
export async function facturarAnticipoDeTrabajo(tx: Tx, en: En, d: DatosFactura & { pct: string }): Promise<string> {
  const s = await trabajoDe(tx, en, d);
  if (s.estado === "descartada" || s.estado === "cancelada") throw new ErrorTrabajo("Un trabajo descartado o cancelado no se factura.");
  if (s.cobro === "iguala") throw new ErrorTrabajo("Está incluido en la iguala: no lleva anticipo.");
  if (s.factura_id && (await sigueLaFactura(tx, en, d.propiaId, s.factura_id))) throw new ErrorTrabajo("Este trabajo ya tiene factura.");
  await en(d.propiaId);
  if (s.propuesta_id) {
    const [pr] = await tx<{ estado: string }[]>`SELECT estado FROM propuestas WHERE id = ${s.propuesta_id}`;
    if (pr && pr.estado !== "rechazada") {
      if (pr.estado !== "aceptada") throw new ErrorTrabajo("Primero marca la cotización como aprobada.");
      return facturarAnticipoDePropuesta(tx, { empresaId: d.propiaId, usuarioId: d.usuarioId, propuestaId: s.propuesta_id, fecha: d.hoy });
    }
  }
  const a = await armarVenta(tx, en, { ...d, autoriza: true, venta: { servicioId: s.servicio_id, precio: "", descuento: "", motivo: "", sinItbis: false } }, s);
  const facturaId = await crearFacturaAnticipo(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: a.cliente.id, tipo: a.tipo, fecha: d.hoy, vence: a.vence, moneda: "DOP", tasa: 10000n,
    notas: `Anticipo del trabajo: ${s.descripcion}`.slice(0, 500), tipoIngreso: a.cliente.tipo_ingreso, cargoAppPct: a.cargo,
    lineas: [a.linea], clave: d.solicitudId, pct: d.pct,
  });
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET cobro = 'aparte' WHERE id = ${d.solicitudId}`;
  return facturaId;
}

// Lo que pasó con la factura al marcar el trabajo entregado, en palabras para quien lo entregó.
export const AL_ENTREGAR = {
  creada: "La factura quedó en borrador en Contabilidad: revísala y emítela.",
  ya: "Este trabajo ya tenía su factura.",
  propuesta_facturada: "Ya se facturó desde su propuesta: no se creó otra.",
  propuesta: "Viene de una propuesta: conviértela en factura desde Propuestas, para que salga al precio cotizado.",
  iguala: "El cliente tiene iguala, así que no se creó sola (puede ir incluido). Si se cobra aparte, márcalo y pulsa «Generar la factura».",
  incluido: "Va incluido en la iguala: no se factura aparte.",
  precio: "No se creó la factura porque falta el precio: pulsa «Generar la factura» y escríbelo.",
  cliente: "No se creó la factura: el cliente todavía no está en la facturación de la empresa propia.",
  error: "El trabajo quedó entregado, pero la factura no se pudo crear. Inténtalo con «Generar la factura».",
} as const;
export type AlEntregar = keyof typeof AL_ENTREGAR;

// 6a: al enviar la entrega de un trámite, su solicitud queda entregada (lo hace la base); aquí se sabe cuál es para su factura.
export const solicitudEntregada = async (tx: Tx, tramiteId: string): Promise<string | null> =>
  (await tx<{ id: string }[]>`SELECT s.id FROM tramites t JOIN solicitudes s ON s.id = t.solicitud_id WHERE t.id = ${tramiteId} AND s.estado = 'entregada'`)[0]?.id ?? null;

// Sola, al entregar. Ante cualquier duda de que ya esté cobrado (iguala o propuesta) no crea nada y dice qué hacer.
// Marcado «aparte», la iguala del cliente no la detiene.
export async function facturarAlEntregar(tx: Tx, en: En, d: DatosFactura): Promise<AlEntregar> {
  const s = await trabajoDe(tx, en, d);
  if (s.estado !== "entregada") throw new ErrorTrabajo("El trabajo no está entregado.");
  if (s.factura_id && (await sigueLaFactura(tx, en, d.propiaId, s.factura_id))) return "ya";
  if (s.cobro === "iguala") return "incluido";
  if (s.propuesta_id) {
    await en(d.propiaId);
    const [pr] = await tx<{ factura_id: string | null; acuerdo_id: string | null }[]>`SELECT factura_id, acuerdo_id FROM propuestas WHERE id = ${s.propuesta_id}`;
    if (pr?.factura_id) {
      await en(d.empresaId);
      await tx`UPDATE solicitudes SET factura_id = ${pr.factura_id}, facturado_en = now() WHERE id = ${d.solicitudId}`;
      return "propuesta_facturada";
    }
    if (pr) return pr.acuerdo_id ? "iguala" : "propuesta";
  }
  const p = await precioDelTrabajo(tx, en, d, s);
  if (!p) return "cliente";
  await en(d.propiaId);
  if (s.cobro !== "aparte" && (await tieneIguala(tx, p.cliente.id))) return "iguala";
  if (aCentavos(p.base) <= 0n) return "precio";
  await crearBorrador(tx, en, d, s, p);
  return "creada";
}
