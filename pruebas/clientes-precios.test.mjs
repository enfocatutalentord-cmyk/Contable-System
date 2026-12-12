// Ajustes del 11-dic, entrega 4: la iguala sale de la lista según la categoría, el emprendedor pasa solo a los 6 meses, el precio bajo se
// avisa y un cambio de la lista se puede llevar a los clientes. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { actualizarCondiciones, guardarCondiciones, leerCondiciones } from "../lib/condiciones.ts";
import { afectadosPorPrecio, aplicarPrecio, cotejoDeCliente, igualasBajoLista, plazoEmprendedor } from "../lib/condiciones-precio.ts";
import { guardarPrecios } from "../lib/precios.ts";
import { hoyISO } from "../lib/montos.ts";
import { periodoDe, sumarMeses } from "../lib/igualas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
const SERVICIO = "11111111-1111-4111-8111-111111111111";
const HOY = hoyISO();
const MES = periodoDe(HOY);

test("condiciones: sin monto pactado basta la categoría; el emprendedor pide a cuál pasa", () => {
  const c = leerCondiciones(fd({ cond_servicio: SERVICIO, cond_categoria: "pequena" }), "2026-12-01");
  assert.equal(c.iguala.monto, "");
  assert.equal(c.iguala.categoria, "pequena");
  assert.match(leerCondiciones(fd({ cond_servicio: SERVICIO }), "2026-12-01"), /categoría de precio/);
  assert.match(leerCondiciones(fd({ cond_servicio: SERVICIO, cond_categoria: "emprendedor" }), "2026-12-01"), /a qué categoría pasa/);
  assert.match(leerCondiciones(fd({ cond_servicio: SERVICIO, cond_categoria: "pequena", cond_descuento_monto: "100" }), "2026-12-01"), /hasta cuándo/);
});

test("el emprendedor lo es seis meses: el séptimo ya es de su categoría", () => {
  assert.deepEqual(plazoEmprendedor("2026-12-15"), { periodo: "202706", hasta: "2027-05-31" });
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, servicio, cliente;

const tx2 = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx, (e) => tx`SELECT set_config('app.empresa_id', ${e}, true)`);
});
const enPropia = (fn) => tx2(async (tx, en) => { await en(propia); return fn(tx, en); });
const acuerdo = async () => (await enPropia((tx) => tx`
  SELECT a.id, a.monto::text, a.cambios, a.tarifa_especial::text AS tarifa, c.id AS cliente_id, categoria_vigente(c) AS categoria, c.categoria_despues AS despues
    FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id`))[0];

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-precios-${marca}@x.do`}, 'Ana Precios', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma precios ${marca}`}) RETURNING id`;
  [{ id: propia }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Precios SRL', ${firma}) RETURNING id`;
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Cliente Precios SRL', '130000042', ${firma}) RETURNING id`;
  await enPropia(async (tx) => {
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio) VALUES (${propia}, 'Registros contables mensuales', 0) RETURNING id`;
    await guardarPrecios(tx, propia, servicio, { desde: "2026-01-01", precios: { emprendedor: "3000.00", pequena: "5000.00", mediana: "8000.00" } });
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
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("al crear el emprendedor, el precio sale de la lista y queda puesto el de después", conBase, async () => {
  const condiciones = leerCondiciones(fd({ cond_servicio: servicio, cond_categoria: "emprendedor", cond_despues: "pequena", cond_inicio: HOY }), HOY);
  await tx2((tx, en) => guardarCondiciones(tx, en, { clienteEmpresaId: cliente, propiaId: propia, condiciones }));
  const a = await acuerdo();
  assert.deepEqual([a.monto, a.categoria, a.despues], ["3000.00", "emprendedor", "pequena"]);
  assert.deepEqual(a.cambios, [{ periodo: sumarMeses(MES, 6), monto: "5000.00" }]);
});

test("pasado el plazo se le cobra con la categoría siguiente", conBase, async () => {
  const a = await acuerdo();
  const [r] = await enPropia(async (tx) => {
    await tx`UPDATE clientes SET emprendedor_hasta = ${HOY}::date - 1 WHERE id = ${a.cliente_id}`;
    return tx`SELECT categoria_vigente(clientes) AS c FROM clientes WHERE id = ${a.cliente_id}`;
  });
  assert.equal(r.c, "pequena");
});

test("un precio pactado por debajo de la lista se avisa y sale en el cotejo", conBase, async () => {
  const a = await acuerdo();
  const condiciones = leerCondiciones(fd({ cond_servicio: servicio, cond_categoria: "mediana", cond_monto: "6000" }), HOY);
  await tx2((tx, en) => actualizarCondiciones(tx, en, { clienteEmpresaId: cliente, propiaId: propia, acuerdoId: a.id, condiciones, autoriza: false }));
  const b = await acuerdo();
  assert.equal(b.monto, "3000.00", "el precio inicial se conserva");
  assert.equal(b.cambios.find((c) => c.periodo === MES).monto, "6000.00");
  const bajo = await enPropia((tx) => igualasBajoLista(tx, HOY));
  assert.deepEqual(bajo.map((x) => [x.monto, x.lista, x.empresaId]), [["6000.00", "8000.00", cliente]]);
  const c = await enPropia((tx) => cotejoDeCliente(tx, a.cliente_id, HOY));
  assert.deepEqual([c.pactado, c.lista, c.bajo], ["6000.00", "8000.00", true]);
});

test("al cambiar la lista se aplica a quien se marque, desde el mes elegido", conBase, async () => {
  await enPropia((tx) => guardarPrecios(tx, propia, servicio, { desde: HOY, precios: { mediana: "9000.00" } }));
  const [x] = await enPropia((tx) => afectadosPorPrecio(tx, servicio, HOY));
  assert.deepEqual([x.actual, x.nuevo], ["6000.00", "9000.00"]);
  await assert.rejects(enPropia((tx) => aplicarPrecio(tx, { servicioId: servicio, acuerdos: [x.acuerdoId], desde: sumarMeses(MES, -1), hoy: HOY })), /desde qué mes/);
  const desde = sumarMeses(MES, 1);
  assert.equal(await enPropia((tx) => aplicarPrecio(tx, { servicioId: servicio, acuerdos: [x.acuerdoId], desde, hoy: HOY })), 1);
  assert.equal((await acuerdo()).cambios.find((c) => c.periodo === desde).monto, "9000.00");
});
