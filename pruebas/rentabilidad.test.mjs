// Rentabilidad (rediseño, entrega 13): tiempos estándar y anotados, costo sacado de los gastos pagados y sueldo de cada quien.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { registrarSalida } from "../lib/salidas.ts";
import { estadoDeMargen, horasEnCampo, leerHoras, leerPeriodo } from "../lib/rentabilidad.ts";

test("las horas se escriben como 2, 1.5 o 1:30", () => {
  assert.deepEqual(["2", "1.5", "1,5", "1:30", "0:45", ""].map(leerHoras), [120, 90, 90, 90, 45, null]);
  for (const mal of ["0", "-1", "abc", "1:70", "1001"]) assert.equal(leerHoras(mal), undefined, mal);
  assert.deepEqual([120, 90, 45, null].map(horasEnCampo), ["2", "1:30", "0:45", ""]);
});

test("un rango son meses completos, en cualquier orden", () => {
  const r = leerPeriodo(undefined, undefined, "2026-12-23", "2026-03", "2026-01");
  assert.deepEqual([r.tipo, r.desde, r.hasta], ["rango", "2026-01-01", "2026-03-31"]);
  assert.equal(leerPeriodo(undefined, undefined, "2026-12-23", "2010-01", "2026-02").desde, "2024-01-01", "hasta tres años");
});

test("el cliente se marca con pérdida o con poco margen", () => {
  assert.deepEqual([estadoDeMargen(100n, -1n, 20), estadoDeMargen(1000n, 199n, 20), estadoDeMargen(1000n, 200n, 20), estadoDeMargen(0n, 0n, 20), estadoDeMargen(100n, null, 20)],
    ["perdida", "poco", "bien", "bien", null]);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, propia, a, b, rent;
const en = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  rent = await import("../lib/rentabilidad.ts");
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-rent-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: beto }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`beto-rent-${marca}@x.do`}, 'Beto', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma rent ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador, sueldo_mensual) VALUES (${firma}, ${ana}, true, 60000), (${firma}, ${beto}, false, 20000)`;
  [{ id: propia }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Empire Rent SRL', '130000150', ${firma}) RETURNING id`;
  [{ id: a }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Cliente A SRL', '130000151', ${firma}) RETURNING id`;
  [{ id: b }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Cliente B SRL', '130000152', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("el costo sale de los gastos pagados, repartido por tiempo y sueldo", conBase, async () => {
  // Gastos pagados en noviembre: RD$10,000 de alquiler. El ITBIS pagado a la DGII no es un gasto de la firma.
  await en(propia, async (tx) => {
    const cuenta = async (codigo, tipo) => (await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, nivel, de_detalle) VALUES (${propia}, ${codigo}, ${`Cuenta ${codigo}`}, ${tipo}, 1, true) RETURNING id`)[0].id;
    const [banco, gasto] = [await cuenta("110199", "activo"), await cuenta("610299", "gasto")];
    for (const [monto, categoria] of [[1000000n, "Alquiler local"], [700000n, "ITBIS (DGII)"]]) {
      await registrarSalida(tx, propia, ana, { tipo: "oficina", fecha: "2026-11-02", origenId: banco, destinoId: gasto, monto, categoria });
    }
    await tx`INSERT INTO servicios (empresa_id, nombre, precio, minutos_estandar) VALUES (${propia}, 'Carta laboral', 1000, 60), (${propia}, 'Sin tiempo', 500, NULL)`;
  });
  const servicio = async (nombre) => (await sql`SELECT id FROM servicios WHERE empresa_id = ${propia} AND nombre = ${nombre}`)[0].id;
  const [carta, sinTiempo] = [await servicio("Carta laboral"), await servicio("Sin tiempo")];
  const trabajo = async (cliente, servicioId, nombre, responsable) => (await en(cliente, (tx) => tx`
    INSERT INTO solicitudes (empresa_id, origen, servicio, servicio_id, descripcion, responsable_id) VALUES (${cliente}, 'escrito', ${nombre}, ${servicioId}, 'x', ${responsable}) RETURNING id`))[0].id;
  const completar = (id) => sql`UPDATE solicitudes SET estado = 'completada', completada_en = '2026-11-10T15:00:00Z' WHERE id = ${id}`;
  // A: una carta hecha por Ana (estándar 1 h). B: una solicitud con 1 h anotada por Beto (manda lo anotado, no el estándar).
  const s1 = await trabajo(a, carta, "Carta laboral", ana);
  const s2 = await trabajo(b, carta, "Carta laboral", ana);
  const s3 = await trabajo(b, sinTiempo, "Sin tiempo", ana);
  await en(b, (tx) => tx`INSERT INTO tiempos_solicitud (empresa_id, solicitud_id, usuario_id, fecha, dias, minutos_dia) VALUES (${b}, ${s2}, ${beto}, '2026-11-09', 1, 60)`);
  for (const id of [s1, s2, s3]) await completar(id);

  const periodo = leerPeriodo("2026-11", undefined, "2026-12-23");
  const r = await rent.calcularRentabilidad({ firmaId: firma, propiaId: propia, clientes: [{ id: a, nombre: "A" }, { id: b, nombre: "B" }], periodo });
  assert.equal(r.gastos.total, 1000000n, "sin el ITBIS");
  assert.equal(r.minutos, 120);
  assert.equal(r.costoHora, 500000n, "RD$10,000 entre 2 horas");
  const [fa, fb] = [a, b].map((id) => r.filas.find((f) => f.empresaId === id));
  assert.deepEqual([fa.minutos, fa.costo, fa.trabajos[0].anotado], [60, 750000n, false], "Ana gana el triple: su hora pesa 3 de 4");
  assert.deepEqual([fb.minutos, fb.costo, fb.trabajos[0].anotado], [60, 250000n, true]);
  assert.deepEqual(r.sinEstandar, [{ que: "Sin tiempo", veces: 1 }]);
});
