import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { historialDeSueldos, leerTramos, periodosDe, resumenDe, subtotal, tramosDe } from "../lib/desglose-sueldo.ts";
import { agregarEmpleado, cambiarEmpleado, leerDatosEmpleado } from "../lib/empleados-gestion.ts";
import { calcular, leerEntrada } from "../lib/prestaciones.ts";
import { empleadosConVacaciones } from "../lib/vacaciones.ts";

// Entrega 14: el desglose del sueldo que usan la Navidad, las vacaciones y las prestaciones.
const c = (desde, sueldo) => ({ desde, sueldo, motivo: null });
const fd = (campos) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};

test("el ejemplo de la especificación: 5 meses a 17,000 y 2 a 18,000 son 121,000", () => {
  const t = tramosDe([c("2024-01-01", "17000.00"), c("2026-06-01", "18000.00")], "2026-01-01", "2026-07-31");
  assert.deepEqual(t.map((x) => [x.meses, x.dias, x.sueldo]), [[5, 0, 1700000n], [2, 0, 1800000n]]);
  assert.deepEqual(t.map(subtotal), [8500000n, 3600000n]);
  const r = resumenDe(t);
  assert.equal(r.total, 12100000n);
  assert.equal(r.promedio, 1728571n);
});

test("un cambio a mitad de mes no agrega ni quita días al período", () => {
  const t = tramosDe([c("2020-01-01", "30000.00"), c("2026-06-15", "33000.00")], "2026-01-01", "2026-12-31");
  assert.equal(t.reduce((s, x) => s + x.meses * 30 + x.dias, 0), 360);
});

test("antes de la primera anotación vale el primer sueldo, y con dos del mismo día manda la última", () => {
  assert.deepEqual(tramosDe([c("2026-03-01", "20000.00")], "2026-01-01", "2026-03-31").map((x) => [x.meses, x.sueldo]), [[3, 2000000n]]);
  assert.deepEqual(periodosDe([c("2026-01-01", "1.00"), c("2026-01-01", "2.00")]).map((p) => p.sueldo), ["2.00"]);
  assert.deepEqual(periodosDe([c("2026-04-01", "2.00"), c("2026-01-01", "1.00")]).map((p) => p.hasta), ["2026-03-31", null]);
  assert.deepEqual(tramosDe([], "2026-01-01", "2026-12-31"), []);
});

test("las filas escritas a mano", () => {
  assert.deepEqual(leerTramos([{ meses: "5", dias: "", sueldo: "17,000" }, { meses: "", dias: "", sueldo: "" }]), [{ meses: 5, dias: 0, sueldo: 1700000n }]);
  assert.equal(leerTramos([{ meses: "2.5", dias: "", sueldo: "1" }]), null);
  assert.equal(leerTramos([{ meses: "1", dias: "31", sueldo: "1" }]), null);
});

const base = { nombre: "Ana", ingreso: "2020-01-01", termino: "2026-12-31", sueldo: "20000", promedio: "18000", terminacion: "desahucio", vacaciones_pendientes: "1" };
const concepto = (r, k) => r.conceptos.find((x) => x.clave === k).monto;

test("la base elegida: por ley el promedio para la cesantía y el último sueldo para las vacaciones", () => {
  const ley = calcular(leerEntrada(fd(base)));
  const ultimo = calcular(leerEntrada(fd({ ...base, base_cesantia: "ultimo" })));
  const vac = calcular(leerEntrada(fd({ ...base, base_vacaciones: "promedio" })));
  assert.ok(Number(concepto(ultimo, "cesantia")) > Number(concepto(ley, "cesantia")));
  assert.ok(Number(concepto(vac, "vacaciones")) < Number(concepto(ley, "vacaciones")));
  assert.equal(concepto(ultimo, "vacaciones"), concepto(ley, "vacaciones"));
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, empresa;
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-desg-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  const [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma desg ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Desglose SRL', '130000023', ${firma}) RETURNING id`;
});
after(async () => {
  if (!sql) return;
  await sql`DELETE FROM empresas WHERE id = ${empresa}`;
  await sql`DELETE FROM firmas WHERE nombre = ${`Firma desg ${marca}`}`;
  await sql.end();
});

test("el historial sale de la ficha, con su motivo, y alimenta las vacaciones con promedio", conBase, async () => {
  await leer(async (tx) => {
    const datos = { nombre: "Luis", cargo: "Cajero", fecha_ingreso: "2024-01-01" };
    const id = await agregarEmpleado(tx, empresa, leerDatosEmpleado(fd({ ...datos, sueldo: "17000" })));
    await cambiarEmpleado(tx, id, leerDatosEmpleado(fd({ ...datos, sueldo: "18000", desde: "2026-06-01", motivo: "Aumento anual" })));
    const h = (await historialDeSueldos(tx)).get(id);
    assert.deepEqual(h.map((x) => [x.desde, x.sueldo, x.motivo]), [["2024-01-01", "17000.00", "Sueldo de ingreso"], ["2026-06-01", "18000.00", "Aumento anual"]]);
    const [ultimo] = await empleadosConVacaciones(tx);
    const [promedio] = await empleadosConVacaciones(tx, "promedio", "2026-12-31");
    assert.equal(ultimo.sueldo, "18000.00");
    assert.equal(promedio.sueldo, "17583.33"); // 5 meses a 17,000 y 7 a 18,000
  });
});
