// Reconstrucción, entrega 3d: facturar desde la solicitud o el trámite. Incluido en la iguala o aparte, la factura se ve antes de generarla,
// el precio es el del catálogo, el abono entra con su comprobante y una cotización no se factura dos veces. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { conEmpresas, db } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { abonarTrabajo, datosDeCobro, facturarAlEntregar, fijarPrecio, generarFactura, generarYCobrar, leerVenta, marcarCobro, previaDeVenta, solicitudDeTramite } from "../lib/facturar-trabajo.ts";
import { cambiarSolicitud } from "../lib/formularios.ts";
import { cambiarFecha } from "../lib/novedades.ts";
import { encargarSolicitud } from "../lib/tipos-solicitud.ts";
import { crearTramiteNuevo } from "../lib/tramites.ts";
import { deshacerEnvio, registrarEnvio } from "../lib/mensajes-db.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };

test("lo que se escoge se lee igual de la dirección y del formulario", () => {
  const servicio = "11111111-2222-3333-4444-555555555555";
  assert.deepEqual(leerVenta({ servicio, precio: " 100 ", descuento: "10%", motivo: "x", sin_itbis: "1" }), { servicioId: servicio, precio: "100", descuento: "10%", motivo: "x", sinItbis: true });
  assert.deepEqual(leerVenta({ servicio: "otro" }), { servicioId: null, precio: "", descuento: "", motivo: "", sinItbis: false });
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
const hoy = "2026-12-07";
const foto = { nombre: "voucher.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) };
let ana, firma, propia, servicio, sinPrecio, caja;

const en = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const cliente = (nombre) => crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre })) });
const trabajo = async (empresaId, extra = {}) => (await en(empresaId, (tx) => tx`
  INSERT INTO solicitudes (empresa_id, origen, tipo, servicio_id, descripcion, propuesta_id, creado_por)
  VALUES (${empresaId}, 'llamada', 'servicio', ${servicio}, 'Acta de asamblea', ${extra.propuesta ?? null}, ${ana}) RETURNING id`))[0].id;
const base = (empresaId, solicitudId) => ({ empresaId, propiaId: propia, solicitudId, usuarioId: ana, hoy });
const venta = (extra = {}) => ({ servicioId: servicio, precio: "", descuento: "", motivo: "", sinItbis: false, ...extra });
const ver = (empresaId, s, extra = {}, autoriza = false) => conEmpresas((tx, cambia) => previaDeVenta(tx, cambia, { ...base(empresaId, s), venta: venta(extra), autoriza }));
const generar = (empresaId, s, extra = {}) => conEmpresas((tx, cambia) => generarYCobrar(tx, cambia, {
  ...base(empresaId, s), autoriza: false, puedeEmitir: true, pideAprobacion: false, abono: null, ...extra, venta: venta(extra.venta),
}));
const facturasDe = (empresaId) => en(propia, (tx) => tx`
  SELECT f.id, f.estado, f.total::text FROM facturas f JOIN clientes c ON c.id = f.cliente_id WHERE c.empresa_vinculada_id = ${empresaId}`);
const clienteDeFacturacion = async (empresaId) => (await en(propia, (tx) => tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${empresaId}`))[0].id;
const abono = (monto, voucher = foto) => ({ monto, forma: "transferencia", cuentaId: caja, referencia: null, voucher });

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-cobro-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma cobro ${marca}`, rnc: null, usuarioId: ana }));
  propia = await cliente("Empire Cobro SRL");
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(propia, async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Acta de asamblea', 1000, ${itbis}) RETURNING id`;
    [{ id: sinPrecio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Trabajo especial', 0, ${itbis}) RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${propia}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("la factura se ve antes de generarla: precio del catálogo, con o sin ITBIS y el descuento aparte", conBase, async () => {
  const id = await cliente("Cliente Vista SRL");
  const s = await trabajo(id);
  const v = await ver(id, s);
  assert.deepEqual([v.cliente, v.tipo, v.precio, v.itbis, v.total], ["Cliente Vista SRL", "SC", 100000n, 18000n, 118000n], "sin escoger nada no lleva comprobante fiscal");
  assert.equal((await ver(id, s, { fiscal: true })).tipo, "B02", "con valor fiscal, consumo si no tiene RNC");
  assert.equal((await ver(id, s, { sinItbis: true })).total, 100000n);
  const rebajada = await ver(id, s, { descuento: "10%" });
  assert.deepEqual([rebajada.descuento, rebajada.total], [10000n, 106200n]);
  const menos = await ver(id, s, { precio: "900" });
  assert.deepEqual([menos.precio, menos.descuento, menos.pactado], [100000n, 10000n, true]);
  const mas = await ver(id, s, { precio: "1,500" });
  assert.deepEqual([mas.precio, mas.descuento], [150000n, 0n]);
  await assert.rejects(ver(id, s, { servicioId: sinPrecio }), /Escribe el precio/);
  assert.equal((await ver(id, s, { servicioId: sinPrecio, precio: "2,000" })).total, 236000n);
  await assert.rejects(ver(id, s, { servicioId: null }), /Elige el servicio/);
  assert.equal((await facturasDe(id)).length, 0, "ver no guarda nada");
});

test("incluido en la iguala no se factura; solo se puede decir si la tiene; «aparte» la factura aunque la tenga", conBase, async () => {
  const sin = await cliente("Cliente Sin Iguala SRL");
  await assert.rejects(conEmpresas(async (tx, cambia) => marcarCobro(tx, cambia, base(sin, await trabajo(sin)), "iguala")), /no tiene una iguala activa/);

  const id = await cliente("Cliente Con Iguala SRL");
  const c = await clienteDeFacturacion(id);
  await en(propia, (tx) => tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion) VALUES (${propia}, ${c}, 'normal', ${servicio}, 5000, '2026-12-01', 28)`);
  const incluido = await trabajo(id);
  const marcar = (s, cobro) => conEmpresas((tx, cambia) => marcarCobro(tx, cambia, base(id, s), cobro));
  const entregar = async (s) => {
    await en(id, (tx) => cambiarSolicitud(tx, s, "entregada"));
    return conEmpresas((tx, cambia) => facturarAlEntregar(tx, cambia, base(id, s)));
  };
  await marcar(incluido, "iguala");
  await assert.rejects(generar(id, incluido), /incluido en la iguala/);
  assert.equal(await entregar(incluido), "incluido");
  const aparte = await trabajo(id);
  await marcar(aparte, "aparte");
  assert.equal(await entregar(aparte), "creada");
  assert.equal((await facturasDe(id)).length, 1);
});

test("generar emite y el abono entra con su comprobante; el trabajo queda ligado y con su saldo", conBase, async () => {
  const id = await cliente("Cliente Abono SRL");
  const s = await trabajo(id);
  await assert.rejects(generar(id, s, { abono: abono(50000n, null) }), /Sube el voucher/);
  await assert.rejects(generar(id, s, { abono: abono(200000n) }), /no puede pasar de lo que falta/);
  assert.equal((await facturasDe(id)).length, 0, "si algo falla no queda nada a medias");

  const r = await generar(id, s, { abono: abono(50000n) });
  assert.equal(r.enBorrador, null);
  assert.ok(r.recibo >= 1);
  const d = await conEmpresas((tx, cambia) => datosDeCobro(tx, cambia, { empresaId: id, propiaId: propia, solicitudId: s }));
  assert.deepEqual([d.trabajo.cobro, d.factura.estado, d.factura.total, d.factura.saldo, d.pagos.map((p) => p.monto)],
    ["aparte", "emitida", "1180.00", "680.00", ["500.00"]]);
  const [doc] = await en(propia, (tx) => tx`SELECT count(*)::int AS n FROM documentos d JOIN cobros c ON c.id = d.entidad_id WHERE d.entidad = 'cobro' AND c.numero = ${r.recibo}`);
  assert.equal(doc.n, 1);
  await assert.rejects(generar(id, s), /ya tiene factura/);
  await assert.rejects(ver(id, s), /ya tiene factura/, "tampoco se muestra otra vez");
});

test("sin permiso, con descuento sin autorizar o con aprobación queda en borrador, y entonces no admite abono", conBase, async () => {
  const id = await cliente("Cliente Borrador SRL");
  const s1 = await trabajo(id);
  await assert.rejects(generar(id, s1, { puedeEmitir: false, abono: abono(1000n) }), /quedaría en borrador \(la emite quien tenga el permiso\)/);
  assert.equal((await generar(id, s1, { puedeEmitir: false })).enBorrador, "permiso");
  assert.equal((await generar(id, await trabajo(id), { venta: { descuento: "100", motivo: "Cliente de años" } })).enBorrador, "descuento");
  assert.equal((await generar(id, await trabajo(id), { puedeEmitir: false, pideAprobacion: true })).enBorrador, "aprobacion");
  assert.deepEqual((await facturasDe(id)).map((f) => f.estado), ["borrador", "borrador", "borrador"]);
});

test("sin comprobante fiscal: se emite sin rango de NCF, con su número interno", conBase, async () => {
  const id = await cliente("Cliente Al Contado SRL");
  const r = await generar(id, await trabajo(id));
  const [f] = await en(propia, (tx) => tx`SELECT estado, tipo_ncf, ncf, ncf_vence FROM facturas WHERE id = ${r.facturaId}`);
  assert.deepEqual([r.enBorrador, f.estado, f.tipo_ncf, /^SC\d{8}$/.test(f.ncf), f.ncf_vence], [null, "emitida", "SC", true, null]);
  const otra = await generar(id, await trabajo(id));
  const [g] = await en(propia, (tx) => tx`SELECT ncf FROM facturas WHERE id = ${otra.facturaId}`);
  assert.equal(Number(g.ncf.slice(2)), Number(f.ncf.slice(2)) + 1, "la numeración interna sigue corrida");
});

test("la cotización no se factura dos veces ni se pierde su descuento", conBase, async () => {
  const id = await cliente("Cliente Cotizado SRL");
  const c = await clienteDeFacturacion(id);
  const [{ id: itbis }] = await en(propia, (tx) => tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`);
  const cotizar = async (numero, descuento) => {
    const [p] = await en(propia, (tx) => tx`
      INSERT INTO propuestas (empresa_id, numero, cliente_id, fecha, valida_hasta, creado_por) VALUES (${propia}, ${numero}, ${c}, ${hoy}, '2026-12-31', ${ana}) RETURNING id`);
    await en(propia, (tx) => tx`
      INSERT INTO lineas_propuesta (propuesta_id, empresa_id, orden, servicio_id, descripcion, cantidad, precio_lista, descuento, impuesto_id)
      VALUES (${p.id}, ${propia}, 1, ${servicio}, 'Acta de asamblea', 1, 1000, ${descuento}, ${itbis})`);
    return p.id;
  };
  const conRebaja = await cotizar(1, 100);
  await assert.rejects(generar(id, await trabajo(id, { propuesta: conRebaja })), /cotización n\.º 1 tiene descuento/);
  const limpia = await cotizar(2, 0);
  const r = await generar(id, await trabajo(id, { propuesta: limpia }));
  const [p] = await en(propia, (tx) => tx`SELECT estado, factura_id FROM propuestas WHERE id = ${limpia}`);
  assert.deepEqual([p.estado, p.factura_id], ["aceptada", r.facturaId]);
  await assert.rejects(generar(id, await trabajo(id, { propuesta: limpia })), /Ya se facturó desde la cotización/);
});

test("al enviar la cotización por WhatsApp queda «enviada»; si se deshace, vuelve a borrador", conBase, async () => {
  const id = await cliente("Cliente WhatsApp SRL");
  const c = await clienteDeFacturacion(id);
  const [p] = await en(propia, (tx) => tx`
    INSERT INTO propuestas (empresa_id, numero, cliente_id, fecha, valida_hasta, creado_por) VALUES (${propia}, 3, ${c}, ${hoy}, '2026-12-31', ${ana}) RETURNING id`);
  const estado = async () => (await en(propia, (tx) => tx`SELECT estado FROM propuestas WHERE id = ${p.id}`))[0].estado;
  const token = "t".repeat(32);
  const mensaje = await en(propia, (tx) => registrarEnvio(tx, {
    empresaId: propia, usuarioId: ana, clave: "propuesta", nombre: "Cotización", texto: `Le compartimos ${token}`, destino: "elegir", telefono: null,
    ref: { tipo: "propuesta", id: p.id }, enlace: { tipo: "propuesta", refId: p.id, titulo: "Propuesta n.º 3" }, token,
  }));
  assert.equal(await estado(), "enviada");
  await en(propia, (tx) => deshacerEnvio(tx, { mensajeId: mensaje, usuarioId: ana, administrador: true }));
  assert.equal(await estado(), "borrador");
});

test("un trámite sin solicitud recibe la suya una sola vez y se cobra por ella", conBase, async () => {
  const id = await cliente("Cliente Trámite SRL");
  const [t] = await en(id, (tx) => tx`
    INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por) VALUES (${id}, 'onapi', 'Registro de nombre', ${hoy}, '2026-12-20', ${ana}) RETURNING id`);
  const crear = () => en(id, (tx) => solicitudDeTramite(tx, { empresaId: id, tramiteId: t.id, usuarioId: ana, servicio: { id: servicio, nombre: "Acta de asamblea" } }));
  const s = await crear();
  assert.equal(await crear(), s);
  const [x] = await en(id, (tx) => tx`SELECT s.origen, s.estado, s.descripcion, s.servicio_id FROM tramites t JOIN solicitudes s ON s.id = t.solicitud_id WHERE t.id = ${t.id}`);
  assert.deepEqual({ ...x }, { origen: "tramite", estado: "en_proceso", descripcion: "Registro de nombre", servicio_id: servicio });
  await generar(id, s);
  assert.equal((await facturasDe(id)).length, 1);
});

test("el precio pactado manda y los abonos rebajan la factura al emitirla", conBase, async () => {
  const id = await cliente("Cliente Abonos SRL");
  const s = await trabajo(id);
  await conEmpresas((tx, c) => fijarPrecio(tx, c, base(id, s), "2,000"));
  await conEmpresas((tx, c) => abonarTrabajo(tx, c, { ...base(id, s), abono: abono(50000n) }));
  await assert.rejects(conEmpresas((tx, c) => abonarTrabajo(tx, c, { ...base(id, s), abono: abono(100n, null) })), /voucher/);
  const v = await ver(id, s);
  assert.deepEqual([v.total, v.abonos], [236000n, 50000n]);
  await assert.rejects(generar(id, s, { abono: abono(190000n) }), /lo que falta/);
  const r = await generar(id, s);
  assert.equal(r.enBorrador, null);
  const d = await conEmpresas((tx, c) => datosDeCobro(tx, c, { empresaId: id, propiaId: propia, solicitudId: s, hoy }));
  assert.deepEqual([d.factura.saldo, d.sinAplicar, d.abonos.length, d.pagos.length], ["1860.00", 0n, 1, 1]);
  await assert.rejects(conEmpresas((tx, c) => abonarTrabajo(tx, c, { ...base(id, s), abono: abono(100n) })), /factura emitida/);
});

test("al crear el trabajo, si la factura queda en borrador el abono entra como anticipo y la rebaja al emitirla", conBase, async () => {
  const id = await cliente("Cliente Borrador SRL");
  const s = await trabajo(id);
  const r = await generar(id, s, { puedeEmitir: false, abono: abono(40000n), abonoComoAnticipo: true });
  assert.deepEqual([r.enBorrador, r.recibo], ["permiso", null]);
  const d = await conEmpresas((tx, c) => datosDeCobro(tx, c, { empresaId: id, propiaId: propia, solicitudId: s }));
  assert.deepEqual([d.factura.estado, d.sinAplicar, d.abonos.length], ["borrador", 40000n, 1]);
});

test("al cambiar la fecha de entrega se mueven la tarea de la agenda, el trámite y sus pasos", conBase, async () => {
  const id = await cliente("Cliente Fechas SRL");
  const s = await trabajo(id);
  await conEmpresas(async (tx, c) => { await c(id); await tx`UPDATE solicitudes SET fecha_requerida = '2027-03-10' WHERE id = ${s}`; });
  await encargarSolicitud({ firmaId: firma, empresaId: id, solicitudId: s, titulo: "Acta", responsableId: ana, usuarioId: ana, hoy, entrega: "2027-03-10" });
  const t = await en(id, (tx) => crearTramiteNuevo(tx, {
    empresaId: id, usuarioId: ana, nombre: "Acta", institucion: "otra", fecha: "2027-03-01", dias: 7, etapa: "pendiente", esperaMotivo: null, esperaDias: null,
    responsable: ana, pasos: [{ texto: "Depositar", dia: 3 }], requisitos: [], numero: null, plantillaId: null, feriados: new Set(), solicitudId: s,
  }));
  const antes = (await en(id, (tx) => tx`SELECT to_char(plazo, 'YYYY-MM-DD') AS plazo FROM tramites WHERE id = ${t}`))[0].plazo;
  await en(id, (tx) => cambiarFecha(tx, s, "2027-03-17", new Set()));
  const [r] = await sql`
    SELECT to_char(x.hasta, 'YYYY-MM-DD') AS tarea, to_char(t.plazo, 'YYYY-MM-DD') AS plazo, (SELECT to_char(min(vence), 'YYYY-MM-DD') FROM pendientes_tramite WHERE tramite_id = t.id) AS paso
      FROM tramites t JOIN tareas x ON x.solicitud_id = t.solicitud_id AND x.tipo <> 'entrega' WHERE t.id = ${t}`;
  assert.equal(r.tarea, "2027-03-17");
  assert.equal(r.plazo, "2027-03-17", `antes ${antes}`);
  assert.ok(r.paso > "2027-03-04", r.paso);
});
