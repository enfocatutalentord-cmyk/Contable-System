// Pendientes del plan «Rediseño por menú»: eliminar un cliente solo cuando no tiene facturas, documentos ni otro registro de trabajo.
// Crea sus firmas y las borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { db } from "../lib/db.ts";
import { clientesEliminados, eliminarCliente, revisarEliminacion } from "../lib/eliminar-cliente.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { guardarBorradorFactura } from "../lib/ventas.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, otra, propia, servicio, itbis;

const ficha = (nombre) => { const f = new FormData(); f.set("nombre", nombre); return leerFicha(f); };
const nuevo = (nombre, deFirma = firma) => crearEmpresa({ firmaId: deFirma, usuarioId: ana, ficha: ficha(nombre) });
const en = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const deFacturacion = (id) => en(propia, async (tx) => (await tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${id}`)[0]?.id);
const documento = (id, entidad, carpeta) => en(id, (tx) => tx`
  INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por, carpeta)
  VALUES (${id}, ${entidad}, ${id}, 'a.pdf', 'application/pdf', 4, ${`${entidad}-${id}`.padEnd(64, "0").slice(0, 64)}, ${Buffer.from("%PDF")}, ${ana}, ${carpeta})`);

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-eliminar-${marca}@x.do`}, 'Ana Eliminar', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma eliminar ${marca}`, rnc: null, usuarioId: ana }));
  otra = await db().begin((tx) => crearFirma(tx, { nombre: `Otra eliminar ${marca}`, rnc: null, usuarioId: ana }));
  propia = await nuevo("Empire Eliminar SRL");
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(propia, async (tx) => {
    [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Registros contables', 5000, ${itbis}) RETURNING id`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${propia}`; // primero la que factura: sus clientes apuntan a las demás
    await sql`DELETE FROM empresas WHERE firma_id IN (${firma}, ${otra})`;
    await sql`DELETE FROM firmas WHERE id IN (${firma}, ${otra})`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("un cliente recién creado se elimina con su ficha, su iguala sin facturar y su sitio en la facturación; queda anotado", conBase, async () => {
  const id = await nuevo("Cliente Por Error SRL");
  await en(id, async (tx) => {
    await tx`INSERT INTO socios_empresa (empresa_id, nombre, porcentaje, orden) VALUES (${id}, 'Socia', 100, 0)`;
    await tx`INSERT INTO empleados_empresa (empresa_id, nombre, sueldo, orden) VALUES (${id}, 'Empleado', 20000, 0)`;
  });
  await documento(id, "empresa", null); // el logo es parte de la ficha
  // Lo que el sistema crea solo no cuenta como trabajo.
  await sql`INSERT INTO tareas (firma_id, empresa_id, titulo, desde, hasta, periodo) VALUES (${firma}, ${id}, 'Del cronograma', '2026-12-01', '2026-12-05', '2026-12')`;
  const cliente = await deFacturacion(id);
  assert.ok(cliente, "está en la facturación de la empresa propia");
  await en(propia, (tx) => tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion) VALUES (${propia}, ${cliente}, 'normal', ${servicio}, 5000, '2026-12-01', 28)`);
  await sql`UPDATE miembros_firma SET alcance = 'elegidos', clientes = ARRAY[${id}]::uuid[] WHERE firma_id = ${firma} AND usuario_id = ${ana}`;

  assert.deepEqual((await revisarEliminacion(firma, id)).motivos, []);
  await assert.rejects(eliminarCliente(firma, id, ana, "otro nombre"), /Escribe el nombre/);
  assert.equal(await eliminarCliente(firma, id, ana, "  cliente por   ERROR srl "), "Cliente Por Error SRL");

  assert.equal((await sql`SELECT 1 FROM empresas WHERE id = ${id}`).length, 0);
  assert.equal((await sql`SELECT 1 FROM clientes WHERE id = ${cliente}`).length, 0);
  assert.equal((await sql`SELECT 1 FROM acuerdos_cliente WHERE cliente_id = ${cliente}`).length, 0);
  assert.equal((await sql`SELECT 1 FROM tareas WHERE empresa_id = ${id}`).length, 0);
  assert.deepEqual((await sql`SELECT clientes FROM miembros_firma WHERE firma_id = ${firma} AND usuario_id = ${ana}`)[0].clientes, []);
  assert.deepEqual((await clientesEliminados(firma)).map((c) => [c.nombre, c.por]), [["Cliente Por Error SRL", "Ana Eliminar"]]);
  await assert.rejects(eliminarCliente(firma, id, ana, "Cliente Por Error SRL"), /ya se eliminó/);
});

test("con documentos, tareas hechas o usuarios del cliente no se elimina", conBase, async () => {
  const id = await nuevo("Cliente Con Trabajo SRL");
  await documento(id, "expediente", "01");
  await sql`INSERT INTO tareas (firma_id, empresa_id, titulo, desde, hasta, periodo, estado) VALUES (${firma}, ${id}, 'Hecha', '2026-12-01', '2026-12-05', '2026-12', 'hecha')`;
  const [{ id: perfil }] = await sql`SELECT id FROM perfiles WHERE firma_id = ${firma} AND para_clientes ORDER BY nombre LIMIT 1`;
  await sql`INSERT INTO miembros (empresa_id, usuario_id, perfil_id) VALUES (${id}, ${ana}, ${perfil}) ON CONFLICT (empresa_id, usuario_id) DO UPDATE SET perfil_id = ${perfil}`;
  const { motivos } = await revisarEliminacion(firma, id);
  assert.deepEqual(motivos, ["1 documento", "1 tarea hecha o asignada", "1 usuario del cliente con acceso (se quitan en Personas y accesos)"]);
  await assert.rejects(eliminarCliente(firma, id, ana, "Cliente Con Trabajo SRL"), /No se puede eliminar: tiene 1 documento.*Inactívalo/);
  assert.equal((await sql`SELECT 1 FROM empresas WHERE id = ${id}`).length, 1);
});

test("con una factura de Empire a su nombre, aunque sea borrador, no se elimina", conBase, async () => {
  const id = await nuevo("Cliente Facturado SRL");
  const cliente = await deFacturacion(id);
  await en(propia, (tx) => guardarBorradorFactura(tx, {
    empresaId: propia, usuarioId: ana, clienteId: cliente, tipo: "B02", fecha: "2026-12-01", vence: "2026-12-05", moneda: "DOP", tasa: 10000n, notas: null, tipoIngreso: "01",
    lineas: [{ servicioId: servicio, cantidad: 10000n, precio: 500000n, unidadId: null, impuestoIds: [itbis], descripcion: "Servicio" }],
  }));
  assert.deepEqual((await revisarEliminacion(firma, id)).motivos, ["1 factura de Empire a su nombre"]);
  await assert.rejects(eliminarCliente(firma, id, ana, "Cliente Facturado SRL"), /factura de Empire/);
});

test("las empresas propias y los clientes de otra firma no se eliminan", conBase, async () => {
  assert.deepEqual((await revisarEliminacion(firma, propia)).motivos, ["Es una de tus empresas, no un cliente."]);
  await assert.rejects(eliminarCliente(firma, propia, ana, "Empire Eliminar SRL"), /una de tus empresas/);
  const ajeno = await nuevo("Cliente Ajeno SRL", otra);
  await assert.rejects(revisarEliminacion(firma, ajeno), /no existe/);
  await assert.rejects(eliminarCliente(firma, ajeno, ana, "Cliente Ajeno SRL"), /no existe/);
  assert.equal((await sql`SELECT 1 FROM empresas WHERE id = ${ajeno}`).length, 1);
});
