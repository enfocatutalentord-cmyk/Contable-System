// Rediseño por menú, entrega D: «Responsable de», lo asignado y los recordatorios, y en los trámites el estado de cada paso con sus días de
// espera, la entrega al cliente y las entregas en el calendario. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { alertasDeEmpresa } from "../lib/alertas.ts";
import { eventosDeEmpresa } from "../lib/calendario-fiscal.ts";
import { generarTareas, veTarea } from "../lib/tareas.ts";
import { detalleParaCliente, porEntregar } from "../lib/tramites.ts";
import { leerPasos, pasosATexto } from "../lib/tramites-pasos.ts";

test("los pasos se escriben con su día y los días de espera antes del siguiente", () => {
  const pasos = leerPasos("Pedir la clave | 1\nActivar en la DGII | 3 | 5\nRetirar la respuesta\nEsperar sin día | | 2");
  assert.deepEqual(pasos, [
    { texto: "Pedir la clave", dia: 1 }, { texto: "Activar en la DGII", dia: 3, espera: 5 }, { texto: "Retirar la respuesta", dia: null },
    { texto: "Esperar sin día", dia: null, espera: 2 },
  ]);
  assert.deepEqual(leerPasos(pasosATexto(pasos)), pasos);
});

test("mientras no está listo, el mensaje al cliente dice cuándo se le entrega", () => {
  const t = { espera_motivo: null, espera_hasta: null, respuesta: null, plazo: "2026-12-18" };
  assert.match(detalleParaCliente({ ...t, etapa: "pendiente" }), /Estimamos entregárselo el 18\/12\/2026\.$/);
  assert.match(detalleParaCliente({ ...t, etapa: "en_espera" }), /Estimamos entregárselo el 18\/12\/2026\.$/);
  assert.equal(detalleParaCliente({ ...t, etapa: "completado" }), "Ya terminó.");
});

test("un trámite terminado está por entregar hasta que sale su documento o se avisa que quedó listo", () => {
  const t = { etapa: "completado", etapa_avisada: "completado", entrega_documento_id: null, entrega_enviada: null };
  assert.equal(porEntregar(t), false, "sin documento y ya avisado");
  assert.equal(porEntregar({ ...t, etapa_avisada: "en_proceso" }), true);
  assert.equal(porEntregar({ ...t, entrega_documento_id: "x" }), true, "con documento, el aviso no basta");
  assert.equal(porEntregar({ ...t, entrega_documento_id: "x", entrega_enviada: new Date() }), false);
  assert.equal(porEntregar({ ...t, etapa: "en_proceso", entrega_documento_id: "x" }), false);
});

test("la administradora ve todas las tareas; las demás, las suyas, las sin responsable y las que anotaron", () => {
  assert.equal(veTarea({ responsable_id: "otra", creado_por: null }, "yo", true), true);
  assert.equal(veTarea({ responsable_id: "otra", creado_por: null }, "yo", false), false);
  assert.equal(veTarea({ responsable_id: "yo", creado_por: null }, "yo", false), true);
  assert.equal(veTarea({ responsable_id: null, creado_por: null }, "yo", false), true);
  assert.equal(veTarea({ responsable_id: "otra", creado_por: "yo" }, "yo", false), true);
});

test("el calendario muestra la entrega y los pasos de los trámites", () => {
  const base = { id: "e1", nombre: "Cliente", creada: "2026-01-01", mesCierre: 12, tieneTss: false, obligaciones: [], presentados: [], registro: null, comercial: null,
    asamblea: null, vencimientos: [], ncf: [], certificados: [], tss: [], firmaId: "f1" };
  const tramites = [
    { id: "t1", tipo: "Activación de RNC", plazo: "2026-12-18", etapa: "en_proceso", porEntregar: false, pasos: [{ texto: "Pedir la clave", vence: "2026-12-03" }] },
    { id: "t2", tipo: "Carta", plazo: "2026-11-20", etapa: "pendiente", porEntregar: false, pasos: [] },
    { id: "t3", tipo: "Estado financiero", plazo: "2026-12-04", etapa: "completado", porEntregar: false, pasos: [] },
    { id: "t4", tipo: "Descargo", plazo: "2026-12-05", etapa: "completado", porEntregar: true, pasos: [] },
  ];
  const ev = eventosDeEmpresa({ ...base, tramites }, [], [], "2026-12", "2026-12-01").filter((e) => e.tipo === "tramite");
  assert.deepEqual(ev.map((e) => [e.fecha, e.titulo, e.estado]), [
    ["2026-11-20", "Entrega: Carta", "vencido"],
    ["2026-12-03", "Paso: Pedir la clave", "por_vencer"],
    ["2026-12-04", "Entregado: Estado financiero", "hecho"],
    ["2026-12-05", "Falta entregar: Descargo", "por_vencer"],
    ["2026-12-18", "Entrega: Activación de RNC", "pendiente"],
  ]);
  assert.equal(ev[0].enlace, "/firma/f1/tramites/e1/t2");
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, carla, ajeno, firma, cliente, otro, tramites, md, resp, ent, tareas, chat;
const comoFirma = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.usuario_id', ${ana}, true)`; return fn(tx); });
const leer = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  process.env.DATABASE_URL = url;
  [md, resp, ent, tareas, chat, tramites] = await Promise.all(["mensajes-db", "responsables", "entregas", "tareas", "chat", "tramites"].map((m) => import(`../lib/${m}.ts`)));
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-resp-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto, carla, ajeno] = await Promise.all(["Ana", "Beto", "Carla", "Ajeno"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma responsables ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false), (${firma}, ${carla}, false)`;
  await sql`SELECT crear_plantillas_tarea(${firma})`;
  await sql`SELECT crear_plantillas_mensaje_extra(${firma})`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id, responsable_id) VALUES ('Cliente Responsable SRL', '130000070', ${firma}, ${carla}) RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Otro Cliente SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM chat_mensajes WHERE firma_id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM plantillas_mensaje WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto}, ${carla}, ${ajeno})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

const SOLICITAR = "Solicitar facturas de compras para el 606 y dar seguimiento";
const quienes = async (titulo, empresa = cliente) => (await sql`
  SELECT DISTINCT t.responsable_id FROM tareas t WHERE t.firma_id = ${firma} AND t.titulo = ${titulo}
     AND t.empresa_id IS NOT DISTINCT FROM ${empresa} AND t.estado = 'pendiente'`).map((x) => x.responsable_id);

test("cada tarea le cae a quien es responsable del renglón; sin nadie, a quien es responsable del cliente", conBase, async () => {
  const [{ id: plantilla }] = await sql`SELECT id FROM plantillas_tarea WHERE firma_id = ${firma} AND titulo = ${SOLICITAR}`;
  await comoFirma((tx) => resp.guardarResponsabilidades(tx, { firmaId: firma, personaId: beto, plantillas: [plantilla], entregas: true, hoy: "2026-12-01" }));
  await comoFirma((tx) => generarTareas(tx, firma, "2026-12"));
  assert.deepEqual(await quienes(SOLICITAR), [beto]);
  assert.deepEqual(await quienes(SOLICITAR, otro), [beto]);
  assert.deepEqual(await quienes("Enviar constancias de declaraciones e ITBIS con fecha límite"), [carla], "sin responsable del renglón: la del cliente");
  assert.deepEqual(await quienes("Enviar constancias de declaraciones e ITBIS con fecha límite", otro), [null]);
  assert.equal((await resp.responsableEntregas(firma)).id, beto);
  // Pasar el renglón a otra persona mueve lo pendiente; quitarlo lo deja a la responsable del cliente.
  await comoFirma((tx) => resp.guardarResponsabilidades(tx, { firmaId: firma, personaId: ana, plantillas: [plantilla], entregas: false, hoy: "2026-12-01" }));
  assert.deepEqual(await quienes(SOLICITAR), [ana]);
  assert.equal((await resp.responsableEntregas(firma)).id, beto, "Ana no marcó las entregas: siguen siendo de Beto");
  await comoFirma((tx) => resp.guardarResponsabilidades(tx, { firmaId: firma, personaId: ana, plantillas: [], entregas: false, hoy: "2026-12-01" }));
  assert.deepEqual(await quienes(SOLICITAR), [carla]);
  assert.deepEqual(await quienes(SOLICITAR, otro), [null]);
  await assert.rejects(comoFirma((tx) => resp.guardarResponsabilidades(tx, { firmaId: firma, personaId: ajeno, plantillas: [plantilla], entregas: false, hoy: "2026-12-01" })), /no es del equipo/);
  // Al sacar a alguien de la firma, lo suyo queda sin responsable.
  await comoFirma((tx) => resp.soltarResponsabilidades(tx, firma, carla));
  assert.deepEqual(await quienes(SOLICITAR), [null]);
});

test("lo asignado y los recordatorios son tareas de su persona y se arrastran mientras sigan pendientes", conBase, async () => {
  const crear = (d) => comoFirma((tx) => tareas.crearTareaSuelta(tx, { firmaId: firma, tipo: "asignada", titulo: "Hacer la carta", fecha: "2026-11-20", hora: null, responsableId: beto, empresaId: cliente, creadoPor: ana, ...d }));
  await crear({});
  await crear({ tipo: "recordatorio", titulo: "Llamar", fecha: "2026-12-10", hora: "09:30" });
  await assert.rejects(crear({ responsableId: ajeno }), /alguien del equipo/);
  await assert.rejects(crear({ titulo: "  " }), /qué hay que hacer/);
  await assert.rejects(crear({ fecha: "10/12/2026" }), /fecha/);
  await assert.rejects(crear({ hora: "25:00" }), /hora/);
  const sin = await comoFirma((tx) => tareas.listarTareas(tx, firma, "2026-12", "firma"));
  assert.equal(sin.some((t) => t.titulo === "Hacer la carta"), false);
  const con = await comoFirma((tx) => tareas.listarTareas(tx, firma, "2026-12", "firma", true));
  assert.deepEqual(con.filter((t) => t.tipo !== "cronograma").map((t) => [t.titulo, t.tipo, t.hora]), [["Hacer la carta", "asignada", null], ["Llamar", "recordatorio", "09:30"]]);
  assert.equal(await comoFirma((tx) => tareas.misPendientes(tx, firma, beto, "2026-12-01")), 1, "lo atrasado cuenta; lo del 10 todavía no");
  const r = await comoFirma((tx) => tareas.recordatoriosEntre(tx, firma, "2026-12-01", "2026-12-31"));
  assert.deepEqual(r.map((x) => [x.titulo, x.responsable]), [["Llamar", "Beto"]]);
});

const nuevoTramite = (extra = {}) => leer(cliente, (tx) => tramites.crearTramiteNuevo(tx, {
  empresaId: cliente, usuarioId: ana, nombre: "Estado financiero", institucion: "otra", fecha: "2026-12-01", dias: 10, etapa: "en_proceso", esperaMotivo: null,
  esperaDias: null, responsable: beto, pasos: leerPasos("Pedir los datos | 1 | 3 (sin documento)\nPreparar el estado | 2 (sin documento)\nRevisar (sin documento)"), plantillaId: null, feriados: new Set(), ...extra,
}));

test("al marcar hecho un paso con espera, el siguiente no toca antes de que pasen esos días laborables", conBase, async () => {
  const id = await nuevoTramite();
  const pasos = () => leer(cliente, async (tx) => (await tramites.detalleTramite(tx, id)).pendientes);
  let p = await pasos();
  assert.deepEqual(p.map((x) => [x.estado, x.vence, x.espera_dias]), [["pendiente", "2026-12-02", 3], ["pendiente", "2026-12-03", null], ["pendiente", null, null]]);
  const marcar = (i, estado, hoy = "2026-12-04") => leer(cliente, (tx) => tramites.cambiarPendiente(tx, { tramiteId: id, pendienteId: p[i].id, estado, usuarioId: ana, hoy, feriados: new Set() }));
  assert.equal(await marcar(0, "espera_cliente"), null);
  assert.equal((await pasos())[0].estado, "espera_cliente");
  assert.deepEqual(await marcar(0, "hecho"), { siguiente: "Preparar el estado", vence: "2026-12-09" }, "viernes 4 + 3 laborables");
  p = await pasos();
  assert.deepEqual(p.map((x) => [x.estado, x.hecho, x.vence]), [["hecho", true, "2026-12-02"], ["pendiente", false, "2026-12-09"], ["pendiente", false, null]]);
  await assert.rejects(marcar(1, "terminado"), /estado del paso/);
  await assert.rejects(leer(cliente, (tx) => tx`UPDATE pendientes_tramite SET hecho = true WHERE id = ${p[1].id}`), /pendientes_tramite_estado_hecho/);
});

test("al terminar, la entrega avisa en el chat, cae como tarea y se envía con un clic", conBase, async () => {
  await comoFirma((tx) => resp.guardarResponsabilidades(tx, { firmaId: firma, personaId: beto, plantillas: [], entregas: true, hoy: "2026-12-01" }));
  const id = await nuevoTramite({ nombre: "Carta bancaria", pasos: [] });
  const pdf = Buffer.from("%PDF-1.4 prueba");
  const [{ id: doc }] = await leer(cliente, (tx) => tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por)
    VALUES (${cliente}, 'tramite', ${id}, 'carta.pdf', 'application/pdf', ${pdf.length}, ${createHash("sha256").update(pdf).digest("hex")}, ${pdf}, ${ana}) RETURNING id`);
  await assert.rejects(leer(cliente, (tx) => md.datosDe(tx, cliente, { tipo: "entrega", id })), /completado/);
  await leer(cliente, (tx) => tramites.cambiarEtapa(tx, { id, etapa: "completado", esperaMotivo: null, esperaDias: null, usuarioId: ana, hoy: "2026-12-04", feriados: new Set(), respuesta: null, entregaDocumento: doc }));
  const aviso = { firmaId: firma, empresaId: cliente, tramiteId: id, titulo: "Carta bancaria", cliente: "Cliente Responsable SRL", usuarioId: ana, hoy: "2026-12-04" };
  await ent.avisarEntregaLista(aviso);
  await ent.avisarEntregaLista(aviso); // no se repite
  const tarea = async () => (await sql`SELECT estado, responsable_id, tipo FROM tareas WHERE tramite_id = ${id}`).map((x) => ({ ...x }));
  assert.deepEqual(await tarea(), [{ estado: "pendiente", responsable_id: beto, tipo: "entrega" }]);
  const mensajes = (await chat.mensajesDelEquipo(firma, [cliente])).filter((m) => m.enlace);
  assert.equal(mensajes.length, 1);
  assert.match(mensajes[0].texto, /Listo para entregar: «Carta bancaria» de Cliente Responsable SRL/);
  assert.equal(mensajes[0].enlace, `/firma/${firma}/tramites/${cliente}/${id}`);
  const alertas = async () => (await leer(cliente, (tx) => alertasDeEmpresa(tx, { empresaId: cliente, hoy: "2026-12-04", propia: false })))
    .filter((a) => a.texto.startsWith("Trámite «Carta bancaria»")).map((a) => a.texto);
  assert.deepEqual(await alertas(), ["Trámite «Carta bancaria»: está listo, falta enviarle la entrega al cliente"]);

  const p = await leer(cliente, (tx) => md.datosDe(tx, cliente, { tipo: "entrega", id }));
  assert.deepEqual(p.enlace, { tipo: "documento", refId: doc, titulo: "Carta bancaria: carta.pdf" });
  const token = md.nuevoToken();
  const enviar = (texto) => leer(cliente, (tx) => md.registrarEnvio(tx, {
    empresaId: cliente, usuarioId: ana, clave: "entrega_tramite", nombre: "Entrega de trámite", texto, destino: "elegir", telefono: null, ref: { tipo: "entrega", id }, enlace: p.enlace, token,
  }));
  await assert.rejects(enviar("Sin el enlace"), /tiene que llevar el documento/);
  const envio = await enviar(`Aquí está: https://x.do/d/${token}`);
  const t = async () => (await sql`SELECT entrega_enviada IS NOT NULL AS enviada, etapa_avisada FROM tramites WHERE id = ${id}`)[0];
  assert.deepEqual({ ...(await t()) }, { enviada: true, etapa_avisada: "completado" });
  assert.equal((await tarea())[0].estado, "hecha");
  assert.deepEqual(await alertas(), []);
  await leer(cliente, (tx) => md.deshacerEnvio(tx, { mensajeId: envio, usuarioId: ana, administrador: false }));
  assert.equal((await t()).enviada, false);
  assert.equal((await tarea())[0].estado, "pendiente");
  // Si el trámite se reabre, la entrega pendiente se quita.
  await leer(cliente, (tx) => tramites.cambiarEtapa(tx, { id, etapa: "en_proceso", esperaMotivo: null, esperaDias: null, usuarioId: ana, hoy: "2026-12-04", feriados: new Set(), respuesta: null }));
  assert.deepEqual(await tarea(), []);
});

test("un trámite no puede nacer de la solicitud de otro cliente ni entregar su documento", conBase, async () => {
  const [{ id: ajena }] = await leer(otro, (tx) => tx`INSERT INTO solicitudes (empresa_id, origen, servicio, descripcion) VALUES (${otro}, 'escrito', 'Carta', 'Una carta') RETURNING id`);
  await assert.rejects(nuevoTramite({ solicitudId: ajena }), /otro cliente/);
  const [{ id: propia }] = await leer(cliente, (tx) => tx`INSERT INTO solicitudes (empresa_id, origen, servicio, descripcion) VALUES (${cliente}, 'escrito', 'Carta', 'Una carta') RETURNING id`);
  const id = await nuevoTramite({ solicitudId: propia });
  assert.equal((await leer(cliente, (tx) => tramites.detalleTramite(tx, id))).solicitud, "Carta");
  const pdf = Buffer.from("%PDF-1.4 ajeno");
  const [{ id: doc }] = await leer(otro, (tx) => tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por)
    VALUES (${otro}, 'tramite', ${otro}, 'ajeno.pdf', 'application/pdf', ${pdf.length}, ${createHash("sha256").update(pdf).digest("hex")}, ${pdf}, ${ana}) RETURNING id`);
  await assert.rejects(leer(cliente, (tx) => tx`UPDATE tramites SET entrega_documento_id = ${doc} WHERE id = ${id}`), /no es de este cliente/);
});
