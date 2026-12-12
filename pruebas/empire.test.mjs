// Ajustes del 11-dic-2026: Empire es la matriz y queda puesta sola, con todos los clientes en su facturación.
import assert from "node:assert/strict";
import { after, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
let cierre = async () => {};
after(async () => { await cierre(); await sql?.end(); });

test("sin empresa que factura, se crea la de la firma una sola vez y los clientes quedan para facturar", { skip: !sql && "sin DATABASE_URL" }, async () => {
  const { asegurarEmpire } = await import("../lib/empire.ts");
  const { db } = await import("../lib/db.ts");
  cierre = () => db().end();
  const rnc = String(100000000 + (Date.now() % 800000000));
  const [{ id: firma }] = await sql`INSERT INTO firmas (nombre, rnc) VALUES (${`Matriz ${rnc}`}, ${rnc}) RETURNING id`;
  const [{ id: usuario }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`m${rnc}@prueba.test`}, 'Dueña', 'x') RETURNING id`;
  const [{ id: cliente }] = await sql`INSERT INTO empresas (firma_id, nombre) VALUES (${firma}, 'Cliente Uno SRL') RETURNING id`;
  const [a, b] = await Promise.all([asegurarEmpire(firma, usuario), asegurarEmpire(firma, usuario)]);
  assert.equal(a, b);
  const propias = await sql`SELECT id, lleva_contabilidad FROM empresas WHERE firma_id = ${firma} AND rnc = ${rnc}`;
  assert.deepEqual(propias.map((p) => [p.id, p.lleva_contabilidad]), [[a, true]]);
  const facturables = await sql`SELECT empresa_vinculada_id AS v FROM clientes WHERE empresa_id = ${a}`;
  assert.deepEqual(facturables.map((c) => c.v), [cliente]);
});
