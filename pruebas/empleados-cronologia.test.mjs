import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { agregarEmpleado, anotarEvento, cambiarEmpleado, cronologiaDe, ErrorEmpleado, fraseDeEvento, leerDatosEmpleado, listarEmpleados, marcarSalida, reingresar } from "../lib/empleados-gestion.ts";
import { guardarEmpleados, leerEmpleados } from "../lib/ficha.ts";

// Entrega 8a: empleados por cliente con su cronología. Nada se borra; la historia se anota sola en la base.
const fd = (campos) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

test("leer lo escrito: nombre obligatorio, cédula con guiones, sueldo y fechas válidos", () => {
  const d = leerDatosEmpleado(fd({ nombre: "  María   Pérez ", cedula: "00112345678", cargo: "Cajera", fecha_ingreso: "2024-03-01", sueldo: "25,000.5" }));
  assert.equal(d.nombre, "María Pérez");
  assert.equal(d.cedula, "001-1234567-8");
  assert.equal(d.sueldo, "25000.50");
  assert.equal(d.fecha_ingreso, "2024-03-01");
  assert.throws(() => leerDatosEmpleado(fd({ nombre: "" })), ErrorEmpleado);
  assert.throws(() => leerDatosEmpleado(fd({ nombre: "Ana", cedula: "123" })), /11 dígitos/);
  assert.throws(() => leerDatosEmpleado(fd({ nombre: "Ana", sueldo: "mucho" })), /monto/);
  assert.throws(() => leerDatosEmpleado(fd({ nombre: "Ana", fecha_ingreso: "2024-02-31" })), /fecha/);
  assert.throws(() => leerDatosEmpleado(fd({ nombre: "Ana", fecha_ingreso: "2999-01-01" })), /futura/);
});

test("frases de la cronología (el sueldo solo se dice a quien lo puede ver)", () => {
  assert.equal(fraseDeEvento({ tipo: "ingreso", detalle: "Cajera", antes: null, despues: null }, true), "Ingresó como Cajera.");
  assert.equal(fraseDeEvento({ tipo: "cargo", detalle: null, antes: "Cajera", despues: "Supervisora" }, true), "Cambió de cargo: Cajera → Supervisora.");
  assert.equal(fraseDeEvento({ tipo: "sueldo", detalle: null, antes: "25000.00", despues: "30000.00" }, true), "Cambió su sueldo: RD$25,000.00 → RD$30,000.00.");
  assert.equal(fraseDeEvento({ tipo: "sueldo", detalle: null, antes: "25000.00", despues: "30000.00" }, false), "Cambió su sueldo.");
  assert.equal(fraseDeEvento({ tipo: "salida", detalle: "Renuncia", antes: null, despues: null }, true), "Salió. Motivo: Renuncia.");
});

// ───── Con la base ─────
const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, empresa, otra;
const leer = (eid, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${eid}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-emp-${marca}@x.do`}, 'Ana Anota', 'x') RETURNING id`;
  const [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma emp ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Ferretería Emp SRL', '130000021', ${firma}) RETURNING id`;
  [{ id: otra }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Otra Emp SRL', '130000022', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id IN (${empresa}, ${otra})`;
    await sql`DELETE FROM firmas WHERE nombre = ${`Firma emp ${marca}`}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
  }
});

test("agregar, cambiar cargo y sueldo, anotar vacaciones y salir: todo queda en la cronología y nada se borra", conBase, async () => {
  const id = await leer(empresa, (tx) => agregarEmpleado(tx, empresa, leerDatosEmpleado(fd({ nombre: "María Pérez", cedula: "00112345678", cargo: "Cajera", fecha_ingreso: "2024-03-01", sueldo: "25000" }))));
  let ev = await leer(empresa, (tx) => cronologiaDe(tx, id));
  assert.deepEqual(ev.map((e) => e.tipo).sort(), ["ingreso", "sueldo"], "al agregarlo quedan su ingreso y su sueldo de ingreso");
  assert.equal(ev.find((e) => e.tipo === "ingreso").fecha, "2024-03-01");
  assert.equal(ev.find((e) => e.tipo === "ingreso").quien, "Ana Anota");

  // Cambiar el cargo y el sueldo desde una fecha.
  await leer(empresa, (tx) => cambiarEmpleado(tx, id, leerDatosEmpleado(fd({ nombre: "María Pérez", cedula: "00112345678", cargo: "Supervisora", fecha_ingreso: "2024-03-01", sueldo: "30000", desde: "2025-01-15" }))));
  ev = await leer(empresa, (tx) => cronologiaDe(tx, id));
  const cargo = ev.find((e) => e.tipo === "cargo");
  assert.deepEqual([cargo.fecha, cargo.antes, cargo.despues], ["2025-01-15", "Cajera", "Supervisora"]);
  const sueldo = ev.find((e) => e.tipo === "sueldo" && e.antes);
  assert.deepEqual([sueldo.antes, sueldo.despues], ["25000.00", "30000.00"]);
  // Guardar sin cambiar nada no anota nada.
  const antes = ev.length;
  await leer(empresa, (tx) => cambiarEmpleado(tx, id, leerDatosEmpleado(fd({ nombre: "María Pérez", cedula: "00112345678", cargo: "Supervisora", fecha_ingreso: "2024-03-01", sueldo: "30000" }))));
  assert.equal((await leer(empresa, (tx) => cronologiaDe(tx, id))).length, antes);

  // Vacaciones y nota.
  await leer(empresa, (tx) => anotarEvento(tx, empresa, id, fd({ tipo: "vacaciones", fecha: "2025-07-01", hasta: "2025-07-14", detalle: "Primeras" })));
  await leer(empresa, (tx) => anotarEvento(tx, empresa, id, fd({ tipo: "nota", fecha: "2025-08-01", detalle: "Llegó tarde dos veces" })));
  await assert.rejects(leer(empresa, (tx) => anotarEvento(tx, empresa, id, fd({ tipo: "vacaciones", fecha: "2025-07-10", hasta: "2025-07-01" }))), /antes de empezar/);
  await assert.rejects(leer(empresa, (tx) => anotarEvento(tx, empresa, id, fd({ tipo: "nota", fecha: "2025-08-01", detalle: "" }))), /nota/);
  ev = await leer(empresa, (tx) => cronologiaDe(tx, id));
  assert.equal(ev.find((e) => e.tipo === "vacaciones").detalle, "Del 01/07/2025 al 14/07/2025. Primeras");

  // Salida: no se borra, queda como salió.
  await assert.rejects(leer(empresa, (tx) => marcarSalida(tx, id, fd({ salio: "2023-01-01" }))), /antes de su ingreso/);
  await leer(empresa, (tx) => marcarSalida(tx, id, fd({ salio: "2025-09-30", motivo: "Renuncia" })));
  await assert.rejects(leer(empresa, (tx) => marcarSalida(tx, id, fd({ salio: "2025-10-01" }))), /Ya salió/);
  let lista = await leer(empresa, (tx) => listarEmpleados(tx));
  assert.equal(lista.length, 1);
  assert.equal(lista[0].salio, "2025-09-30");
  assert.equal(lista[0].motivo_salida, "Renuncia");
  ev = await leer(empresa, (tx) => cronologiaDe(tx, id));
  assert.equal(ev.find((e) => e.tipo === "salida").detalle, "Renuncia");

  // Volver a ingresar: su ingreso pasa a ser el nuevo y la historia sigue.
  await assert.rejects(leer(empresa, (tx) => reingresar(tx, id, fd({ ingreso: "2025-01-01" }))), /antes de su salida/);
  await leer(empresa, (tx) => reingresar(tx, id, fd({ ingreso: "2026-02-01" })));
  lista = await leer(empresa, (tx) => listarEmpleados(tx));
  assert.deepEqual([lista[0].salio, lista[0].fecha_ingreso], [null, "2026-02-01"]);
  ev = await leer(empresa, (tx) => cronologiaDe(tx, id));
  assert.ok(ev.some((e) => e.tipo === "reingreso" && e.fecha === "2026-02-01"));
  assert.ok(ev.some((e) => e.tipo === "salida"), "la salida anterior sigue en su historia");
});

test("la cronología no se cambia ni se borra: la aplicación no tiene el permiso y, aun siendo dueño, la base lo rechaza", conBase, async () => {
  const [e] = await leer(empresa, (tx) => listarEmpleados(tx));
  const [ev] = await leer(empresa, (tx) => cronologiaDe(tx, e.id));
  await assert.rejects(leer(empresa, (tx) => tx`UPDATE empleados_eventos SET detalle = 'otra cosa' WHERE id = ${ev.id}`), /permission denied/);
  const comoDueno = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`; return fn(tx); });
  await assert.rejects(comoDueno((tx) => tx`UPDATE empleados_eventos SET detalle = 'otra cosa' WHERE id = ${ev.id}`), /no se cambia/);
  await assert.rejects(comoDueno((tx) => tx`DELETE FROM empleados_eventos WHERE id = ${ev.id}`), /no se cambia/);
});

test("cédula repetida: se avisa, y si el empleado ya salió, se dice cómo volver a ingresarlo", conBase, async () => {
  await assert.rejects(leer(empresa, (tx) => agregarEmpleado(tx, empresa, leerDatosEmpleado(fd({ nombre: "Otra María", cedula: "001-1234567-8" })))), /ya está registrado con esa cédula/);
  const id2 = await leer(empresa, (tx) => agregarEmpleado(tx, empresa, leerDatosEmpleado(fd({ nombre: "José Ramírez", cedula: "00100000011", cargo: "Almacén" }))));
  await leer(empresa, (tx) => marcarSalida(tx, id2, fd({ salio: "2025-12-01" })));
  await assert.rejects(leer(empresa, (tx) => agregarEmpleado(tx, empresa, leerDatosEmpleado(fd({ nombre: "José R.", cedula: "00100000011" })))), /usa «Volver a ingresar»/);
  // Cambiar a otro empleado a la cédula de José también se rechaza.
  const [maria] = (await leer(empresa, (tx) => listarEmpleados(tx))).filter((x) => x.nombre === "María Pérez");
  await assert.rejects(leer(empresa, (tx) => cambiarEmpleado(tx, maria.id, leerDatosEmpleado(fd({ nombre: "María Pérez", cedula: "00100000011" })))), /ya está registrado/);
});

test("otra empresa no ve los empleados ni su cronología", conBase, async () => {
  assert.equal((await leer(otra, (tx) => listarEmpleados(tx))).length, 0);
  const [{ n }] = await leer(otra, (tx) => tx`SELECT count(*)::int AS n FROM empleados_eventos`);
  assert.equal(n, 0);
});

test("cargar empleados desde el levantamiento o la ficha agrega y completa, pero no borra ni cambia a los que ya estaban", conBase, async () => {
  const antes = await leer(empresa, (tx) => listarEmpleados(tx));
  await leer(empresa, (tx) => guardarEmpleados(tx, empresa, leerEmpleados(fd({
    p0_nombre: "María Pérez", p0_cedula: "00112345678", p0_cargo: "Otro cargo que no debe pisar", p0_sueldo: "1",
    p1_nombre: "Luisa Gómez", p1_cargo: "Limpieza", p1_fecha_ingreso: "2025-05-05", p1_sueldo: "18000",
  }))));
  const despues = await leer(empresa, (tx) => listarEmpleados(tx));
  assert.equal(despues.length, antes.length + 1, "solo se agregó Luisa");
  const maria = despues.find((x) => x.nombre === "María Pérez");
  assert.equal(maria.cargo, "Supervisora", "lo ya escrito no se pisa");
  assert.equal(maria.sueldo, "30000.00");
  const luisa = despues.find((x) => x.nombre === "Luisa Gómez");
  const ev = await leer(empresa, (tx) => cronologiaDe(tx, luisa.id));
  assert.ok(ev.some((e) => e.tipo === "ingreso" && e.fecha === "2025-05-05"));
  // Repetir la carga no duplica.
  await leer(empresa, (tx) => guardarEmpleados(tx, empresa, leerEmpleados(fd({ p0_nombre: "luisa  gómez", p0_cargo: "Limpieza" }))));
  assert.equal((await leer(empresa, (tx) => listarEmpleados(tx))).length, despues.length);
});

test("al borrar la empresa se borra también su cronología (no se queda a medias)", conBase, async () => {
  const [{ id: firma }] = await sql`SELECT firma_id AS id FROM empresas WHERE id = ${empresa}`;
  const [{ id: temporal }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Temporal Emp SRL', '130000023', ${firma}) RETURNING id`;
  await leer(temporal, (tx) => agregarEmpleado(tx, temporal, leerDatosEmpleado(fd({ nombre: "Temporal", cargo: "X" }))));
  await sql`DELETE FROM empresas WHERE id = ${temporal}`;
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM empleados_eventos WHERE empresa_id = ${temporal}`;
  assert.equal(n, 0);
});
