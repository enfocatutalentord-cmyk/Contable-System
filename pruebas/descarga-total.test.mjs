// Entrega 7a de los ajustes del 11-dic: descargar todos los datos y quién abre los documentos. Crea su propia firma.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { unzipSync, strFromU8 } from "fflate";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let usuario, firma, otraFirma, empresa;

before(async () => {
  if (!sql) return;
  [{ id: usuario }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`todo-${marca}@x.do`}, 'Ana', 'secreto-que-no-sale') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma todo ${marca}`}) RETURNING id`;
  [{ id: otraFirma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Ajena ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${usuario}, true)`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES (${`Cliente/Uno ${marca}`}, ${firma}) RETURNING id`;
  await sql`INSERT INTO empresas (nombre, firma_id) VALUES (${`Cliente ajeno ${marca}`}, ${otraFirma})`;
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    await tx`INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por, carpeta, anio)
             VALUES (${empresa}, 'expediente', ${empresa}, 'cedula.pdf', 'application/pdf', 8, ${'x'.repeat(64)}, ${Buffer.from("%PDF-1.4")}, ${usuario}, '01', 2026)`;
  });
});

after(async () => {
  if (!sql) return;
  await sql.end();
  const { db } = await import("../lib/db.ts");
  await db().end();
});

test("el .zip trae los datos y archivos de la firma, sin contraseñas ni lo de otra firma", conBase, async () => {
  const { zipDeFirma } = await import("../lib/descargar-todo.ts");
  const zip = unzipSync(new Uint8Array(await new Response(zipDeFirma(firma)).arrayBuffer()));
  const rutas = Object.keys(zip);
  assert.ok(rutas.includes("firma/personas.csv"));
  const doc = rutas.find((r) => r.includes("/archivos/documentos/") && r.endsWith("cedula.pdf"));
  assert.ok(doc?.startsWith("clientes/Cliente Uno"), rutas.join("\n"));
  assert.equal(strFromU8(zip[doc]), "%PDF-1.4");
  const todo = rutas.map((r) => r + strFromU8(zip[r])).join("");
  assert.ok(!todo.includes("secreto-que-no-sale"));
  assert.ok(!todo.includes("Cliente ajeno"));
});

test("las celdas no se ejecutan como fórmula y lo secreto no se exporta", async () => {
  const { aCsvTodo, columnaSecreta } = await import("../lib/descargar-todo.ts");
  assert.equal(aCsvTodo(["a", "b"], [{ a: "=1+1", b: "-5.00" }]), "\uFEFFa,b\r\n'=1+1,-5.00\r\n");
  for (const c of ["clave_hash", "token_hash", "dos_pasos_secreto", "p256dh", "auth"]) assert.ok(columnaSecreta(c), c);
  assert.ok(!columnaSecreta("clave"));
});

test("los documentos del cliente solo los abre quien tiene su pantalla", async () => {
  const { puedeAbrirDocumento } = await import("../lib/documentos-permiso.ts");
  assert.ok(puedeAbrirDocumento("expediente", null));
  assert.ok(puedeAbrirDocumento("expediente", ["/expediente"]));
  assert.ok(!puedeAbrirDocumento("expediente", ["/facturas-subidas"]));
  assert.ok(!puedeAbrirDocumento("formulario", ["/facturas-subidas"]));
  assert.ok(puedeAbrirDocumento("factura_subida", ["/facturas-subidas"]));
});
