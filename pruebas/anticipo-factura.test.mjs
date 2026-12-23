// Rediseño, entrega 11: factura del anticipo, factura final que lo resta, y aceptar o rechazar una propuesta con su solicitud.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { conEmpresas, db } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { facturarAnticipoDeTrabajo, generarFactura, previaDeVenta } from "../lib/facturar-trabajo.ts";
import { convertirEnFactura, duplicarPropuesta, facturarAnticipoDePropuesta, guardarPropuesta } from "../lib/propuestas.ts";
import { aceptarPropuesta, rastroDePropuestas, rechazarPropuesta } from "../lib/propuestas-flujo.ts";
import { anularFactura, descartarBorradorFactura, emitir, guardarBorradorFactura, repartirAnticipo } from "../lib/ventas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };

test("lo restado se reparte en proporción y sin perder centavos", () => {
  const l = (precio) => ({ cantidad: 10000n, precio, descripcion: "x", impuestoIds: [] });
  const r = repartirAnticipo([l(100n), l(100n), l(101n)], 100n);
  assert.equal(r.reduce((a, x) => a + x.anticipo, 0n), 100n);
  assert.throws(() => repartirAnticipo([l(100n)], 100n), /cubre todo/);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
const hoy = "2026-12-23";
let ana, firma, propia, servicio, itbis;

const en = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const cliente = async (nombre) => {
  const id = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre })) });
  const [c] = await en(propia, (tx) => tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${id}`);
  return { empresa: id, cliente: c.id };
};
const trabajo = async (empresaId) => (await en(empresaId, (tx) => tx`
  INSERT INTO solicitudes (empresa_id, origen, tipo, servicio_id, descripcion, creado_por)
  VALUES (${empresaId}, 'llamada', 'servicio', ${servicio}, 'Estado financiero', ${ana}) RETURNING id`))[0].id;
const propuesta = (clienteId) => en(propia, (tx) => guardarPropuesta(tx, {
  empresaId: propia, usuarioId: ana, clienteId, fecha: hoy, validaHasta: "2027-01-07", requisitos: null, anticipoPct: "60", formaPago: null,
  entrega: null, notas: null, procedimiento: null, etapas: null,
  lineas: [{ servicioId: servicio, descripcion: "Estado financiero", cantidad: 10000n, precioLista: 500000n, descuento: 0n, impuestoId: itbis, adicionalId: null, unidadId: null }],
}));
const factura = async (id) => (await en(propia, (tx) => tx`
  SELECT f.estado, f.subtotal::text, f.total::text, f.anticipo_factura_id,
         (SELECT COALESCE(sum(anticipo), 0) FROM lineas_factura l WHERE l.factura_id = f.id)::text AS restado FROM facturas f WHERE f.id = ${id}`))[0];
const emitirla = (id) => en(propia, (tx) => emitir(tx, { empresaId: propia, usuarioId: ana, facturaId: id }));
const solicitud = async (empresaId, id) => (await en(empresaId, (tx) => tx`SELECT estado, origen, cerrada_motivo, propuesta_id FROM solicitudes WHERE id = ${id}`))[0];
const flujo = (fn) => conEmpresas((tx, cambia) => fn(tx, cambia));

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-anticipo-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma anticipo ${marca}`, rnc: null, usuarioId: ana }));
  propia = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre: "Empire Anticipo SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(propia, async (tx) => {
    [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Estado financiero', 5000, ${itbis}) RETURNING id`;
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

test("desde el trabajo: anticipo del 60 % y final por el resto, sin cobrar dos veces", conBase, async () => {
  const c = await cliente("Cliente Anticipo SRL");
  const s = await trabajo(c.empresa);
  const d = { empresaId: c.empresa, propiaId: propia, solicitudId: s, usuarioId: ana, hoy };
  const venta = { servicioId: servicio, precio: "", descuento: "", motivo: "", sinItbis: false };
  await assert.rejects(flujo((tx, cambia) => facturarAnticipoDeTrabajo(tx, cambia, { ...d, pct: "100.00" })), /entre 1 y 99/);
  const ant = await flujo((tx, cambia) => facturarAnticipoDeTrabajo(tx, cambia, { ...d, pct: "60.00" }));
  assert.deepEqual([(await factura(ant)).subtotal, (await factura(ant)).total], ["3000.00", "3540.00"]);
  await assert.rejects(flujo((tx, cambia) => facturarAnticipoDeTrabajo(tx, cambia, { ...d, pct: "60.00" })), /ya tiene su factura de anticipo/);
  await assert.rejects(flujo((tx, cambia) => generarFactura(tx, cambia, { ...d, venta, autoriza: true })), /está en borrador/, "primero se emite el anticipo");
  await assert.rejects(en(propia, (tx) => guardarBorradorFactura(tx, {
    facturaId: ant, empresaId: propia, usuarioId: ana, clienteId: c.cliente, tipo: "SC", fecha: hoy, vence: hoy, moneda: "DOP", tasa: 10000n, notas: null, lineas: [{ servicioId: servicio, descripcion: "x", cantidad: 10000n, precio: 1n, impuestoIds: [itbis] }],
  })), /no se edita/);
  await emitirla(ant);
  const previa = await flujo((tx, cambia) => previaDeVenta(tx, cambia, { ...d, venta, autoriza: true }));
  assert.deepEqual([previa.anticipo.monto, previa.subtotal, previa.total], [300000n, 200000n, 236000n]);
  const { facturaId } = await flujo((tx, cambia) => generarFactura(tx, cambia, { ...d, venta, autoriza: true }));
  const final = await factura(facturaId);
  assert.deepEqual([final.subtotal, final.total, final.restado, final.anticipo_factura_id], ["2000.00", "2360.00", "3000.00", ant]);

  // Editar el borrador no pierde lo restado.
  await en(propia, (tx) => guardarBorradorFactura(tx, {
    facturaId, empresaId: propia, usuarioId: ana, clienteId: c.cliente, tipo: "SC", fecha: hoy, vence: hoy, moneda: "DOP", tasa: 10000n, notas: null,
    lineas: [{ servicioId: servicio, descripcion: "Estado financiero completo", cantidad: 10000n, precio: 600000n, impuestoIds: [itbis] }],
  }));
  assert.deepEqual([(await factura(facturaId)).subtotal, (await factura(facturaId)).restado], ["3000.00", "3000.00"]);

  // El anticipo no se anula mientras la final lo reste.
  await assert.rejects(en(propia, (tx) => anularFactura(tx, { empresaId: propia, usuarioId: ana, facturaId: ant, motivo: "05" })), /ya restó este anticipo/);
  await en(propia, (tx) => descartarBorradorFactura(tx, facturaId));
  await en(propia, (tx) => anularFactura(tx, { empresaId: propia, usuarioId: ana, facturaId: ant, motivo: "05" }));
});

test("propuesta aceptada: abre la solicitud, factura el anticipo y la final lo resta", conBase, async () => {
  const c = await cliente("Cliente Propuesta SRL");
  const p = await propuesta(c.cliente);
  await flujo((tx, cambia) => aceptarPropuesta(tx, cambia, { propiaId: propia, vinculada: c.empresa, propuestaId: p, usuarioId: ana, abrirSolicitud: true }));
  const ant = await en(propia, (tx) => facturarAnticipoDePropuesta(tx, { empresaId: propia, usuarioId: ana, propuestaId: p, fecha: hoy }));
  const rastro = (await flujo((tx, cambia) => rastroDePropuestas(tx, cambia, propia, [{ id: p, vinculada: c.empresa }]))).get(p);
  assert.deepEqual([rastro.origen, rastro.abierta, rastro.anticipo.id], ["Directa", true, ant]);
  assert.equal((await solicitud(c.empresa, rastro.solicitudId)).estado, "en_proceso");
  await emitirla(ant);
  const final = await en(propia, (tx) => convertirEnFactura(tx, { empresaId: propia, usuarioId: ana, propuestaId: p, fecha: hoy }));
  assert.deepEqual([(await factura(final)).subtotal, (await factura(final)).restado], ["2000.00", "3000.00"]);
});

test("propuesta rechazada: guarda el motivo y la solicitud queda descartada por el cliente; se puede duplicar", conBase, async () => {
  const c = await cliente("Cliente Rechazo SRL");
  const p = await propuesta(c.cliente);
  const s = await trabajo(c.empresa);
  await en(c.empresa, (tx) => tx`UPDATE solicitudes SET propuesta_id = ${p}, estado = 'cotizada' WHERE id = ${s}`);
  const rechazar = (motivo) => flujo((tx, cambia) => rechazarPropuesta(tx, cambia, { propiaId: propia, vinculada: c.empresa, propuestaId: p, motivo }));
  await assert.rejects(rechazar(" "), /por qué/);
  await rechazar("Muy caro");
  const sol = await solicitud(c.empresa, s);
  assert.deepEqual([sol.estado, sol.cerrada_motivo], ["descartada", "Muy caro"]);
  const copia = await en(propia, (tx) => duplicarPropuesta(tx, { empresaId: propia, usuarioId: ana, propuestaId: p, fecha: "2027-01-10" }));
  const [x] = await en(propia, (tx) => tx`
    SELECT estado, to_char(valida_hasta, 'YYYY-MM-DD') AS hasta, (SELECT count(*)::int FROM lineas_propuesta l WHERE l.propuesta_id = p.id) AS n FROM propuestas p WHERE id = ${copia}`);
  assert.deepEqual([x.estado, x.hasta, x.n], ["borrador", "2027-01-25", 1]);
});
