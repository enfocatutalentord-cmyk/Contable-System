// Entrega 1 de los pendientes del 10-dic-2026: aviso en vivo cuando alguien le asigna algo a otra persona de la agenda. Crea su propia firma.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, aviso, tareas;
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const comoAna = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.usuario_id', ${ana}, true)`; return fn(tx); });
const asignar = (titulo, d = {}) => comoAna((tx) => tareas.crearTareaSuelta(tx, {
  firmaId: firma, tipo: "asignada", titulo, fecha: hoy, hora: null, responsableId: beto, empresaId: null, creadoPor: ana, ...d,
}));

before(async () => {
  if (!sql) return;
  [aviso, tareas] = await Promise.all([import("../lib/agenda-aviso.ts"), import("../lib/tareas.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-aviso-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = await Promise.all(["Ana", "Beto"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma aviso ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("a quien le asignan algo le sale el aviso una sola vez y se cuenta lo abierto de hoy", conBase, async () => {
  const antes = await aviso.avisoDeAgenda(firma, beto, new Date(), hoy);
  assert.deepEqual(antes.nuevas, []);
  assert.equal(antes.abiertas, 0);
  await asignar("Hacerle una carta al cliente");
  const despues = await aviso.avisoDeAgenda(firma, beto, new Date(Date.now() - 60_000), hoy);
  assert.deepEqual(despues.nuevas.map((n) => [n.titulo, n.quien]), [["Hacerle una carta al cliente", "Ana"]]);
  assert.equal(despues.abiertas, 1);
  // Con la marca que devolvió el servidor ya no vuelve a salir.
  const otra = await aviso.avisoDeAgenda(firma, beto, new Date(despues.ahora), hoy);
  assert.deepEqual(otra.nuevas, []);
  assert.equal(otra.abiertas, 1);
});

test("lo que uno se carga a sí mismo no avisa, y lo de otro día cuenta cuando llega", conBase, async () => {
  const desde = new Date(Date.now() - 60_000);
  await asignar("Recordatorio propio", { tipo: "recordatorio", responsableId: ana });
  assert.deepEqual((await aviso.avisoDeAgenda(firma, ana, desde, hoy)).nuevas, []);
  await asignar("Para el viernes", { fecha: "2099-01-01" });
  const b = await aviso.avisoDeAgenda(firma, beto, desde, hoy);
  assert.ok(b.nuevas.some((n) => n.titulo === "Para el viernes"), "avisa aunque sea de otro día");
  assert.equal(b.abiertas, 1, "pero no cuenta como pendiente de hoy");
});

test("lo ya hecho no avisa ni cuenta", conBase, async () => {
  const desde = new Date(Date.now() - 60_000);
  await asignar("Ya hecha");
  await sql`UPDATE tareas SET estado = 'hecha', hecha_por = ${beto}, hecha_en = now() WHERE firma_id = ${firma} AND titulo = 'Ya hecha'`;
  const b = await aviso.avisoDeAgenda(firma, beto, desde, hoy);
  assert.ok(!b.nuevas.some((n) => n.titulo === "Ya hecha"));
  assert.equal(b.abiertas, 1);
});

test("entrega 6: cada quien recibe su aviso de lo que otra persona le asigna o le escribe", conBase, async () => {
  const { avisosDesde, endpointValido } = await import("../lib/avisos.ts");
  const [{ desde }] = await sql`SELECT clock_timestamp() AS desde`;
  await asignar("Llevar documentos");
  await asignar("Lo mío", { responsableId: ana });
  const [t] = await sql`SELECT id FROM tareas WHERE firma_id = ${firma} AND titulo = 'Llevar documentos'`;
  await comoAna((tx) => tx`INSERT INTO tarea_movimientos (tarea_id, firma_id, fecha, que, estado_antes, desde_antes, hasta_antes, hasta, comentario, usuario_id)
    VALUES (${t.id}, ${firma}, ${hoy}, 'comentario', 'pendiente', ${hoy}, ${hoy}, ${hoy}, 'llama antes', ${ana})`);
  const b = (await avisosDesde(firma, beto, desde)).filter((a) => a.texto.startsWith("Llevar"));
  assert.deepEqual(b.map((a) => [a.titulo, a.texto]), [["Te asignaron algo en la agenda", "Llevar documentos"], ["Escribieron en tu agenda", "Llevar documentos: llama antes"]]);
  assert.ok(b[0].enlace.startsWith(`/firma/${firma}/auxiliar`));
  assert.deepEqual(await avisosDesde(firma, ana, desde), [], "quien lo hace no se avisa");

  assert.ok(endpointValido("https://fcm.googleapis.com/fcm/send/abc"));
  assert.ok(endpointValido("https://web.push.apple.com/abc"));
  for (const malo of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://fcm.googleapis.com.evil.com/x", "https://169.254.169.254/x", "no es una dirección"]) {
    assert.equal(endpointValido(malo), false, malo);
  }
});
