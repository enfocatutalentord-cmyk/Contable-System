// Ajustes del 11-dic, entrega 5: gastos por tipo de negocio y manual en el PDF de bienvenida, y vacaciones por empleado. Crea su firma y la borra.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import postgres from "postgres";
import { datosBienvenida, guardarManual, guardarTipoNegocio, manualDe, ponerTipoNegocio, tiposNegocio } from "../lib/bienvenida.ts";
import { avisoVacaciones, vacacionesDe } from "../lib/vacaciones.ts";

const emp = (ingreso, tomadas = null) => ({ nombre: "Ana", cedula: "", ingreso, sueldo: "23830.00", tomadas });

test("vacaciones: 14 días al año y 18 desde los cinco, con el salario diario entre 23.83", () => {
  const a = vacacionesDe(emp("2025-01-10"), "2026-12-12");
  assert.deepEqual([a.estado, a.anios, a.dias, a.monto, a.cumplidas], ["pronto", 2, 14, 1400000n, "2027-01-10"]);
  const b = vacacionesDe(emp("2021-03-01"), "2026-12-12");
  assert.deepEqual([b.estado, b.anios, b.dias], ["toca", 5, 18]);
  assert.equal(vacacionesDe(emp("2026-06-01"), "2026-12-12").estado, "primer_anio");
  assert.equal(vacacionesDe(emp(null), "2026-12-12").estado, "sin_fecha");
});

test("vacaciones: el aviso sale desde 30 días antes y se quita al anotarlas", () => {
  const hoy = "2026-12-12";
  assert.match(avisoVacaciones(vacacionesDe(emp("2025-12-20"), hoy), hoy).texto, /le tocan 14 días/);
  assert.equal(avisoVacaciones(vacacionesDe(emp("2025-12-20", "2026-12-01"), hoy), hoy), null);
  assert.equal(avisoVacaciones(vacacionesDe(emp("2025-03-01"), hoy), hoy), null, "lo de hace más de 60 días ya no insiste");
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
let firma, cliente;

before(async () => {
  if (!sql) return;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma bienvenida ${Date.now()}`}) RETURNING id`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Salón de prueba SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("la bienvenida toma la lista de su tipo de negocio y el manual tiene que ser un PDF", conBase, async () => {
  await guardarTipoNegocio(firma, { id: null, nombre: "Salón de belleza", gastos: "Productos de cabello\n\nEnergía eléctrica" });
  await assert.rejects(guardarTipoNegocio(firma, { id: null, nombre: "salón de belleza", gastos: "" }), /Ya hay/);
  const [t] = await tiposNegocio(firma);
  await ponerTipoNegocio(firma, cliente, t.id);
  const d = await datosBienvenida(cliente);
  assert.deepEqual([d.negocio, d.gastos], ["Salón de belleza", ["Productos de cabello", "Energía eléctrica"]]);
  await assert.rejects(guardarManual(firma, "x.pdf", new Uint8Array([1, 2, 3])), /PDF/);
  const manual = await PDFDocument.create();
  manual.addPage([100, 100]);
  await guardarManual(firma, "manual.pdf", await manual.save());
  assert.equal((await manualDe(firma)).nombre, "manual.pdf");
});
