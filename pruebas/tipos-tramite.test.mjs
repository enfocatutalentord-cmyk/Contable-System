// Reconstrucción 6a: tipos de trámite. Pasos en orden y con su documento, lo que se le pide al cliente, y el trámite que completa su
// solicitud y se envía una sola vez. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { leerPasos, pasosATexto, pideDocumento } from "../lib/tramites-pasos.ts";

test("«(sin documento)» marca el paso que no lleva papel; los demás sí lo piden", () => {
  const pasos = leerPasos("Llamar al cliente (sin documento)\nDepositar | 3 | 5\nVisitar | 1 (Sin Documento)");
  assert.deepEqual(pasos, [
    { texto: "Llamar al cliente", dia: null, documento: false }, { texto: "Depositar", dia: 3, espera: 5 }, { texto: "Visitar", dia: 1, documento: false },
  ]);
  assert.deepEqual(pasos.map(pideDocumento), [false, true, false]);
  assert.deepEqual(leerPasos(pasosATexto(pasos)), pasos);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, otraFirma, cliente, otro, tipos, tramites, md, ent;
const HOY = "2026-12-09";
const leer = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const subir = async (empresa, nombre) => {
  const pdf = Buffer.from(`%PDF-1.4 ${nombre}`);
  const [{ id }] = await leer(empresa, (tx) => tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por, carpeta)
    VALUES (${empresa}, 'expediente', ${empresa}, ${`${nombre}.pdf`}, 'application/pdf', ${pdf.length}, ${createHash("sha256").update(pdf).digest("hex")}, ${pdf}, ${ana}, '06') RETURNING id`);
  return id;
};
const nuevoTramite = (extra = {}) => leer(cliente, (tx) => tramites.crearTramiteNuevo(tx, {
  empresaId: cliente, usuarioId: ana, nombre: "Cambio de correo", institucion: "dgii", fecha: "2026-12-01", dias: 5, etapa: "en_proceso", esperaMotivo: null,
  esperaDias: null, responsable: ana, pasos: leerPasos("Llamar al cliente (sin documento)\nDepositar la solicitud\nRetirar la respuesta"), plantillaId: null, feriados: new Set(), sinDefinitivo: true, ...extra,
}));
const detalle = (id) => leer(cliente, (tx) => tramites.detalleTramite(tx, id));
const marcar = (tramiteId, pendienteId, estado, extra = {}) => leer(cliente, (tx) => tramites.cambiarPendiente(tx, { tramiteId, pendienteId, estado, usuarioId: ana, hoy: HOY, feriados: new Set(), ...extra }));
const etapa = (id, nueva, extra = {}) => leer(cliente, async (tx) => {
  await tramites.cambiarEtapa(tx, { id, etapa: nueva, esperaMotivo: null, esperaDias: null, usuarioId: ana, hoy: HOY, feriados: new Set(), respuesta: null, ...extra });
  return tramites.completarSolicitudDelTramite(tx, id);
});
const solicitud = async () => (await leer(cliente, (tx) => tx`
  INSERT INTO solicitudes (empresa_id, origen, servicio, descripcion, estado, creado_por) VALUES (${cliente}, 'tramite', 'Cambio de correo', 'Cambio de correo', 'en_proceso', ${ana}) RETURNING id`))[0].id;
const estadoDe = async (id) => (await sql`SELECT estado, documento_id FROM solicitudes WHERE id = ${id}`)[0];
const enviado = async (id) => (await sql`SELECT entrega_enviada IS NOT NULL AS e FROM tramites WHERE id = ${id}`)[0].e;

before(async () => {
  if (!sql) return;
  [tipos, tramites, md, ent] = await Promise.all(["tipos-tramite", "tramites", "mensajes-db", "entregas"].map((m) => import(`../lib/${m}.ts`)));
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-ttram-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = await Promise.all(["Ana", "Beto"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma tipos de trámite ${marca}`}) RETURNING id`;
  [{ id: otraFirma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Otra firma tipos de trámite ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
  await sql`UPDATE firmas SET responsable_entregas_id = ${beto} WHERE id = ${firma}`;
  await sql`SELECT crear_plantillas_mensaje_extra(${firma})`;
  await sql`SELECT crear_tipos_tramite(${firma})`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Trámites SRL', ${firma}) RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Otro de Trámites SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  const { db } = await import("../lib/db.ts");
  try {
    await sql`DELETE FROM chat_mensajes WHERE firma_id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM plantillas_mensaje WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id IN (${firma}, ${otraFirma})`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("«Creación de empresa» arranca con los 9 pasos del manual, sin tiempo estimado; los tipos son de la firma", conBase, async () => {
  const [t] = await tipos.tiposDeTramite(firma);
  assert.equal(t.nombre, "Creación de empresa");
  assert.equal(t.dias_estimados, null);
  assert.deepEqual(t.pasos.map((p) => p.texto), tramites.PASOS);
  assert.ok(t.pasos.every(pideDocumento));
  assert.equal((await tipos.tiposDeTramite(otraFirma)).length, 0);

  const [{ id: formatoAjeno }] = await sql`INSERT INTO plantillas_documento (firma_id, nombre, codigo, carpeta, archivo, archivo_nombre, campos)
    VALUES (${otraFirma}, 'Ajeno', 'AJ', '06', ${Buffer.from("x")}, 'a.docx', '{}') RETURNING id`;
  const fd = new FormData();
  fd.set("nombre", "  Cambio   de correo ");
  fd.set("institucion", "dgii");
  fd.set("pasos", JSON.stringify([{ texto: "Llamar", dia: "1", espera: "", documento: false, formato: "" }, { texto: "  ", documento: true }, { texto: "Depositar", dia: "", espera: "3", documento: true, formato: formatoAjeno }]));
  fd.set("requisitos", "Cédula\nPoder (opcional)");
  const leido = tipos.leerTipoTramite(fd);
  assert.deepEqual(leido.pasos, [{ texto: "Llamar", dia: 1, documento: false }, { texto: "Depositar", dia: null, espera: 3, formato: formatoAjeno }]);
  const id = await tipos.guardarTipoTramite(firma, ana, null, leido);
  const guardado = (await tipos.tiposDeTramite(firma)).find((x) => x.id === id);
  assert.equal(guardado.nombre, "Cambio de correo");
  assert.equal(guardado.pasos[1].formato, null, "un formato de otra firma no se guarda");
  await assert.rejects(tipos.guardarTipoTramite(firma, ana, null, leido), /Ya hay un tipo con ese nombre/);
  await assert.rejects(tipos.guardarTipoTramite(otraFirma, ana, id, leido), /ya no está/);
  await tipos.cambiarActivoTipoTramite(firma, id, false);
  assert.equal((await tipos.tiposDeTramite(firma)).length, 1);
  assert.equal((await tipos.tiposDeTramite(firma, true)).length, 2);

  fd.set("pasos", "[]");
  assert.throws(() => tipos.leerTipoTramite(fd), /al menos un paso/);
  fd.set("pasos", JSON.stringify([{ texto: "x", dia: "999" }]));
  assert.throws(() => tipos.leerTipoTramite(fd), /de 0 a 365/);
});

test("los pasos van en orden y no se cierran sin su documento; «No aplica» solo quien autoriza y con motivo", conBase, async () => {
  const id = await nuevoTramite();
  const p = (await detalle(id)).pendientes;
  assert.deepEqual(p.map((x) => x.pide_documento), [false, true, true]);
  await assert.rejects(marcar(id, p[1].id, "hecho", { documentoId: await subir(cliente, "adelantado") }), /Los pasos van en orden: primero termina «Llamar al cliente»/);
  await marcar(id, p[1].id, "en_proceso"); // trabajarlo antes sí se puede; cerrarlo no
  await marcar(id, p[0].id, "hecho");
  await assert.rejects(marcar(id, p[1].id, "hecho"), /no se cierra sin su documento/);
  await assert.rejects(marcar(id, p[1].id, "hecho", { documentoId: await subir(otro, "de-otro") }), /no es de este cliente/);
  await marcar(id, p[1].id, "hecho", { documentoId: await subir(cliente, "solicitud") });

  await assert.rejects(etapa(id, "completado"), /falta 1 paso por cerrar/);
  await assert.rejects(marcar(id, p[2].id, "no_aplica", { motivo: "Ya no hace falta" }), /Solo quien autoriza/);
  await assert.rejects(marcar(id, p[2].id, "no_aplica", { autoriza: true }), /por qué/);
  await marcar(id, p[2].id, "no_aplica", { autoriza: true, motivo: "La institución respondió en línea" });
  const d = await detalle(id);
  assert.deepEqual(d.pendientes.map((x) => [x.estado, x.hecho]), [["hecho", true], ["hecho", true], ["no_aplica", true]]);
  assert.equal(d.pendientes[1].documento, "solicitud.pdf");
  assert.equal(d.volantes.length, 1, "el documento del paso sale en los del trámite");
  assert.equal(await etapa(id, "completado"), null);
});

test("lo que se le pide al cliente: sale en el mensaje y, si es obligatorio, detiene el cierre", conBase, async () => {
  const tipo = await tipos.guardarTipoTramite(firma, ana, null, {
    nombre: "Acuerdo de pago", institucion: "dgii", dias: 3, pasos: [{ texto: "Depositar", dia: null, documento: false }],
    requisitos: [{ texto: "Cédula", obligatorio: true }, { texto: "Poder", obligatorio: false }], mensaje: "Hola. Para [servicio]:\n[requisitos]",
  });
  const t = (await tipos.tiposDeTramite(firma)).find((x) => x.id === tipo);
  const id = await nuevoTramite({ nombre: t.nombre, pasos: t.pasos, requisitos: t.requisitos, plantillaId: t.id });
  const d = await detalle(id);
  const msg = await leer(cliente, (tx) => md.datosDe(tx, cliente, { tipo: "pedido_tramite", id }));
  assert.equal(msg.texto, "Hola. Para [servicio]:\n[requisitos]");
  assert.equal(msg.datos.requisitos, "• Cédula\n• Poder (opcional)");
  await marcar(id, d.pendientes[0].id, "hecho");
  await assert.rejects(etapa(id, "completado"), /falta 1 requisito obligatorio/);
  await leer(cliente, (tx) => tramites.marcarRequisitoTramite(tx, { tramiteId: id, requisitoId: d.requisitos[0].id, estado: "recibido", usuarioId: ana }));
  await etapa(id, "completado");
  assert.deepEqual((await detalle(id)).requisitos.map((r) => [r.estado, r.quien]), [["recibido", "Ana"], ["pendiente", null]]);

  await assert.rejects(nuevoTramite({ etapa: "completado" }), /no se registra ya completado/);
});

test("al terminar el trámite, su solicitud queda por enviar; se envía una sola vez desde cualquiera de los dos", conBase, async () => {
  const sid = await solicitud();
  const id = await nuevoTramite({ pasos: [], solicitudId: sid });
  assert.equal(await etapa(id, "completado"), "sin_documento");
  assert.equal((await estadoDe(sid)).estado, "en_proceso");

  // Al reabrir y completar con el documento, queda «Completada, por enviar».
  const doc = await subir(cliente, "respuesta");
  await etapa(id, "en_proceso");
  assert.equal(await etapa(id, "completado", { entregaDocumento: doc }), "completada");
  assert.deepEqual({ ...(await estadoDe(sid)) }, { estado: "completada", documento_id: doc });

  // Reabrir el trámite la devuelve a «En proceso».
  await etapa(id, "en_proceso");
  assert.equal((await estadoDe(sid)).estado, "en_proceso");
  await etapa(id, "completado");

  // Una sola tarea de envío, aunque se avise dos veces.
  const aviso = { firmaId: firma, empresaId: cliente, tramiteId: id, titulo: "Cambio de correo", cliente: "Cliente Trámites SRL", usuarioId: ana, hoy: HOY };
  await ent.avisarEntregaLista(aviso);
  await ent.avisarEntregaLista(aviso);
  const tareas = async () => (await sql`SELECT estado FROM tareas WHERE (tramite_id = ${id} OR solicitud_id = ${sid}) AND tipo = 'entrega'`).map((x) => x.estado);
  assert.deepEqual(await tareas(), ["pendiente"]);

  // Enviada desde el trámite: la solicitud queda entregada; si se deshace, vuelve a quedar por enviar.
  await leer(cliente, (tx) => tx`UPDATE tramites SET entrega_enviada = now() WHERE id = ${id}`);
  assert.equal((await estadoDe(sid)).estado, "entregada");
  assert.deepEqual(await tareas(), ["hecha"]);
  await leer(cliente, (tx) => tx`UPDATE tramites SET entrega_enviada = NULL WHERE id = ${id}`);
  assert.equal((await estadoDe(sid)).estado, "completada");

  // Y al revés: entregada desde la solicitud, el trámite queda entregado.
  await leer(cliente, (tx) => tx`UPDATE solicitudes SET estado = 'entregada', entregada_en = now() WHERE id = ${sid}`);
  assert.equal(await enviado(id), true);
  // Reabrir un trámite ya entregado no le quita la entrega a la solicitud.
  await etapa(id, "en_proceso");
  assert.equal((await estadoDe(sid)).estado, "entregada");
});

test("con dos trámites, la solicitud espera al último", conBase, async () => {
  const sid = await solicitud();
  const uno = await nuevoTramite({ pasos: [], solicitudId: sid });
  const dos = await nuevoTramite({ pasos: [], solicitudId: sid });
  assert.equal(await etapa(uno, "completado", { entregaDocumento: await subir(cliente, "parte-1") }), "otros");
  assert.equal((await estadoDe(sid)).estado, "en_proceso");
  assert.equal(await etapa(dos, "completado", { entregaDocumento: await subir(cliente, "parte-2") }), "completada");
});

test("los trámites que ya estaban siguen como antes", conBase, async () => {
  const [{ id }] = await leer(cliente, (tx) => tx`INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por)
    VALUES (${cliente}, 'otra', 'De antes', '2026-11-01', '2026-12-01', ${ana}) RETURNING id`);
  const pasos = await leer(cliente, (tx) => tx`INSERT INTO pendientes_tramite (empresa_id, tramite_id, orden, texto, creado_por)
    VALUES (${cliente}, ${id}, 0, 'Primero', ${ana}), (${cliente}, ${id}, 1, 'Segundo', ${ana}) RETURNING id`);
  await marcar(id, pasos[1].id, "hecho"); // sin orden ni documento
  await etapa(id, "completado");
  assert.equal((await detalle(id)).etapa, "completado");
});
