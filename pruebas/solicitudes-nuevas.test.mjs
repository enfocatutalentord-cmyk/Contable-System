// Rediseño de la firma, entrega 4: estados nuevos, cierre con motivo, «esperando al cliente», cambios que mueven la agenda, tiempo dedicado y
// servicios que quedan como tipo al escribirlos. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { avance, enHoras, leerTiempo, minutosDe } from "../lib/solicitudes.ts";

test("avance de requisitos y tiempo dedicado", () => {
  assert.deepEqual(avance([{ estado: "recibido" }, { estado: "pendiente" }, { estado: "no_aplica" }]), { recibidos: 1, total: 2 });
  const fd = new FormData();
  fd.set("persona", "00000000-0000-0000-0000-000000000001");
  fd.set("dias", "3");
  fd.set("horas", "1:30");
  assert.deepEqual(leerTiempo(fd), { usuarioId: "00000000-0000-0000-0000-000000000001", dias: 3, minutosDia: 90 });
  fd.set("horas", "2,5");
  assert.equal(leerTiempo(fd).minutosDia, 150);
  fd.set("horas", "25");
  assert.throws(() => leerTiempo(fd), /horas por día/);
  assert.equal(minutosDe([{ dias: 3, minutos_dia: 90 }, { dias: 1, minutos_dia: 30 }]), 300);
  assert.equal(enHoras(310), "5 h 10 min");
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, cliente, lib, formularios;
const HOY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${cliente}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const nueva = async (servicio = "Carta") => (await leer((tx) => tx`
  INSERT INTO solicitudes (empresa_id, origen, servicio, descripcion, creado_por, responsable_id)
  VALUES (${cliente}, 'agenda', ${servicio}, 'Para el banco', ${ana}, ${ana}) RETURNING id`))[0].id;
const estado = async (id) => (await sql`SELECT estado, cerrada_motivo FROM solicitudes WHERE id = ${id}`)[0];
const tarea = async (id) => (await sql`SELECT titulo, estado, cancelada, responsable_id FROM tareas WHERE solicitud_id = ${id}`)[0];
const encargar = (id) => sql`INSERT INTO tareas (firma_id, empresa_id, solicitud_id, titulo, desde, hasta, periodo, responsable_id, tipo, creado_por)
  VALUES (${firma}, ${cliente}, ${id}, 'Solicitud: Carta', ${HOY}, ${HOY}, ${HOY}, ${ana}, 'asignada', ${ana})`;

before(async () => {
  if (!sql) return;
  [lib, formularios] = await Promise.all([import("../lib/solicitudes.ts"), import("../lib/formularios.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-solic-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = [await usuario("Ana"), await usuario("Beto")];
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma solicitudes ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Solicitudes SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("cancelar o descartar pide motivo, cierra el pendiente y saca la solicitud de las abiertas", conBase, async () => {
  const id = await nueva();
  await encargar(id);
  await assert.rejects(leer((tx) => lib.cerrarSolicitud(tx, id, "cancelada", " ")), /Escribe el motivo/);
  await leer((tx) => lib.cerrarSolicitud(tx, id, "cancelada", "Se anotó dos veces"));
  assert.deepEqual({ ...(await estado(id)) }, { estado: "cancelada", cerrada_motivo: "Se anotó dos veces" });
  assert.deepEqual([(await tarea(id)).estado, (await tarea(id)).cancelada], ["hecha", true]);
  assert.ok(!(await leer((tx) => formularios.listarSolicitudes(tx, true))).some((s) => s.id === id));
  await assert.rejects(leer((tx) => lib.cerrarSolicitud(tx, id, "descartada", "otra vez")), /ya está cerrada/);
  await leer((tx) => formularios.cambiarSolicitud(tx, id, "recibida"));
  assert.deepEqual([(await tarea(id)).estado, (await tarea(id)).cancelada], ["pendiente", false]);
});

test("esperando al cliente vuelve a «en proceso» cuando llega lo obligatorio", conBase, async () => {
  const id = await nueva();
  await leer((tx) => tx`INSERT INTO requisitos_solicitud (empresa_id, solicitud_id, texto) VALUES (${cliente}, ${id}, 'Cédula')`);
  await leer((tx) => formularios.cambiarSolicitud(tx, id, "esperando"));
  await leer((tx) => lib.retomarSiLlegoTodo(tx, id));
  assert.equal((await estado(id)).estado, "esperando", "todavía falta");
  await leer((tx) => tx`UPDATE requisitos_solicitud SET estado = 'recibido' WHERE solicitud_id = ${id}`);
  await leer((tx) => lib.retomarSiLlegoTodo(tx, id));
  assert.equal((await estado(id)).estado, "en_proceso");
});

test("cambiar el responsable o el servicio mueve su pendiente de la agenda", conBase, async () => {
  const id = await nueva();
  await encargar(id);
  const cambios = { servicio: "Estado financiero", descripcion: "Para el banco", fecha: null, prioridad: "alta", responsableId: beto, contacto: "Luisa", telefono: "809", notas: "urge" };
  await leer((tx) => lib.modificarSolicitud(tx, id, cambios));
  const t = await tarea(id);
  assert.deepEqual([t.titulo, t.responsable_id], ["Solicitud: Estado financiero", beto]);
});

test("el tiempo anotado es de la solicitud y se quita sin borrarse", conBase, async () => {
  const id = await nueva();
  await leer((tx) => tx`INSERT INTO tiempos_solicitud (empresa_id, solicitud_id, usuario_id, fecha, dias, minutos_dia) VALUES (${cliente}, ${id}, ${beto}, ${HOY}, 2, 45)`);
  assert.equal(lib.minutosDe(await leer((tx) => lib.tiemposDe(tx, id))), 90);
  await assert.rejects(leer((tx) => tx`DELETE FROM tiempos_solicitud WHERE solicitud_id = ${id}`), /permission denied/);
  await leer((tx) => tx`UPDATE tiempos_solicitud SET anulado = true WHERE solicitud_id = ${id}`);
  assert.equal((await leer((tx) => lib.tiemposDe(tx, id))).length, 0);
});

test("el servicio escrito queda como tipo una sola vez, y dos tipos se pueden unir", conBase, async () => {
  const a = await lib.tipoPorNombre(firma, ana, "  Carta   laboral ");
  const b = await lib.tipoPorNombre(firma, beto, "CARTA LABORAL");
  assert.equal(a.id, b.id);
  assert.equal(a.nombre, "Carta laboral");
  assert.equal(await lib.tipoPorNombre(firma, ana, "ab"), null);
  const c = await lib.tipoPorNombre(firma, ana, "Carta de trabajo");
  const id = await nueva();
  await leer((tx) => tx`UPDATE solicitudes SET tipo_solicitud_id = ${c.id} WHERE id = ${id}`);
  await lib.unirTipos(firma, c.id, a.id, async (hacer) => { await leer(hacer); });
  const [s] = await sql`SELECT tipo_solicitud_id FROM solicitudes WHERE id = ${id}`;
  assert.equal(s.tipo_solicitud_id, a.id);
  const [viejo] = await sql`SELECT activo FROM tipos_solicitud WHERE id = ${c.id}`;
  assert.equal(viejo.activo, false);
});
