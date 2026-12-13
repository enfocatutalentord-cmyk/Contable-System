// Correcciones del 12-dic, entrega 2: «Mi agenda» y a quién puede cargarle algo cada persona.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let jefa, rayza, otra, firma, agenda, tareas;
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

before(async () => {
  if (!sql) return;
  [agenda, tareas] = await Promise.all([import("../lib/mi-agenda.ts"), import("../lib/tareas.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-mia-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [jefa, rayza, otra] = await Promise.all(["Jefa", "Rayza", "Otra"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma mi agenda ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${jefa}, true), (${firma}, ${rayza}, false), (${firma}, ${otra}, false)`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${jefa}, ${rayza}, ${otra})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("lo que Rayza le asigna a la administradora le sale a ella y queda en «lo que asigné»", conBase, async () => {
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${rayza}, true)`;
    await tareas.crearTareaSuelta(tx, { firmaId: firma, tipo: "asignada", titulo: "Firmar la carta", fecha: hoy, hora: "10:00", responsableId: jefa, empresaId: null, creadoPor: rayza });
  });
  const suya = await agenda.miAgenda(firma, jefa, []);
  assert.deepEqual(suya.map((i) => [i.titulo, i.detalle, i.fecha]), [["10:00 · Firmar la carta", "lo asignó Rayza", hoy]]);
  assert.deepEqual(await agenda.miAgenda(firma, rayza, []), []);
  assert.deepEqual((await agenda.loQueAsigne(firma, rayza)).map((a) => [a.titulo, a.para]), [["Firmar la carta", "Jefa"]]);
});

test("una persona sin administración solo puede cargarse a sí misma o a una administradora", conBase, async () => {
  assert.deepEqual((await agenda.paraQuienes(firma, rayza, false)).map((p) => p.nombre), ["Rayza", "Jefa"]);
  assert.deepEqual((await agenda.paraQuienes(firma, jefa, true)).map((p) => p.nombre), ["Jefa", "Otra", "Rayza"]);
});

test("lo dado por hecho se cuenta en el mes de quien lo hizo, sin lo anulado", conBase, async () => {
  const [{ id }] = await sql`SELECT id FROM tareas WHERE firma_id = ${firma} AND titulo = 'Firmar la carta'`;
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${jefa}, true)`;
    await tareas.marcarTarea(tx, { firmaId: firma, tareaId: id, hecha: true, usuarioId: jefa });
  });
  const mes = hoy.slice(0, 7);
  assert.deepEqual((await agenda.hechoEnElMes(firma, jefa, [], mes)).map((h) => [h.titulo, h.clase, h.fecha]), [["Firmar la carta", "tarea", hoy]]);
  assert.deepEqual([...await agenda.hechoEnElMes(firma, rayza, [], mes)], []);
  assert.deepEqual([...await agenda.hechoEnElMes(firma, jefa, [], "2000-01")], []);
  await sql`UPDATE tareas SET cancelada = true WHERE id = ${id}`;
  assert.deepEqual([...await agenda.hechoEnElMes(firma, jefa, [], mes)], []);
});
