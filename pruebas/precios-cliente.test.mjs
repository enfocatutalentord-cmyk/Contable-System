// Formatos de Patricia, entrega 3: precios por cliente con plazo.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { avisosDePrecios, ponerPrecio, preciosDeClientes, quitarPrecio } from "../lib/precios-cliente.ts";

const sql = postgres(process.env.DATABASE_URL, { max: 1, onnotice: () => {} });
after(() => sql.end());
let eid, cliente;
const HOY = new Date().toLocaleDateString("en-CA", { timeZone: "America/Santo_Domingo" });
const dias = (n) => new Date(Date.parse(HOY) + n * 86400000).toISOString().slice(0, 10);
const en = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${eid}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const vigente = () => en(async (tx) => (await tx`SELECT categoria_vigente(clientes) AS c FROM clientes WHERE id = ${cliente}`)[0].c);

before(async () => {
  const [f] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma precios temporales ${Date.now()}`}) RETURNING id`;
  [{ id: eid }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Precios temporales (prueba)', ${f.id}) RETURNING id`;
  cliente = await en(async (tx) => (await tx`INSERT INTO clientes (empresa_id, nombre, categoria) VALUES (${eid}, 'Cliente Uno', 'mediana') RETURNING id`)[0].id);
});

test("el precio temporal rige hasta su fecha y avisa; quitarlo vuelve a lo normal", async () => {
  await en((tx) => ponerPrecio(tx, { clientes: [cliente], categoria: "pequena", monto: null, hasta: dias(10), hoy: HOY }));
  assert.equal(await vigente(), "pequena");
  assert.match((await en((tx) => avisosDePrecios(tx, HOY)))[0].texto, /terminan el/);
  assert.equal((await en((tx) => preciosDeClientes(tx))).find((c) => c.id === cliente).especial, "pequena");
  await en((tx) => quitarPrecio(tx, cliente));
  assert.equal(await vigente(), "mediana");
  assert.equal((await en((tx) => avisosDePrecios(tx, HOY))).length, 0);
});

test("pasada la fecha vuelve solo y se avisa que volvió", async () => {
  await en((tx) => tx`UPDATE clientes SET categoria_especial = 'grande', categoria_especial_hasta = ${dias(-2)} WHERE id = ${cliente}`);
  assert.equal(await vigente(), "mediana");
  assert.match((await en((tx) => avisosDePrecios(tx, HOY)))[0].texto, /terminaron el .*Mediana/);
});

test("pide clientes, qué poner y una fecha que no haya pasado", async () => {
  const poner = (d) => en((tx) => ponerPrecio(tx, { clientes: [cliente], categoria: "pequena", monto: null, hasta: dias(5), hoy: HOY, ...d }));
  await assert.rejects(poner({ clientes: [] }), /al menos un cliente/);
  await assert.rejects(poner({ categoria: null }), /categoría o escribe/);
  await assert.rejects(poner({ hasta: dias(-1) }), /hasta cuándo/);
  await assert.rejects(poner({ categoria: null, monto: "1000.00" }), /iguala activa/);
});
