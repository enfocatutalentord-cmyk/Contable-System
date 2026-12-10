// Reconstrucción 10c: el chat de cada cliente y la bienvenida. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, cli, firma, uno, otro, chat, bienvenida, alertas;
const en = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const avisos = async () => (await en(uno, (tx) => alertas.alertasDeEmpresa(tx, { empresaId: uno, hoy: "2026-12-09", propia: false }))).filter((a) => a.tipo === "chat");

before(async () => {
  if (!sql) return;
  chat = await import("../lib/chat-cliente.ts");
  bienvenida = await import("../lib/bienvenida.ts");
  alertas = await import("../lib/alertas.ts");
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-chatc-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: cli }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`cli-chatc-${marca}@x.do`}, 'Carlos', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma chat ${marca}`}) RETURNING id`;
  [{ id: uno }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_persona) VALUES ('Cliente Uno SRL', ${firma}, 'juridica') RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_persona) VALUES ('Cliente Dos', ${firma}, 'fisica') RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${cli})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("el cliente escribe, el equipo lo ve como sin leer y le avisa hasta que responde", conBase, async () => {
  await en(uno, (tx) => chat.escribirAlChat(tx, { empresaId: uno, autorId: cli, autor: 'Carlos', deEquipo: false, texto: "¿Cuánto debo?" }));
  assert.equal(await en(uno, (tx) => chat.sinLeerCliente(tx, uno, ana, true)), 1);
  assert.equal(await en(uno, (tx) => chat.sinLeerCliente(tx, uno, cli, false)), 0);
  assert.equal((await avisos()).length, 1);
  await en(uno, (tx) => chat.escribirAlChat(tx, { empresaId: uno, autorId: ana, autor: 'Ana', deEquipo: true, texto: "Le envío el detalle." }));
  assert.equal(await en(uno, (tx) => chat.sinLeerCliente(tx, uno, cli, false)), 1);
  assert.equal((await avisos()).length, 0);
  assert.deepEqual((await en(uno, (tx) => chat.mensajesCliente(tx, uno))).map((m) => [m.autor, m.texto]), [["Carlos", "¿Cuánto debo?"], ["Ana", "Le envío el detalle."]]);
});

test("un cliente nunca ve ni escribe en la conversación de otro", conBase, async () => {
  assert.deepEqual(await en(otro, (tx) => chat.mensajesCliente(tx, uno)), []);
  assert.deepEqual([...await en(otro, (tx) => tx`SELECT * FROM chat_cliente`)], []);
  await assert.rejects(en(otro, (tx) => chat.escribirAlChat(tx, { empresaId: uno, autorId: cli, autor: 'Carlos', deEquipo: false, texto: "intruso" })), /row-level security/);
});

test("los mensajes no se cambian ni se borran", conBase, async () => {
  await assert.rejects(en(uno, (tx) => tx`UPDATE chat_cliente SET texto = 'otro'`), /permission denied/);
  await assert.rejects(en(uno, (tx) => tx`DELETE FROM chat_cliente`), /permission denied/);
});

test("abrir un chat vacío no deja nada guardado", conBase, async () => {
  await en(otro, (tx) => chat.marcarLeidoCliente(tx, otro, ana));
  assert.equal((await en(otro, (tx) => tx`SELECT * FROM chat_cliente_lecturas`)).length, 0);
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
