// Reconstrucción 10c: la bienvenida del cliente (el chat con clientes se quitó el 10-dic-2026). Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let firma, uno, otro, bienvenida;

before(async () => {
  if (!sql) return;
  bienvenida = await import("../lib/bienvenida.ts");
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma bienvenida ${marca}`}) RETURNING id`;
  [{ id: uno }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_persona) VALUES ('Cliente Uno SRL', ${firma}, 'juridica') RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_persona) VALUES ('Cliente Dos', ${firma}, 'fisica') RETURNING id`;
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

test("la bienvenida muestra lo que le toca a cada cliente, y deja de salir a los 60 días", conBase, async () => {
  await bienvenida.guardarListas(firma, { todos: "Cédula\n\n Logo ", juridica: "Registro mercantil", fisica: "Foto del local", prospecto: "Formulario de datos" });
  assert.deepEqual(await bienvenida.documentosDeBienvenida(firma, uno, "2026-12-09"), ["Cédula", "Logo", "Registro mercantil"]);
  assert.deepEqual(await bienvenida.documentosDeBienvenida(firma, otro, "2026-12-09"), ["Cédula", "Logo", "Foto del local"]);
  await sql`UPDATE empresas SET fecha_inicio_contrato = '2026-01-01' WHERE id = ${uno}`;
  assert.deepEqual(await bienvenida.documentosDeBienvenida(firma, uno, "2026-12-09"), []);
  await sql`UPDATE empresas SET estado_cliente = 'prospecto' WHERE id = ${uno}`;
  assert.ok((await bienvenida.documentosDeBienvenida(firma, uno, "2026-12-09")).includes("Formulario de datos"));
});
