// Correcciones del 12-dic, entrega 3: fotos y documentos en la agenda, y eliminar pendientes propios.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let jefa, rayza, otra, firma, agenda, tareas, adjuntos;
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

before(async () => {
  if (!sql) return;
  [adjuntos, tareas] = await Promise.all([import("../lib/adjuntos-agenda.ts"), import("../lib/tareas.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-adj-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [jefa, rayza, otra] = await Promise.all(["Jefa", "Rayza", "Otra"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma adjuntos ${marca}`}) RETURNING id`;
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

const q = (usuarioId, administrador = false) => ({ firmaId: firma, usuarioId, administrador, empresas: [] });
const pdf = { nombre: "constancia.pdf", bytes: new TextEncoder().encode("%PDF-1.4 prueba") };
const pendiente = (titulo) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.usuario_id', ${rayza}, true)`;
  return tareas.crearTareaSuelta(tx, { firmaId: firma, tipo: "asignada", titulo, fecha: hoy, hora: null, responsableId: jefa, empresaId: null, creadoPor: rayza });
});

test("adjunta y abre quien ve el pendiente; otra persona no", conBase, async () => {
  const id = await pendiente("Con foto");
  await adjuntos.guardarAdjuntos(q(rayza), { tipo: "tarea", id }, [pdf]);
  const [a] = (await adjuntos.adjuntosDe(firma, [id])).get(id);
  assert.equal(a.nombre, "constancia.pdf");
  assert.ok(await adjuntos.leerAdjunto(q(jefa, true), a.id));
  assert.equal(await adjuntos.leerAdjunto(q(otra), a.id), null);
  await assert.rejects(adjuntos.guardarAdjuntos(q(otra), { tipo: "tarea", id }, [pdf]), /no está en tu agenda/);
  await assert.rejects(adjuntos.guardarAdjuntos(q(rayza), { tipo: "tarea", id }, [{ nombre: "x.exe", bytes: new Uint8Array([1, 2, 3]) }]), /no se puede subir/);
  await assert.rejects(adjuntos.quitarAdjunto(q(otra), a.id), /quien lo subió/);
});

test("solo quien creó el pendiente lo elimina del todo, con sus archivos", conBase, async () => {
  const id = await pendiente("Por error");
  await adjuntos.guardarAdjuntos(q(rayza), { tipo: "tarea", id }, [pdf]);
  await assert.rejects(adjuntos.eliminarPendiente(firma, jefa, id), /creaste tú/);
  await adjuntos.eliminarPendiente(firma, rayza, id);
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM adjuntos_agenda WHERE tarea_id = ${id}`;
  assert.equal(n, 0);
});
