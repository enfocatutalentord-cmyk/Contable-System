// Reconstrucción 5a: la agenda de la auxiliar. Pendiente, en espera o realizado con comentario; pasar a otra fecha; lo no hecho pasa al
// siguiente día laborable; el reporte de cada día; las notas con fecha y las alertas. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { avisosDeAgenda, repartirAgenda } from "../lib/agenda-auxiliar.ts";
import { resumir } from "../lib/alertas-resumen.ts";

const p = (id, desde, hasta = desde, extra = {}) => ({
  id, titulo: id, desde, hasta, hora: null, estado: "pendiente", tipo: "asignada", comentario: null, enlace: null, empresa_id: null, cliente: null,
  creado_por: null, creador: null, responsable_id: "yo", ...extra,
});
const nombres = (lista) => lista.map((x) => x.id);

// 2026-12-11 es viernes; 12 y 13, fin de semana; 14, lunes.
const LISTA = [p("viejo", "2026-12-09"), p("hoy", "2026-12-11"), p("espera", "2026-12-16", "2026-12-16", { estado: "en_espera" }), p("luego", "2026-12-15"),
  p("volver", "2026-12-10", "2026-12-10", { estado: "en_espera" })];

test("lo no hecho viene de antes; lo que está en espera no aparece hasta su fecha", () => {
  const a = repartirAgenda(LISTA, "2026-12-11", "2026-12-11", new Set());
  assert.deepEqual(nombres(a.deAntes), ["viejo", "volver"]);
  assert.deepEqual(nombres(a.deHoy), ["hoy"]);
  assert.deepEqual(nombres(a.espera), ["espera"]);
  assert.deepEqual(nombres(a.proximos), ["luego"]);
  assert.equal(a.pasan, null);
});

test("un fin de semana o un feriado lo atrasado se sigue contando y se dice a qué día pasa", () => {
  const sabado = repartirAgenda(LISTA, "2026-12-12", "2026-12-12", new Set());
  assert.deepEqual(nombres(sabado.deAntes), ["viejo", "hoy", "volver"], "los números de arriba cuadran con el reporte");
  assert.deepEqual(sabado.pasan, { cuantos: 3, dia: "2026-12-14" });
  const feriado = repartirAgenda(LISTA, "2026-12-11", "2026-12-11", new Set(["2026-12-11", "2026-12-14"]));
  assert.deepEqual(feriado.pasan, { cuantos: 2, dia: "2026-12-15" });
  assert.deepEqual(nombres(feriado.deHoy), ["hoy"], "lo que es de ese mismo día sí sale");
});

test("un día por venir muestra solo lo de ese día", () => {
  const a = repartirAgenda(LISTA, "2026-12-15", "2026-12-11", new Set());
  assert.deepEqual(nombres(a.deHoy), ["luego"]);
  assert.deepEqual(nombres(a.deAntes), []);
});

test("las alertas: lo de hoy y lo atrasado (urgente); las entregas avisan desde los trámites", () => {
  const avisos = avisosDeAgenda("f1", [...LISTA, p("entrega", "2026-12-11", "2026-12-11", { tipo: "entrega" })], "2026-12-11", new Set());
  assert.deepEqual(avisos.map((a) => [a.nivel, a.texto]), [
    ["urgente", "viejo · viene del 09/12/2026"], ["urgente", "Volver a ver: volver · viene del 10/12/2026"], ["aviso", "hoy"],
  ]);
  assert.equal(avisos[0].cliente, "Mi agenda");
  assert.equal(avisos[0].enlace, "/firma/f1/mi-agenda");
});

test("en la campana, la agenda propia va antes que lo urgente de los clientes", () => {
  const de = (tipo, nivel, texto) => ({ tipo, nivel, texto, enlace: "/x", cliente: "c" });
  const r = resumir([...Array.from({ length: 9 }, (_, i) => de("tramite", "urgente", `t${i}`)), de("agenda", "aviso", "para hoy"), de("agenda", "urgente", "de antes")]);
  assert.deepEqual(r.pendientes.items.slice(0, 3).map((x) => x.texto), ["de antes", "para hoy", "t0"]);
  assert.equal(r.pendientes.total, 11);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, cliente, ag, tareas, resp, tramites;
const comoFirma = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.usuario_id', ${ana}, true)`; return fn(tx); });
const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const mas = (n) => { const d = new Date(`${hoy}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

before(async () => {
  if (!sql) return;
  [ag, tareas, resp, tramites] = await Promise.all(["agenda-auxiliar", "tareas", "responsables", "tramites"].map((m) => import(`../lib/${m}.ts`)));
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-agenda-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = await Promise.all(["Ana", "Beto"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma agenda ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Agenda SRL', ${firma}) RETURNING id`;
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

const cargar = (titulo, d = {}) => comoFirma((tx) => tareas.crearTareaSuelta(tx, {
  firmaId: firma, tipo: "asignada", titulo, fecha: hoy, hora: null, responsableId: beto, empresaId: null, creadoPor: ana, ...d,
}));
const anotar = (tareaId, accion, d = {}) => comoFirma((tx) => ag.anotarPendiente(tx, { firmaId: firma, tareaId, usuarioId: beto, accion, hoy, ...d }));
const pendientes = () => comoFirma((tx) => ag.pendientesDe(tx, firma, beto));
const reporte = (dia) => comoFirma((tx) => ag.reporteDelDia(tx, firma, beto, dia));
const titulos = (lista) => lista.map((x) => x.titulo).sort();

test("quién recibe la agenda se elige en «Responsable de» y se suelta al salir del equipo", conBase, async () => {
  const guardar = (personaId, agenda) => comoFirma((tx) => resp.guardarResponsabilidades(tx, { firmaId: firma, personaId, plantillas: [], entregas: false, hoy, agenda }));
  assert.equal(await resp.auxiliarDe(firma), null);
  await guardar(beto, true);
  assert.equal((await resp.auxiliarDe(firma)).id, beto);
  await guardar(ana, false);
  assert.equal((await resp.auxiliarDe(firma)).id, beto, "guardar a otra persona sin marcarlo no se lo quita");
  await comoFirma((tx) => resp.soltarResponsabilidades(tx, firma, beto));
  assert.equal(await resp.auxiliarDe(firma), null);
});

test("pendiente, en espera, otra fecha y realizado, con su historial y las reglas de cada uno", conBase, async () => {
  const carta = await cargar("Hacer la carta", { empresaId: cliente });
  const cobrar = await cargar("Cobrar a fulano");
  const llamar = await cargar("Llamar al banco");
  await cargar("Lo de la semana que viene", { fecha: mas(7) });

  await assert.rejects(anotar(cobrar, "en_espera", { fecha: hoy, comentario: "x" }), /después de hoy/);
  await assert.rejects(anotar(cobrar, "en_espera", { fecha: mas(3) }), /qué se está esperando/);
  await assert.rejects(anotar(llamar, "mover", { fecha: hoy, comentario: "x" }), /otra fecha/);
  await assert.rejects(anotar(llamar, "mover", { fecha: mas(-1), comentario: "x" }), /otra fecha/);
  await assert.rejects(anotar(llamar, "mover", { fecha: mas(2) }), /por qué/);
  await assert.rejects(anotar(llamar, "comentar"), /Escribe el comentario/);
  await assert.rejects(comoFirma((tx) => ag.anotarPendiente(tx, { firmaId: "00000000-0000-0000-0000-000000000000", tareaId: llamar, usuarioId: beto, accion: "hecha", hoy })), /ya no existe/);

  await anotar(cobrar, "en_espera", { fecha: mas(3), comentario: "Dijo que confirma" });
  await anotar(llamar, "mover", { fecha: mas(1), comentario: "Cerrado hoy" });
  await anotar(carta, "comentar", { comentario: "Falta la firma" });
  await anotar(carta, "hecha", { comentario: "Enviada" });
  await assert.rejects(anotar(carta, "mover", { fecha: mas(2), comentario: "x" }), /Reábrelo/);

  const quedan = await pendientes();
  assert.deepEqual(quedan.map((x) => [x.titulo, x.estado, x.hasta, x.comentario]), [
    ["Llamar al banco", "pendiente", mas(1), "Cerrado hoy"],
    ["Cobrar a fulano", "en_espera", mas(3), "Dijo que confirma"],
    ["Lo de la semana que viene", "pendiente", mas(7), null],
  ]);

  const r = await reporte(hoy);
  assert.deepEqual(r.realizado.map((x) => [x.titulo, x.cliente, x.comentario]), [["Hacer la carta", "Cliente Agenda SRL", "Enviada"]]);
  assert.deepEqual(r.espera.map((x) => [x.titulo, x.hasta]), [["Cobrar a fulano", mas(3)]]);
  assert.deepEqual(r.movido.map((x) => [x.titulo, x.de, x.a, x.comentario]), [["Llamar al banco", hoy, mas(1), "Cerrado hoy"]]);
  assert.deepEqual(r.pendiente, [], "lo movido y lo que espera no quedó pendiente");

  // Lo realizado de un cliente queda en su bitácora, sin el comentario interno, y no se repite al reabrir y volver a marcar.
  const gestiones = () => sql`SELECT descripcion FROM gestiones WHERE empresa_id = ${cliente} ORDER BY creado`;
  assert.deepEqual((await gestiones()).map((g) => g.descripcion), ["Tarea asignada: Hacer la carta"]);
  await anotar(carta, "pendiente");
  assert.deepEqual(titulos((await reporte(hoy)).pendiente), ["Hacer la carta"]);
  await anotar(carta, "hecha");
  assert.equal((await gestiones()).length, 1);

  // Quitar la espera la trae de vuelta a hoy.
  await anotar(cobrar, "pendiente");
  assert.deepEqual((await pendientes()).find((x) => x.titulo === "Cobrar a fulano").hasta, hoy);
});

test("el reporte de un día pasado se ve como quedó, aunque después se haya movido o hecho", conBase, async () => {
  await sql`DELETE FROM tareas WHERE firma_id = ${firma}`;
  const uno = await cargar("Uno"), dos = await cargar("Dos"), tres = await cargar("Tres");
  // Como si todo se hubiera cargado anteayer, para ese día.
  await sql`UPDATE tareas SET desde = ${mas(-2)}, hasta = ${mas(-2)}, creado = now() - interval '2 days' WHERE firma_id = ${firma}`;
  await anotar(uno, "hecha");
  await anotar(dos, "mover", { fecha: mas(2), comentario: "Para después" });
  const antier = await reporte(mas(-2));
  assert.deepEqual(titulos(antier.pendiente), ["Dos", "Tres", "Uno"], "ese día nada se había hecho ni movido");
  assert.deepEqual([antier.realizado, antier.movido, antier.espera], [[], [], []]);
  const ahora = await reporte(hoy);
  assert.deepEqual(titulos(ahora.realizado), ["Uno"]);
  assert.deepEqual(titulos(ahora.pendiente), ["Tres"]);
  assert.deepEqual(titulos(ahora.movido), ["Dos"]);
  assert.ok(tres);
  // El historial no se reescribe.
  await assert.rejects(sql`UPDATE tarea_movimientos SET comentario = 'otro' WHERE firma_id = ${firma}`, /no se cambia/);
});

test("una nota con fecha cae en la agenda con su enlace; el cronograma va aparte y la entrega en espera sigue siendo de su trámite", conBase, async () => {
  await sql`DELETE FROM tareas WHERE firma_id = ${firma}`;
  const enlace = `/e/${cliente}`;
  await cargar("Preguntar si firmó", { tipo: "nota", empresaId: cliente, enlace, fecha: mas(1) });
  assert.deepEqual((await pendientes()).map((x) => [x.tipo, x.enlace, x.cliente]), [["nota", enlace, "Cliente Agenda SRL"]]);
  await assert.rejects(cargar("Mal enlace", { tipo: "nota", enlace: "https://otra.cosa" }), /enlace|check/i);
  // El cronograma no se mueve desde la agenda.
  const [{ id }] = await sql`INSERT INTO tareas (firma_id, titulo, desde, hasta, periodo, responsable_id) VALUES (${firma}, 'Del cronograma', ${hoy}, ${hoy}, ${hoy}, ${beto}) RETURNING id`;
  await assert.rejects(anotar(id, "mover", { fecha: mas(1), comentario: "x" }), /Tareas del mes/);
  assert.equal(await comoFirma((tx) => ag.delCronograma(tx, firma, beto, hoy)), 1);
  assert.deepEqual((await pendientes()).map((x) => x.titulo), ["Preguntar si firmó"], "el cronograma va aparte");

  // La entrega de un trámite puesta en espera se sigue dando por hecha sola cuando sale.
  const delCliente = (fn) => sql.begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${cliente}, true), set_config('app.usuario_id', ${ana}, true)`;
    return fn(tx);
  });
  const tramite = await delCliente((tx) => tramites.crearTramiteNuevo(tx, {
    empresaId: cliente, usuarioId: ana, nombre: "Carta", institucion: "otra", fecha: hoy, dias: 5, etapa: "completado", esperaMotivo: null,
    esperaDias: null, responsable: beto, pasos: [], plantillaId: null, feriados: new Set(), sinDefinitivo: true,
  }));
  const [{ id: entrega }] = await sql`
    INSERT INTO tareas (firma_id, empresa_id, tramite_id, titulo, desde, hasta, periodo, responsable_id, tipo)
    VALUES (${firma}, ${cliente}, ${tramite}, 'Enviar la entrega', ${hoy}, ${hoy}, ${hoy}, ${beto}, 'entrega') RETURNING id`;
  await anotar(entrega, "en_espera", { fecha: mas(2), comentario: "Falta el sello" });
  await delCliente((tx) => tx`UPDATE tramites SET entrega_enviada = now() WHERE id = ${tramite}`);
  const [t] = await sql`SELECT estado FROM tareas WHERE id = ${entrega}`;
  assert.equal(t.estado, "hecha");
});
