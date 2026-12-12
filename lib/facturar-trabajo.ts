import { solicitarAprobacion, tituloDe } from "./aprobaciones.ts";
import { cargoDelCliente, conCargo } from "./cargo-aplicacion.ts";
import { permitirSuspendido, type Tx } from "./db.ts";
import { leerDescuento, precioDeCatalogo } from "./descuentos.ts";
import { aCentavos, deCentavos, leerMonto, verMonto } from "./montos.ts";
import { registrarPagoConVoucher, revisarVoucher, type Voucher } from "./pago-voucher.ts";
import { precioPara, preciosVigentes } from "./precios.ts";
import { ErrorTrabajo } from "./trabajos.ts";
import { calcularLineas, emisorEcf, emitir, guardarBorradorFactura, tocaEcf, totales, type LineaEntrada, type TipoFactura } from "./ventas.ts";

// La factura de un trabajo (la solicitud de un cliente) vive en la empresa propia. Se genera desde el trabajo, viéndola antes (reconstrucción
// 3d), o sola en borrador cuando el trabajo se marca entregado. Un trabajo «incluido en la iguala» no se factura. Todo corre en una transacción de dos empresas (conEmpresas): `en` cambia la empresa activa.

type En = (empresaId: string) => Promise<unknown>;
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
  const precio = cargo ? deCentavos(conCargo(aCentavos(base), cargo)) : base;
  const vence = new Date(Date.parse(`${d.hoy}T00:00:00Z`) + c.dias_credito * 86400000).toISOString().slice(0, 10);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: c.id, tipo: c.ncf_predeterminado ?? (c.rnc ? "B01" : "B02"), fecha: d.hoy, vence,
    moneda: "DOP", tasa: 10000n, notas: `Trabajo: ${s.descripcion}`.slice(0, 500), tipoIngreso: c.tipo_ingreso, cargoAppPct: cargo,
    lineas: [{ servicioId: sv?.id ?? null, cantidad: 10000n, precio: aCentavos(precio), unidadId: sv?.unidad_id ?? null,
      impuestoIds: [impuestoId, ...(sv?.impuesto_adicional_id ? [sv.impuesto_adicional_id] : [])], descripcion: sv?.nombre ?? s.servicio ?? s.descripcion.slice(0, 200) }],
  });
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET factura_id = ${facturaId}, facturado_en = now(), precio = COALESCE(precio, ${precio}) WHERE id = ${d.solicitudId}`;
  return facturaId;
}

// Solo cuenta la iguala de un cliente que sigue como fijo: al esporádico o por trabajo se le factura cada trabajo.
export async function tieneIguala(tx: Tx, clienteId: string): Promise<boolean> {
  return (await tx`SELECT 1 FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
                    WHERE a.cliente_id = ${clienteId} AND a.activo AND NOT COALESCE(c.tipo_cliente IN ('esporadico', 'por_trabajo'), false)`).length > 0;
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
export type Venta = { servicioId: string | null; precio: string; descuento: string; motivo: string; sinItbis: boolean };
type DatosVenta = DatosFactura & { venta: Venta; autoriza: boolean };

// Los mismos nombres de campo en la dirección (para verla) y en el formulario (para generarla).
export const leerVenta = (c: Record<string, string | undefined>): Venta => ({
  servicioId: /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(c.servicio ?? "") ? c.servicio! : null,
  precio: String(c.precio ?? "").trim(), descuento: String(c.descuento ?? "").trim(), motivo: String(c.motivo ?? "").trim(), sinItbis: c.sin_itbis === "1",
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
  // El precio es el del catálogo; solo se escribe cuando el catálogo no lo tiene.
  const catalogo = sv ? await precioDeCatalogo(tx, { servicioId: sv.id, clienteId: cliente.id, hoy: d.hoy }) : 0n;
  let precio = catalogo;
  const escrito = v.precio.trim() ? leerMonto(v.precio.replace(/^RD\$/i, "").trim()) : null;
  if (v.precio.trim() && escrito === null) throw new ErrorTrabajo("El precio no es un número válido.");
  if (catalogo > 0n) {
    if (escrito !== null && aCentavos(escrito) !== catalogo) {
      throw new ErrorTrabajo(`El precio es el del catálogo (RD$${verMonto(deCentavos(catalogo))}). Para cobrar menos, pon un descuento.`);
    }
  } else {
    precio = aCentavos(escrito ?? s.precio ?? "0");
    if (precio <= 0n) throw new ErrorTrabajo("Escribe el precio: este trabajo no tiene precio en el catálogo.");
  }
  const descuento = leerDescuento(v.descuento, precio);
  if (descuento === null) throw new ErrorTrabajo("El descuento es un monto o un porcentaje, y no puede pasar del precio.");
  const [impuesto] = v.sinItbis
    ? await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'exento' AND activo ORDER BY nombre LIMIT 1`
    : sv?.impuesto_id ? [{ id: sv.impuesto_id }] : await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'itbis' AND activo ORDER BY tasa DESC LIMIT 1`;
  if (!impuesto) throw new ErrorTrabajo(v.sinItbis ? "La empresa propia no tiene configurado el Exento." : "La empresa propia no tiene configurado el ITBIS.");
  const linea: LineaEntrada = {
    servicioId: sv?.id ?? null, descripcion: sv?.nombre ?? s.servicio ?? s.descripcion.slice(0, 200), cantidad: 10000n, precio, descuento,
    unidadId: sv?.unidad_id ?? null, impuestoIds: [impuesto.id, ...(sv?.impuesto_adicional_id ? [sv.impuesto_adicional_id] : [])],
  };
  return {
    cliente, linea, servicio: sv as Servicio | undefined, cargo: catalogo > 0n ? await cargoDelCliente(tx, cliente.id) : null,
    tipo: cliente.ncf_predeterminado ?? (cliente.rnc ? ("B01" as const) : ("B02" as const)),
    vence: new Date(Date.parse(`${d.hoy}T00:00:00Z`) + cliente.dias_credito * 86400000).toISOString().slice(0, 10),
  };
}

// Que el trabajo se pueda facturar: lo revisan la vista previa y el momento de generarla. Devuelve la cotización que quedará facturada.
async function sePuedeFacturar(tx: Tx, en: En, d: DatosFactura, s: Trabajo): Promise<string | null> {
  if (s.estado === "descartada") throw new ErrorTrabajo("Un trabajo descartado no se factura.");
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
  if (p.rebaja) throw new ErrorTrabajo(`La cotización n.º ${p.numero} tiene descuento: conviértela en factura desde Propuestas, o márcala rechazada allí.`);
  return s.propuesta_id;
}

// La factura tal como va a quedar, sin guardar nada.
export async function previaDeVenta(tx: Tx, en: En, d: DatosVenta) {
  const s = await trabajoDe(tx, en, d);
  await sePuedeFacturar(tx, en, d, s);
  const a = await armarVenta(tx, en, d, s);
  const t = totales(await calcularLineas(tx, d.hoy, [a.linea]));
  return {
    clienteId: a.cliente.id, cliente: a.cliente.nombre, rnc: a.cliente.rnc, tipo: a.tipo, vence: a.vence, descripcion: a.linea.descripcion,
    precio: a.linea.precio, descuento: a.linea.descuento!, ...t,
  };
}

// «Generar la factura»: el borrador ligado al trabajo. Emitirlo y aplicar el abono lo hace quien llama, según sus permisos.
export async function generarFactura(tx: Tx, en: En, d: DatosVenta): Promise<{ facturaId: string; clienteId: string; descuentoPendiente: boolean }> {
  const s = await trabajoDe(tx, en, d);
  const cotizacion = await sePuedeFacturar(tx, en, d, s);
  const a = await armarVenta(tx, en, d, s);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: a.cliente.id, tipo: a.tipo, fecha: d.hoy, vence: a.vence, moneda: "DOP", tasa: 10000n,
    notas: `Trabajo: ${s.descripcion}`.slice(0, 500), tipoIngreso: a.cliente.tipo_ingreso, cargoAppPct: a.cargo, lineas: [a.linea],
    autorizaDescuento: d.autoriza, motivoDescuento: d.venta.motivo,
  });
  if (cotizacion) await tx`UPDATE propuestas SET factura_id = ${facturaId}, estado = 'aceptada' WHERE id = ${cotizacion}`;
  await en(d.empresaId);
  await tx`UPDATE solicitudes SET factura_id = ${facturaId}, facturado_en = now(), cobro = 'aparte', precio = ${deCentavos(a.linea.precio)},
                                  servicio_id = ${a.servicio?.id ?? s.servicio_id}, servicio = ${a.servicio?.nombre.slice(0, 200) ?? s.servicio}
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
export async function generarYCobrar(tx: Tx, en: En, d: DatosVenta & { puedeEmitir: boolean; pideAprobacion: boolean; abono: Abono | null }):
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
  if (abono && enBorrador) throw new ErrorTrabajo(`La factura quedaría en borrador (${EN_BORRADOR[enBorrador]}): quita el abono y anótalo cuando esté emitida.`);
  if (abono && abono.monto > aCentavos(total)) throw new ErrorTrabajo(`El abono no puede pasar del total (RD$${verMonto(total)}).`);
  if (enBorrador === "aprobacion") {
    await solicitarAprobacion(tx, { empresaId: d.propiaId, usuarioId: d.usuarioId, tipo: "factura", referenciaId: f.facturaId, ...(await tituloDe(tx, "factura", f.facturaId)) });
  }
  if (enBorrador) return { facturaId: f.facturaId, enBorrador, recibo: null };
  await emitir(tx, { empresaId: d.propiaId, usuarioId: d.usuarioId, facturaId: f.facturaId });
  if (!abono) return { facturaId: f.facturaId, enBorrador: null, recibo: null };
  const { numero } = await registrarPagoConVoucher(tx, {
    empresaId: d.propiaId, usuarioId: d.usuarioId, clienteId: f.clienteId, facturaIds: [f.facturaId], fecha: d.hoy, forma: abono.forma,
    recibido: abono.monto, retenciones: [], cuentaDestinoId: abono.cuentaId, referencia: abono.referencia, voucher: abono.voucher,
  });
  return { facturaId: f.facturaId, enBorrador: null, recibo: numero };
}

// Cómo va el cobro de un trabajo: para la pantalla del trabajo y la del trámite.
export async function datosDeCobro(tx: Tx, en: En, d: { empresaId: string; propiaId: string; solicitudId: string }) {
  await en(d.empresaId);
  const [s] = await tx<(Trabajo & { propuesta_numero: number | null })[]>`
    SELECT estado, servicio_id, servicio, descripcion, precio::text, factura_id, propuesta_id, propuesta_numero, cobro FROM solicitudes WHERE id = ${d.solicitudId}`;
  if (!s) return null;
  await en(d.propiaId);
  const [cliente] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${d.empresaId}`;
  const [factura] = s.factura_id ? await tx<{ estado: string; ncf: string | null; total: string; saldo: string | null; anulada: boolean; descuento_estado: string | null }[]>`
    SELECT f.estado, f.ncf, f.total::text, s.saldo::text, f.anulada, f.descuento_estado
      FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id WHERE f.id = ${s.factura_id}` : [];
  const pagos = factura ? await tx<{ numero: number; fecha: string; monto: string }[]>`
    SELECT c.numero, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, a.monto::text
      FROM aplicaciones_cobro a JOIN cobros c ON c.id = a.cobro_id WHERE a.factura_id = ${s.factura_id} AND NOT c.anulado ORDER BY c.fecha, c.numero` : [];
  const [propuesta] = s.propuesta_id ? await tx<{ estado: string; factura_id: string | null; acuerdo_id: string | null }[]>`
    SELECT estado, factura_id, acuerdo_id FROM propuestas WHERE id = ${s.propuesta_id}` : [];
  return {
    trabajo: s, clienteId: cliente?.id ?? null, iguala: cliente ? await tieneIguala(tx, cliente.id) : false,
    factura: factura ?? null, pagos, propuesta: propuesta ?? null,
  };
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
