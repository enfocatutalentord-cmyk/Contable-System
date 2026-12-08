// Pendientes del plan «Rediseño por menú»: el cliente nuevo con todos sus datos desde un trámite y la factura que sale sola al entregar un
// trabajo, sin cobrar dos veces. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { crearClienteCompleto, leerClienteCompleto } from "../lib/cliente-nuevo.ts";
import { conEmpresas, db } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { AL_ENTREGAR, facturarAlEntregar, generarFactura } from "../lib/facturar-trabajo.ts";
import { cambiarSolicitud } from "../lib/formularios.ts";
import { descartarBorradorFactura } from "../lib/ventas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
const SERVICIO = "11111111-1111-4111-8111-111111111111";

test("la ficha escrita dentro del trámite no se confunde con los campos del trámite", () => {
  const todo = { nombre: "Cambio de correo en la DGII", cli_nombre: "Ferretería Nueva SRL", cli_rnc: "1-31-00000-1", cli_correo: "a@b.do", cond_monto: "5000", cond_servicio: SERVICIO };
  const d = leerClienteCompleto(fd(todo), true, "2026-12-01");
  assert.equal(d.ficha.nombre, "Ferretería Nueva SRL");
  assert.equal(d.ficha.rnc, "131000001");
  assert.equal(d.condiciones.iguala.monto, "5000.00");
  assert.equal(leerClienteCompleto(fd(todo), false, "2026-12-01").condiciones, null, "sin administración no se ponen condiciones");
  assert.match(leerClienteCompleto(fd({ nombre: "Trámite" }), true, "2026-12-01"), /razón social/);
  assert.match(leerClienteCompleto(fd({ ...todo, cond_servicio: "" }), true, "2026-12-01"), /Elige el servicio/);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, servicio, sinPrecio, itbis;

const en = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const cliente = (nombre) => crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre })) });
const trabajo = async (empresaId, extra = {}) => (await en(empresaId, (tx) => tx`
  INSERT INTO solicitudes (empresa_id, origen, tipo, servicio_id, descripcion, precio, propuesta_id, creado_por)
  VALUES (${empresaId}, 'llamada', 'servicio', ${extra.servicio === undefined ? servicio : extra.servicio}, 'Activar el RNC', ${extra.precio ?? null}, ${extra.propuesta ?? null}, ${ana}) RETURNING id`))[0].id;
const entregar = async (empresaId, solicitudId) => {
  await en(empresaId, (tx) => cambiarSolicitud(tx, solicitudId, "entregada"));
  return conEmpresas((tx, cambia) => facturarAlEntregar(tx, cambia, { empresaId, propiaId: propia, solicitudId, usuarioId: ana, hoy: "2026-12-01" }));
};
// El botón «Generar la factura», con el servicio del catálogo.
const generar = (empresaId, solicitudId) => conEmpresas((tx, cambia) => generarFactura(tx, cambia, {
  empresaId, propiaId: propia, solicitudId, usuarioId: ana, hoy: "2026-12-01", autoriza: false,
  venta: { servicioId: servicio, precio: "", descuento: "", motivo: "", sinItbis: false },
}));
const facturasDe = (empresaId) => en(propia, (tx) => tx`
  SELECT f.id, f.estado, f.total::text FROM facturas f JOIN clientes c ON c.id = f.cliente_id WHERE c.empresa_vinculada_id = ${empresaId}`);
const clienteDeFacturacion = async (empresaId) => (await en(propia, (tx) => tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${empresaId}`))[0].id;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-pendientes-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma pendientes ${marca}`, rnc: null, usuarioId: ana }));
  propia = await cliente("Empire Pendientes SRL");
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(propia, async (tx) => {
    [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Activación de RNC', 2500, ${itbis}) RETURNING id`;
    [{ id: sinPrecio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Asesoría', 0, ${itbis}) RETURNING id`;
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

test("el alta completa deja la ficha y la iguala; en constitución abre sus pasos y sin administración queda como responsable", conBase, async () => {
  const datos = leerClienteCompleto(fd({ cli_nombre: "Colmado Completo SRL", cli_telefono: "809-000-0000", cli_direccion: "Calle 1", cond_monto: "6,000", cond_servicio: servicio, cond_dia: "27" }), true, "2026-12-01");
  const id = await crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: propia, ...datos });
  const [e] = await sql`SELECT nombre, telefono, direccion, tipo_cliente, dia_facturacion, responsable_id FROM empresas WHERE id = ${id}`;
  assert.deepEqual({ ...e }, { nombre: "Colmado Completo SRL", telefono: "809-000-0000", direccion: "Calle 1", tipo_cliente: "iguala", dia_facturacion: 27, responsable_id: null });
  const [a] = await sql`SELECT monto::text FROM acuerdos_cliente WHERE cliente_id = ${await clienteDeFacturacion(id)}`;
  assert.equal(a.monto, "6000.00");

  const nuevo = leerClienteCompleto(fd({ cli_nombre: "En Papeles", cli_en_constitucion: "on" }), false, "2026-12-01");
  const otro = await crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: false, propiaId: propia, ...nuevo });
  const [o] = await sql`SELECT rnc, nombre_provisional, responsable_id, (SELECT count(*)::int FROM pasos_constitucion p WHERE p.empresa_id = e.id) AS pasos FROM empresas e WHERE id = ${otro}`;
  assert.deepEqual({ ...o }, { rnc: null, nombre_provisional: true, responsable_id: ana, pasos: 9 });
  await assert.rejects(crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: null, ...datos }), /empresa que factura/);
});

test("al entregar sale el borrador al precio de la lista, una sola vez; si se descarta se puede volver a facturar", conBase, async () => {
  const id = await cliente("Cliente Entrega SRL");
  const s = await trabajo(id);
  assert.equal(await entregar(id, s), "creada");
  const [f] = await facturasDe(id);
  assert.deepEqual([f.estado, f.total], ["borrador", "2950.00"]);
  // Se vuelve a abrir y a entregar: no hay segunda factura.
  await en(id, (tx) => cambiarSolicitud(tx, s, "en_proceso"));
  assert.equal(await entregar(id, s), "ya");
  assert.equal((await facturasDe(id)).length, 1);
  const manual = () => generar(id, s);
  await assert.rejects(manual(), /ya tiene factura/);
  await en(propia, (tx) => descartarBorradorFactura(tx, f.id));
  await manual();
  assert.equal((await facturasDe(id)).length, 1);
});

test("dos entregas a la vez no hacen dos facturas", conBase, async () => {
  const id = await cliente("Cliente Doble Clic SRL");
  const s = await trabajo(id);
  await en(id, (tx) => cambiarSolicitud(tx, s, "entregada"));
  const una = () => conEmpresas((tx, cambia) => facturarAlEntregar(tx, cambia, { empresaId: id, propiaId: propia, solicitudId: s, usuarioId: ana, hoy: "2026-12-01" }));
  assert.deepEqual((await Promise.all([una(), una()])).sort(), ["creada", "ya"]);
  assert.equal((await facturasDe(id)).length, 1);
});

test("con iguala, sin precio o desde una propuesta no se crea sola y lo dice", conBase, async () => {
  const conIguala = await cliente("Cliente Iguala SRL");
  const c = await clienteDeFacturacion(conIguala);
  await en(propia, (tx) => tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion) VALUES (${propia}, ${c}, 'normal', ${servicio}, 5000, '2026-12-01', 28)`);
  const s1 = await trabajo(conIguala);
  assert.equal(await entregar(conIguala, s1), "iguala");
  assert.equal((await facturasDe(conIguala)).length, 0);
  // Si se cobra aparte, el botón sí la crea.
  await generar(conIguala, s1);
  assert.equal((await facturasDe(conIguala)).length, 1);

  const id = await cliente("Cliente Sin Precio SRL");
  assert.equal(await entregar(id, await trabajo(id, { servicio: sinPrecio })), "precio");
  assert.equal(await entregar(id, await trabajo(id, { servicio: null })), "precio");
  const suyo = await clienteDeFacturacion(id); // fuera de la transacción: la prueba usa una sola conexión
  const [p] = await en(propia, (tx) => tx`
    INSERT INTO propuestas (empresa_id, numero, cliente_id, fecha, valida_hasta, creado_por)
    VALUES (${propia}, 1, ${suyo}, '2026-12-01', '2026-12-31', ${ana}) RETURNING id`);
  assert.equal(await entregar(id, await trabajo(id, { propuesta: p.id })), "propuesta");
  assert.equal((await facturasDe(id)).length, 0);
  // Con precio acordado se factura aunque el servicio no tenga precio en la lista.
  assert.equal(await entregar(id, await trabajo(id, { servicio: sinPrecio, precio: "1000.00" })), "creada");
  assert.deepEqual((await facturasDe(id)).map((x) => x.total), ["1180.00"]);
  assert.ok(Object.values(AL_ENTREGAR).every((t) => t.endsWith(".")));
});
