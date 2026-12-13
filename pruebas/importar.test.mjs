// Correcciones del 12-dic, punto 2: la plantilla de Excel se lee, avisa los errores y no duplica lo que ya está.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { fechaDeHoja, identificacion, leerLista, libroDeLista, LISTAS } from "../lib/importar.ts";

test("la plantilla llena se lee como se escribió, con los ceros de la cédula", async () => {
  const b = await libroDeLista("empleados", [{ nombre: "Ana Ruiz", cedula: "00112345678", cargo: "Cajera", fecha_ingreso: "01/03/2025", sueldo: "25000" }]);
  assert.deepEqual(await leerLista("empleados", b), [{ fila: 2, datos: { nombre: "Ana Ruiz", cedula: "00112345678", cargo: "Cajera", fecha_ingreso: "01/03/2025", sueldo: "25000" } }]);
  await assert.rejects(leerLista("empleados", await libroDeLista("empleados")), /no tiene filas/);
  await assert.rejects(leerLista("clientes", new TextEncoder().encode("Teléfono\n8095551234")), /falta la columna/);
  assert.equal((await leerLista("proveedores", new TextEncoder().encode("Nombre o razón social;RNC o cédula\nFerretería;101-00000-1")))[0].datos.rnc, "101-00000-1");
  for (const l of Object.values(LISTAS)) assert.ok(l.columnas.some((c) => c.clave === "nombre" && c.obligatoria));
});

test("RNC y cédula por sus dígitos; las fechas, de día/mes/año", () => {
  assert.deepEqual([identificacion("101-00000-1").tipo, identificacion("001-1234567-8").tipo, identificacion("").error], ["rnc", "cedula", null]);
  assert.match(identificacion("112345678 9").error, /cero/);
  assert.deepEqual([fechaDeHoja("5/3/2025"), fechaDeHoja("2025-03-05"), fechaDeHoja("31/02/2025")], ["2025-03-05", "2025-03-05", null]);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, db_, firmaLista;
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [db_, firmaLista] = await Promise.all([import("../lib/importar-db.ts"), import("../lib/importar-firma.ts")]);
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`imp-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma importar ${marca}`}) RETURNING id`;
  const { crearEmpresa } = await import("../lib/empresas.ts");
  const fd = new FormData();
  fd.set("nombre", "Ya Cliente SRL");
  fd.set("rnc", "101000001");
  const { leerFicha } = await import("../lib/empresas.ts");
  empresa = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd) });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

const fila = (n, datos, tipo) => ({ fila: n, datos: { ...Object.fromEntries(LISTAS[tipo].columnas.map((c) => [c.clave, ""])), ...datos } });

test("un error no deja guardar nada; sin errores entra lo nuevo y lo que ya estaba no se duplica", conBase, async () => {
  const filas = [fila(2, { nombre: "Proveedor Uno", rnc: "101000002" }, "proveedores"), fila(3, { nombre: "Proveedor Dos", rnc: "101000002" }, "proveedores")];
  const r = await leer((tx) => db_.revisarLista(tx, "proveedores", filas));
  assert.match(r[1].errores.join(), /ya está en la fila 2/);
  await assert.rejects(leer((tx) => db_.importarLista(tx, "proveedores", empresa, ana, filas)), /errores/);
  const [uno] = [await leer((tx) => db_.importarLista(tx, "proveedores", empresa, ana, [filas[0]]))];
  assert.deepEqual(uno, { creados: 1, actualizados: 0, omitidos: 0 });
  assert.deepEqual(await leer((tx) => db_.importarLista(tx, "proveedores", empresa, ana, [filas[0]])), { creados: 0, actualizados: 0, omitidos: 1 });
  assert.equal((await leer((tx) => db_.datosDeLista(tx, "proveedores"))).length, 1);
});

test("un servicio nuevo entra con sus precios por categoría y, si ya existe, se le actualizan", conBase, async () => {
  const nuevo = fila(2, { codigo: "A1", nombre: "Declaración", precio: "3,000", pequena: "2500", grande: "4000" }, "servicios");
  await leer((tx) => db_.importarLista(tx, "servicios", empresa, ana, [nuevo]));
  const cambio = fila(2, { codigo: "a1", nombre: "Declaración", pequena: "2700" }, "servicios");
  assert.deepEqual(await leer((tx) => db_.importarLista(tx, "servicios", empresa, ana, [cambio])), { creados: 0, actualizados: 1, omitidos: 0 });
  const [s] = await leer((tx) => db_.datosDeLista(tx, "servicios"));
  assert.deepEqual([s.codigo, s.precio, s.itbis, s.pequena, s.grande], ["a1", "3000.00", "18", "2700.00", "4000.00"]);
  const malo = await leer((tx) => db_.revisarLista(tx, "servicios", [fila(2, { nombre: "Otro", grupo: "Nada", itbis: "7" }, "servicios")]));
  assert.equal(malo[0].errores.length, 3);
});

test("empleados: cédula y fecha revisadas, y el repetido se omite", conBase, async () => {
  const bueno = fila(2, { nombre: "Luis Mora", cedula: "00112345678", fecha_ingreso: "1/3/2025", sueldo: "20000" }, "empleados");
  const r = await leer((tx) => db_.revisarLista(tx, "empleados", [fila(3, { nombre: "Mal", fecha_ingreso: "ayer" }, "empleados")]));
  assert.equal(r[0].errores.length, 1);
  await leer((tx) => db_.importarLista(tx, "empleados", empresa, ana, [bueno]));
  assert.deepEqual(await leer((tx) => db_.importarLista(tx, "empleados", empresa, ana, [bueno])), { creados: 0, actualizados: 0, omitidos: 1 });
});

test("clientes de la firma: el RNC que ya está se omite y el tipo se entiende por su nombre", conBase, async () => {
  const filas = [fila(2, { nombre: "Otro nombre", rnc: "101-00000-1" }, "clientes-firma"), fila(3, { nombre: "Nueva SRL", rnc: "101000003", tipo_cliente: "Por facturación" }, "clientes-firma")];
  const r = await firmaLista.importarClientesFirma({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: null, filas });
  assert.deepEqual(r, { creados: 1, actualizados: 0, omitidos: 1 });
  const [n] = await sql`SELECT tipo_cliente, rnc FROM empresas WHERE firma_id = ${firma} AND nombre = 'Nueva SRL'`;
  assert.deepEqual([n.tipo_cliente, n.rnc], ["por_trabajo", "101000003"]);
});
