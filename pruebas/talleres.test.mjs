import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { calcular, estadoVisible } from "../lib/talleres-calculo.ts";
import * as t from "../lib/talleres.ts";

// Fase 3, entrega 14: la hoja «Costos del curso» y los talleres en la base.

const linea = (concepto, como, monto) => ({ concepto, como, monto });
const curso = { sesiones: 4, cupo: 20, cobro: "persona", precio: "5000.00", margen: "40.00", lineas: [
  linea("Materiales", "una_vez", "3000.00"), linea("Local", "sesion", "2500.00"), linea("Facilitación", "taller", "5000.00"),
] };

test("la hoja multiplica por sesión, suma y proyecta", () => {
  const r = calcular(curso);
  assert.equal(r.costo, 1800000n); // 3,000 + 4 × 2,500 + 5,000 = 18,000
  assert.equal(r.porEstudiante, 90000n);
  assert.equal(r.sugerido, 150000n); // 900 ÷ (1 − 0.40)
  assert.equal(r.ingreso, 10000000n);
  assert.equal(r.utilidad, 8200000n);
  assert.equal(r.margenReal, 82);
  assert.equal(r.equilibrio, 4); // 18,000 ÷ 5,000 = 3.6
});

test("un costo en porcentaje sale del propio ingreso", () => {
  const r = calcular({ ...curso, margen: "0", lineas: [...curso.lineas, linea("Comisión", "porcentaje", "10.00")] });
  assert.equal(r.costo, 2800000n); // 18,000 + 10 % de 100,000
  assert.equal(r.sugerido, 100000n); // 900 ÷ (1 − 0.10)
  assert.equal(r.equilibrio, 4); // 18,000 ÷ 4,500
});

test("sin cupo o con margen imposible no inventa un precio; por grupo el ingreso es el precio", () => {
  assert.equal(calcular({ ...curso, cupo: 0 }).sugerido, null);
  assert.equal(calcular({ ...curso, cupo: 0 }).porEstudiante, null);
  assert.equal(calcular({ ...curso, margen: "99", lineas: [...curso.lineas, linea("x", "porcentaje", "5")] }).sugerido, null);
  const g = calcular({ ...curso, cobro: "grupo", precio: "30000" });
  assert.equal(g.ingreso, 3000000n);
  assert.equal(g.equilibrio, null);
});

test("el estado que se ve sale de las fechas", () => {
  const f = ["2027-01-10", "2027-01-17"];
  assert.equal(estadoVisible("abierto", f, "2027-01-09"), "abierto");
  assert.equal(estadoVisible("abierto", f, "2027-01-10"), "en_curso");
  assert.equal(estadoVisible("abierto", f, "2027-01-18"), "realizado");
  assert.equal(estadoVisible("programado", f, "2027-02-01"), "programado");
});

// ───────────── En la base ─────────────
const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { onnotice: () => {} }) : null;
let empresa, otra, usuario;
const como = (e, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${e}, true), set_config('app.usuario_id', ${usuario}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const fd = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const taller = (nombre) => fd({ nombre, sesiones: "2", cupo: "10", precio_base: "4,000", modalidades: ["presencial"] });

before(async () => {
  if (!sql) return;
  const marca = Date.now();
  [{ id: usuario }] = await sql`INSERT INTO usuarios (nombre, email, clave_hash) VALUES ('Talleres', ${`talleres${marca}@prueba.test`}, 'x') RETURNING id`;
  const [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma Talleres ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES (${`Talleres ${marca}`}, ${firma}) RETURNING id`;
  [{ id: otra }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES (${`Otra ${marca}`}, ${firma}) RETURNING id`;
});
after(async () => { await sql?.end(); });

test("talleres, ediciones, equipo y costos", { skip: !url }, async () => {
  const id = await como(empresa, (tx) => t.guardarTaller(tx, empresa, null, taller("Contabilidad básica")));
  await assert.rejects(como(empresa, (tx) => t.guardarTaller(tx, empresa, null, taller("contabilidad BÁSICA"))), /Ya hay un taller/);
  // Otra empresa no lo ve ni puede programarlo.
  assert.equal((await como(otra, (tx) => t.talleresDe(tx))).length, 0);
  await assert.rejects(como(otra, (tx) => t.crearEdicion(tx, otra, id, fd({ fecha: ["2027-01-10"], cupo: "5", reserva: "0" }))), /taller activo/);

  await assert.rejects(como(empresa, (tx) => t.crearEdicion(tx, empresa, id, fd({ fecha: ["2027-02-31"], cupo: "5", reserva: "0" }))), /fechas/);
  const primera = await como(empresa, (tx) => t.crearEdicion(tx, empresa, id, fd({ fecha: ["2027-01-17", "2027-01-10"], cupo: "10", reserva: "1,500" })));
  const [e] = await como(empresa, (tx) => t.edicionesDe(tx, { id: primera }));
  assert.deepEqual([e.nombre, e.precio, e.fechas], ["Enero 2027", "4000.00", ["2027-01-10", "2027-01-17"]]);

  await como(empresa, (tx) => t.partirDelExcel(tx, empresa, primera));
  await como(empresa, (tx) => t.guardarRol(tx, empresa, null, fd({ nombre: "Facilitadora", cobra: "sesion", monto: "3000" })));
  await como(empresa, (tx) => t.guardarRol(tx, empresa, null, fd({ nombre: "Socia", cobra: "reparto" })));
  const roles = await como(empresa, (tx) => t.rolesDe(tx));
  for (const r of roles) await como(empresa, (tx) => t.agregarPersona(tx, empresa, fd({ nombre: r.nombre === "Socia" ? "Bea" : "Ana", rol: r.id })));
  const personas = await como(empresa, (tx) => t.personasDe(tx));
  for (const p of personas) await como(empresa, (tx) => t.asignarPersona(tx, empresa, primera, p.id));

  let costos = await como(empresa, (tx) => t.costosDe(tx, primera));
  // La facilitadora ocupa el lugar de la línea de honorarios; la socia no entra como gasto.
  assert.ok(!costos.some((c) => c.concepto === "Honorarios del facilitador"));
  assert.deepEqual(costos.filter((c) => c.personaId).map((c) => [c.concepto, c.como, c.monto]), [["Facilitadora: Ana", "sesion", "3000.00"]]);
  assert.equal(costos.length, 12);

  // Guardar la hoja: quitar la línea de una persona la saca del equipo; la socia se queda.
  const sin = costos.filter((c) => !c.personaId);
  await como(empresa, (tx) => t.guardarCostos(tx, empresa, primera, fd({
    concepto: sin.map((c) => c.concepto), como: sin.map((c) => c.como), monto: sin.map((c, i) => (i === 0 ? "1,000" : "0")), persona: sin.map(() => ""), precio: "5000", margen: "30", cupo: "12",
  })));
  assert.deepEqual((await como(empresa, (tx) => t.equipoDeEdicion(tx, primera))).map((p) => p.nombre), ["Bea"]);

  const segunda = await como(empresa, (tx) => t.crearEdicion(tx, empresa, id, fd({ fecha: ["2027-03-07"], cupo: "10", reserva: "0" })));
  assert.equal((await como(empresa, (tx) => t.edicionAnterior(tx, segunda))).id, primera);
  await como(empresa, (tx) => t.copiarAnterior(tx, empresa, segunda));
  costos = await como(empresa, (tx) => t.costosDe(tx, segunda));
  assert.equal(costos[0].monto, "1000.00");
  assert.equal((await como(empresa, (tx) => t.edicionesDe(tx, { id: segunda })))[0].precio, "5000.00");

  const cal = await como(empresa, (tx) => t.calendarioDeTalleres(tx, "2027-01-01", "2027-01-31"));
  assert.deepEqual(cal.map((f) => [f.fecha, f.numero, f.total]), [["2027-01-10", 1, 2], ["2027-01-17", 2, 2]]);

  await assert.rejects(como(empresa, (tx) => t.eliminarTaller(tx, id)), /inactivarlo/);
  await como(empresa, (tx) => t.cambiarEstadoEdicion(tx, primera, "abierto"));
  await assert.rejects(como(empresa, (tx) => t.eliminarEdicion(tx, primera)), /cancelar/);
  await como(empresa, (tx) => t.eliminarEdicion(tx, segunda));
});
