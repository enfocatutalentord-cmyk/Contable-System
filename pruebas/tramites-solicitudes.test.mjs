// Ajustes del 11-dic-2026, entrega 3: días extra, contacto, constancias y lo que queda en la actividad del cliente.
import { after, before, test } from "node:test";
import postgres from "postgres";
import assert from "node:assert/strict";
import { anotarPendiente, reporteDelDia } from "../lib/agenda-auxiliar.ts";
import { guardarArchivos } from "../lib/expediente.ts";
import { contactoDe, correrSolicitud, correrTramite, leerComentario, leerContacto, textoConDias, tieneConstancia } from "../lib/novedades.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };

test("el comentario puede traer días extra y el contacto se revisa", () => {
  assert.deepEqual(leerComentario(fd({ texto: "  objetaron   el nombre ", dias: "5" })), { texto: "objetaron el nombre", dias: 5 });
  assert.equal(leerComentario(fd({ texto: "sin días" })).dias, 0);
  assert.throws(() => leerComentario(fd({ texto: "x" })), /Escribe el comentario/);
  assert.throws(() => leerComentario(fd({ texto: "bien", dias: "-2" })), /días laborables/);
  assert.equal(textoConDias("Objetado", 5, "2026-12-21"), "Objetado · 5 días laborables más: entrega el 21/12/2026");
  assert.equal(textoConDias("Solo comentario", 0, null), "Solo comentario");
  assert.deepEqual(leerContacto(fd({ contacto_nombre: "Ana", contacto_telefono: "809-555-1234" })), { nombre: "Ana", telefono: "809-555-1234" });
  assert.throws(() => leerContacto(fd({ contacto_telefono: "llamar luego" })), /números/);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, tramite, solicitud;
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-nov-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma novedades ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Cliente Novedades SRL', '130000123', ${firma}) RETURNING id`;
  [{ id: tramite }] = await leer((tx) => tx`
    INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por) VALUES (${empresa}, 'onapi', 'Nombre comercial', '2026-12-01', '2026-12-18', ${ana}) RETURNING id`);
  [{ id: solicitud }] = await leer((tx) => tx`
    INSERT INTO solicitudes (empresa_id, origen, tipo, descripcion, prioridad, creado_por) VALUES (${empresa}, 'whatsapp', 'requerimiento', 'Carta al banco', 'media', ${ana}) RETURNING id`);
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("los días extra mueven la entrega, los pasos y la solicitud; el comentario queda en la actividad del cliente", conBase, async () => {
  await leer((tx) => tx`INSERT INTO pendientes_tramite (empresa_id, tramite_id, orden, texto, vence, creado_por) VALUES (${empresa}, ${tramite}, 0, 'Someter', '2026-12-14', ${ana})`);
  assert.equal(await leer((tx) => correrTramite(tx, tramite, 5, new Set())), "2026-12-25");
  assert.equal((await leer((tx) => tx`SELECT to_char(vence, 'YYYY-MM-DD') AS v FROM pendientes_tramite WHERE tramite_id = ${tramite}`))[0].v, "2026-12-21");
  assert.equal(await leer((tx) => correrSolicitud(tx, solicitud, 2, new Set(), "2026-12-11")), "2026-12-15");
  await leer((tx) => tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por) VALUES (${empresa}, ${tramite}, '2026-12-11', 'Objetaron el nombre', ${ana})`);
  await leer((tx) => tx`INSERT INTO notas_solicitud (empresa_id, solicitud_id, fecha, texto, creado_por) VALUES (${empresa}, ${solicitud}, '2026-12-11', 'Falta la cédula', ${ana})`);
  const g = (await leer((tx) => tx`SELECT descripcion FROM gestiones WHERE origen IN ('nota_tramite', 'nota_solicitud') ORDER BY descripcion`)).map((x) => x.descripcion);
  assert.deepEqual(g, ["Solicitud «Carta al banco»: Falta la cédula", "Trámite «Nombre comercial»: Objetaron el nombre"]);
});

test("el contacto sale de la ficha mientras no se ponga otro, y sin constancia la solicitud no está lista", conBase, async () => {
  await leer((tx) => tx`INSERT INTO contactos_empresa (empresa_id, rol, nombre, telefono) VALUES (${empresa}, 'principal', 'Rosa Pérez', '809-555-0001')`);
  assert.deepEqual(await leer((tx) => contactoDe(tx, "solicitudes", solicitud)), { nombre: "Rosa Pérez", telefono: "809-555-0001", propio: false });
  await leer((tx) => tx`UPDATE solicitudes SET contacto_nombre = 'Juan' WHERE id = ${solicitud}`);
  assert.equal((await leer((tx) => contactoDe(tx, "solicitudes", solicitud))).nombre, "Juan");
  assert.equal(await leer((tx) => tieneConstancia(tx, solicitud)), false);
  await leer((tx) => guardarArchivos(tx, { empresaId: empresa, usuarioId: ana, archivos: [{ nombre: "carta.pdf", bytes: new TextEncoder().encode("%PDF-1.4 prueba") }],
    entidad: "solicitud", entidadId: solicitud, carpeta: null, anio: null, descripcion: "Carta entregada" }));
  assert.equal(await leer((tx) => tieneConstancia(tx, solicitud)), true);
});

test("cancelar o modificar algo de la agenda, venga de donde venga; lo cancelado no cuenta como realizado", conBase, async () => {
  const [{ id }] = await sql`INSERT INTO tareas (firma_id, periodo, tipo, titulo, desde, hasta, responsable_id, creado_por) VALUES (${firma}, '202612', 'nota', 'Llamar', '2026-12-11', '2026-12-11', ${ana}, ${ana}) RETURNING id`;
  const anota = (d) => sql.begin((tx) => anotarPendiente(tx, { firmaId: firma, tareaId: id, usuarioId: ana, hoy: "2026-12-11", ...d }));
  await anota({ accion: "modificar", titulo: "Llamar al banco", fecha: "2026-12-14", hora: "10:30" });
  assert.deepEqual([...await sql`SELECT titulo, to_char(hasta, 'YYYY-MM-DD') AS hasta, to_char(hora, 'HH24:MI') AS hora FROM tareas WHERE id = ${id}`], [{ titulo: "Llamar al banco", hasta: "2026-12-14", hora: "10:30" }]);
  await assert.rejects(anota({ accion: "cancelar" }), /por qué/);
  await anota({ accion: "cancelar", comentario: "Ya no hace falta" });
  const r = await sql.begin((tx) => reporteDelDia(tx, firma, ana, "2026-12-11"));
  assert.deepEqual([r.realizado.length, r.pendiente.length], [0, 0]);
});
