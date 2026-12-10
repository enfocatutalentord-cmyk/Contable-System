// Pendientes 10-dic · C: archivos grandes que suben por partes y se vuelven a armar.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { PARTE, TIPO_SUBIDA, MB } from "../lib/limites.ts";
import { enPartes } from "../lib/descarga.ts";

const sql = postgres(process.env.DATABASE_URL, { onnotice: () => {} });
let ana, otro, subidas, expediente, db;
before(async () => {
  subidas = await import("../lib/subidas.ts");
  expediente = await import("../lib/expediente.ts");
  db = await import("../lib/db.ts");
  [{ id: ana }] = await sql`INSERT INTO usuarios (nombre, email, clave_hash) VALUES ('Ana', ${`sub-${randomUUID()}@prueba.test`}, 'x') RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO usuarios (nombre, email, clave_hash) VALUES ('Otro', ${`sub-${randomUUID()}@prueba.test`}, 'x') RETURNING id`;
});
after(async () => {
  await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${otro})`;
  await sql.end();
  await db.db().end();
});

const grande = new Uint8Array(7 * MB).map((_, i) => i % 251);
grande.set([0x25, 0x50, 0x44, 0x46]); // %PDF
async function subir(quien) {
  const id = randomUUID();
  for (let n = 0; n * PARTE < grande.length; n++) await subidas.guardarParte(quien, id, n, grande.subarray(n * PARTE, (n + 1) * PARTE));
  return id;
}

test("un archivo de 7 MB llega por partes y se arma igual en el formulario", async () => {
  const fd = new FormData();
  fd.append("archivos", new File([await subir(ana)], "contrato.pdf", { type: TIPO_SUBIDA }));
  fd.append("archivos", new File(["%PDF chico"], "otro.pdf"));
  await subidas.traerSubidas(fd, ana);
  const lista = await expediente.leerArchivos(fd);
  assert.deepEqual(lista.map((a) => a.nombre), ["contrato.pdf", "otro.pdf"]);
  assert.ok(Buffer.from(lista[0].bytes).equals(Buffer.from(grande)));
});

test("nadie más puede usar lo que subió otra persona, y las partes se borran al usarlas", async () => {
  const id = await subir(ana);
  await assert.rejects(subidas.armarSubida(otro, id), /no llegó completo/);
  await subidas.armarSubida(ana, id);
  await assert.rejects(subidas.armarSubida(ana, id), /no llegó completo/);
});

test("no se aceptan partes demasiado grandes ni sin su orden", async () => {
  await assert.rejects(subidas.guardarParte(ana, randomUUID(), 0, new Uint8Array(PARTE + 1)));
  await assert.rejects(subidas.guardarParte(ana, randomUUID(), 99, new Uint8Array(1)));
  await assert.rejects(subidas.guardarParte(ana, "x", 0, new Uint8Array(1)));
  const id = randomUUID();
  await subidas.guardarParte(ana, id, 1, new Uint8Array(1));
  await assert.rejects(subidas.armarSubida(ana, id), /no llegó completo/);
});

test("la descarga por partes entrega el archivo completo", async () => {
  const todo = new Uint8Array(await new Response(enPartes(grande)).arrayBuffer());
  assert.ok(Buffer.from(todo).equals(Buffer.from(grande)));
});
