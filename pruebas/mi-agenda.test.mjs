// La agenda (rediseño del 21-dic-2026): estados y días, horario de citas, lo que cada quien ve y descartar o cancelar.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { estadoDe, fechaEnCalendario, seVeEl } from "../lib/agenda-estado.ts";
import { HORARIO_BASE, huecos, porQueNo } from "../lib/horario-citas.ts";

const x = (desde, hasta = desde, extra = {}) => ({ desde, hasta, hecha: null, enEspera: false, ...extra });
const HOY = "2026-12-22"; // martes

test("el estado de cada cosa y el día en que se ve", () => {
  assert.equal(estadoDe(x("2026-12-21"), HOY), "atrasado");
  assert.equal(estadoDe(x(HOY), HOY), "pendiente");
  assert.equal(estadoDe(x("2026-12-24", "2026-12-24", { enEspera: true }), HOY), "espera");
  assert.equal(estadoDe(x("2026-12-22", "2026-12-22", { enEspera: true }), HOY), "pendiente", "la espera que ya llegó es pendiente");
  assert.equal(estadoDe(x("2026-12-01", "2026-12-01", { hecha: HOY }), HOY), "realizado");
  assert.equal(seVeEl(x("2026-12-10"), HOY, HOY), true, "lo atrasado sale hoy");
  assert.equal(seVeEl(x("2026-12-24"), HOY, HOY), false);
  assert.equal(seVeEl(x("2026-12-24"), "2026-12-24", HOY), true);
  assert.equal(seVeEl(x("2026-12-10"), "2026-12-10", HOY), true, "y en su día");
  assert.equal(seVeEl(x("2026-12-10"), "2026-12-24", HOY), false);
  assert.equal(seVeEl(x("2026-12-10", "2026-12-10", { hecha: HOY }), HOY, HOY), true);
  assert.equal(fechaEnCalendario(x("2026-12-10", "2026-12-10", { hecha: "2026-12-12" }), HOY), "2026-12-12");
});

test("citas: solo dentro del horario, sin chocar y fuera de los días no disponibles", () => {
  assert.deepEqual(huecos(HORARIO_BASE, HOY, [{ hora: "18:30", duracion: 30 }]), [{ desde: "18:00", hasta: "18:30" }, { desde: "19:00", hasta: "20:00" }]);
  assert.deepEqual(huecos(HORARIO_BASE, "2026-12-27", []), [], "el domingo no hay citas");
  assert.equal(porQueNo(HORARIO_BASE, HOY, "18:00", 60, []), null);
  assert.match(porQueNo(HORARIO_BASE, HOY, "17:00", 60, []), /Fuera del horario/);
  assert.match(porQueNo(HORARIO_BASE, HOY, "19:30", 60, []), /Fuera del horario/);
  assert.match(porQueNo(HORARIO_BASE, HOY, "18:30", 60, [{ hora: "19:00", duracion: 30 }]), /otra cita/);
  assert.equal(porQueNo(HORARIO_BASE, HOY, "18:00", 60, [{ hora: "19:00", duracion: 30 }]), null, "pegadas no chocan");
  assert.match(porQueNo(HORARIO_BASE, "2026-12-27", "10:00", 60, []), /no hay citas/);
  assert.match(porQueNo(HORARIO_BASE, HOY, "18:00", 60, [], [{ desde: "2026-12-20", hasta: "2026-12-31", motivo: "Vacaciones" }]), /Vacaciones/);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let jefa, rayza, firma, empresa, agenda, tareas, aux;
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());

before(async () => {
  if (!sql) return;
  [agenda, tareas, aux] = await Promise.all([import("../lib/mi-agenda.ts"), import("../lib/tareas.ts"), import("../lib/agenda-auxiliar.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-mia-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [jefa, rayza] = await Promise.all(["Jefa", "Rayza"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma mi agenda ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${jefa}, true), (${firma}, ${rayza}, false)`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES (${`Cliente agenda ${marca}`}, ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${jefa}, ${rayza})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

const comoRayza = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.usuario_id', ${rayza}, true)`;
  return fn(tx);
});
const de = (persona) => agenda.entradasDeAgenda({ firmaId: firma, persona, empresas: [empresa], desde: hoy, hasta: hoy });
const cargar = (titulo) => comoRayza((tx) => tareas.crearTareaSuelta(tx, { firmaId: firma, tipo: "asignada", titulo, fecha: hoy, hora: "10:00", responsableId: jefa, empresaId: empresa, creadoPor: rayza }));
const anotar = (tareaId, accion, comentario) => comoRayza((tx) => aux.anotarPendiente(tx, { firmaId: firma, tareaId, usuarioId: rayza, accion, comentario, hoy }));

test("cada quien ve solo lo suyo; el calendario general ve todo", conBase, async () => {
  await cargar("Firmar la carta");
  assert.deepEqual((await de(jefa)).map((e) => [e.titulo, e.creador, e.hora]), [["Firmar la carta", "Rayza", "10:00"]]);
  assert.deepEqual(await de(rayza), []);
  assert.equal((await de(null)).length, 1);
  assert.deepEqual((await agenda.loQueAsigne(firma, rayza)).map((a) => a.titulo), ["Firmar la carta"]);
});

test("descartado por el cliente queda en su expediente; cancelado por la firma no", conBase, async () => {
  const uno = await cargar("Carta que ya no quiere"), dos = await cargar("Anotado dos veces");
  await assert.rejects(anotar(uno, "descartar", ""), /motivo/);
  await anotar(uno, "descartar", "desistió");
  await anotar(dos, "cancelar", "duplicado");
  const gestiones = (await sql`SELECT descripcion FROM gestiones WHERE empresa_id = ${empresa}`).map((g) => g.descripcion);
  assert.deepEqual(gestiones, ["Descartado por el cliente: Carta que ya no quiere · desistió"]);
  const hechas = (await de(jefa)).filter((e) => e.hecha);
  assert.deepEqual(hechas.map((e) => [e.titulo, e.descartada]), [["Carta que ya no quiere", true]]);
  const historial = await agenda.historialDe(firma, [uno]);
  assert.deepEqual(historial.get(uno).map((h) => h.que).sort(), ["comentario", "creada"]);
});

test("el horario rige para quien está puesto en «Horario de citas»", conBase, async () => {
  const d = { asistentes: [jefa], fecha: "2030-01-06", hora: "10:00", duracion: 60 }; // domingo
  await agenda.revisarHorario(firma, d); // sin persona elegida no limita
  await sql`UPDATE firmas SET citas_de = ${jefa} WHERE id = ${firma}`;
  await assert.rejects(agenda.revisarHorario(firma, d), /no hay citas/);
  await agenda.revisarHorario(firma, { ...d, asistentes: [rayza] });
  await agenda.revisarHorario(firma, { ...d, fecha: "2030-01-07", hora: "18:00" });
});
