// Reconstrucción 6b: el definitivo del trámite, los documentos de los trámites, el cronograma que ve el cliente y los recordatorios de pedidos.
// Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { leerPasos } from "../lib/tramites-pasos.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, cliente, otro, tramites, tipos, legales, md, alertas, exp;
const HOY = "2026-12-09";
const leer = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
let n = 0;
const subir = async (empresa, nombre, entidad = "expediente", entidadId = empresa, carpeta = "06") => {
  const pdf = Buffer.from(`%PDF-1.4 ${nombre} ${++n}`);
  const [{ id }] = await leer(empresa, (tx) => tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por, carpeta)
    VALUES (${empresa}, ${entidad}, ${entidadId}, ${`${nombre}.pdf`}, 'application/pdf', ${pdf.length}, ${createHash("sha256").update(pdf).digest("hex")}, ${pdf}, ${ana}, ${carpeta}) RETURNING id`);
  return id;
};
const nuevoTramite = (extra = {}) => leer(cliente, (tx) => tramites.crearTramiteNuevo(tx, {
  empresaId: cliente, usuarioId: ana, nombre: "Estatutos", institucion: "camara", fecha: "2026-12-01", dias: 5, etapa: "en_proceso", esperaMotivo: null,
  esperaDias: null, responsable: ana, pasos: leerPasos("Depositar | | | (sin documento)\nRetirar (sin documento)"), plantillaId: null, feriados: new Set(), ...extra,
}));
const detalle = (id) => leer(cliente, (tx) => tramites.detalleTramite(tx, id));
const etapa = (id, nueva, extra = {}) => leer(cliente, (tx) => tramites.cambiarEtapa(tx, { id, etapa: nueva, esperaMotivo: null, esperaDias: null, usuarioId: ana, hoy: HOY, feriados: new Set(), respuesta: null, ...extra }));
const marcar = (tramiteId, pendienteId, estado, extra = {}) => leer(cliente, (tx) => tramites.cambiarPendiente(tx, { tramiteId, pendienteId, estado, usuarioId: ana, hoy: HOY, feriados: new Set(), ...extra }));

before(async () => {
  if (!sql) return;
  [tramites, tipos, legales, md, alertas, exp] = await Promise.all(["tramites", "tipos-tramite", "legales", "mensajes-db", "alertas", "expediente"].map((m) => import(`../lib/${m}.ts`)));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-doccron-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma documentos y cronograma ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true)`;
  await sql`SELECT crear_plantillas_mensaje_extra(${firma})`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Definitivo SRL', ${firma}) RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Otro Definitivo SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  const { db } = await import("../lib/db.ts");
  try {
    await sql`DELETE FROM chat_mensajes WHERE firma_id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM plantillas_mensaje WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("un trámite que entrega documento no se completa sin su definitivo; los que no entregan ni los de antes lo piden", conBase, async () => {
  const id = await nuevoTramite({ pasos: [] });
  assert.equal((await detalle(id)).pide_definitivo, true);
  await assert.rejects(etapa(id, "completado"), /falta cargar el definitivo/);
  const doc = await subir(cliente, "sellado", "tramite", id, null);
  await etapa(id, "completado", { entregaDocumento: doc });
  assert.equal((await detalle(id)).entrega_documento_id, doc);
  // Un completado no se queda sin su definitivo.
  await assert.rejects(leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: null, clase: null })), /no se queda sin su definitivo/);
  await etapa(id, "en_proceso"); // reabrir sí se puede
  await leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: null, clase: null })); // y ahora quitarlo

  const sin = await nuevoTramite({ pasos: [], sinDefinitivo: true });
  assert.equal((await detalle(sin)).pide_definitivo, false);
  await etapa(sin, "completado");
  await assert.rejects(nuevoTramite({ pasos: [], etapa: "completado" }), /no se registra ya completado/);
  assert.ok(await nuevoTramite({ pasos: [], etapa: "completado", sinDefinitivo: true }));

  const [{ id: viejo }] = await leer(cliente, (tx) => tx`INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por)
    VALUES (${cliente}, 'otra', 'De antes', '2026-11-01', '2026-12-01', ${ana}) RETURNING id`);
  await etapa(viejo, "completado"); // sin reglas y sin definitivo, como antes
});

test("el definitivo es del trámite; si es legal, sale además en Documentos del cliente y se puede desmarcar sin borrarlo", conBase, async () => {
  const id = await nuevoTramite({ pasos: [] });
  const ajeno = await nuevoTramite({ pasos: [] });
  const deAjeno = await subir(cliente, "ajeno", "tramite", ajeno, null);
  await assert.rejects(leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: deAjeno, clase: null })), /no está en este trámite/);

  const doc = await subir(cliente, "estatutos-sellados", "tramite", id, null);
  await leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: doc, clase: "estatutos" }));
  let legal = await leer(cliente, (tx) => legales.documentosLegales(tx, cliente));
  assert.deepEqual(legal.map((d) => [d.id, d.clase_legal, d.tramite]), [[doc, "estatutos", "Estatutos"]]);
  assert.equal((await detalle(id)).definitivo_clase, "estatutos");
  const elementos = await leer(cliente, (tx) => exp.listarExpediente(tx, cliente));
  assert.ok(elementos.some((e) => e.titulo === "Definitivo: Estatutos" && e.carpeta === "01"));

  // Una clase que no existe no se guarda.
  await assert.rejects(leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: doc, clase: "inventada" })), /Elige qué documento legal es/);
  assert.equal((await detalle(id)).definitivo_clase, "estatutos", "queda como estaba");
  await leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: doc, clase: null }));
  assert.equal((await detalle(id)).definitivo_clase, null);
  await leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: doc, clase: "acta" }));

  assert.equal(await leer(cliente, (tx) => legales.retirarLegal(tx, { documentoId: doc, usuarioId: ana, volver: false })), "desmarcado");
  legal = await leer(cliente, (tx) => legales.documentosLegales(tx, cliente));
  assert.equal(legal.length, 0);
  assert.equal((await sql`SELECT eliminado FROM documentos WHERE id = ${doc}`)[0].eliminado, false, "el archivo sigue guardado");
});

test("solo quien autoriza dice que un trámite no entrega documento, y queda en la cronología", conBase, async () => {
  const id = await nuevoTramite({ pasos: [] });
  await assert.rejects(leer(cliente, (tx) => tramites.quitarDefinitivo(tx, { tramiteId: id, usuarioId: ana, hoy: HOY, autoriza: false })), /Solo quien autoriza/);
  await leer(cliente, (tx) => tramites.quitarDefinitivo(tx, { tramiteId: id, usuarioId: ana, hoy: HOY, autoriza: true }));
  const d = await detalle(id);
  assert.equal(d.pide_definitivo, false);
  assert.match(d.notas[0].texto, /no entrega documento/);
  await assert.rejects(leer(cliente, (tx) => tramites.quitarDefinitivo(tx, { tramiteId: id, usuarioId: ana, hoy: HOY, autoriza: true })), /ya no pide definitivo/);
  await etapa(id, "completado");
});

test("un tipo puede decir que no entrega documento y sus trámites nacen así", conBase, async () => {
  const id = await tipos.guardarTipoTramite(firma, ana, null, {
    nombre: "Actualización de datos", institucion: "dgii", dias: 2, pasos: [{ texto: "Hacerla", dia: null, documento: false }], requisitos: [], mensaje: null, sinDefinitivo: true,
  });
  const otroTipo = await tipos.guardarTipoTramite(firma, ana, null, { nombre: "Con papel", institucion: "dgii", dias: 2, pasos: [{ texto: "Hacerla", dia: null }], requisitos: [], mensaje: null });
  const lista = await tipos.tiposDeTramite(firma);
  assert.equal(lista.find((t) => t.id === id).entrega_documento, false);
  assert.equal(lista.find((t) => t.id === otroTipo).entrega_documento, true);
});

test("Documentos de los trámites: lo que se trabaja, los definitivos y los que lo esperan", conBase, async () => {
  const id = await nuevoTramite({ nombre: "Poder", pasos: leerPasos("Redactar\nFirmar") });
  const d = await detalle(id);
  const trabajo = await subir(cliente, "borrador", "tramite", id, null);
  await marcar(id, d.pendientes[0].id, "hecho", { documentoId: await subir(cliente, "paso-uno") });
  const final = await subir(cliente, "poder-sellado", "tramite", id, null);
  await leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: final, clase: null }));
  const esperando = await nuevoTramite({ nombre: "Esperando" , pasos: [] });
  const { documentos, faltan } = await leer(cliente, (tx) => tramites.documentosDeTramites(tx));
  const de = documentos.filter((x) => x.tramite_id === id);
  assert.deepEqual(de.map((x) => [x.nombre, x.definitivo]).sort(), [["borrador.pdf", false], ["paso-uno.pdf", false], ["poder-sellado.pdf", true]]);
  assert.ok(documentos.every((x) => x.id !== undefined));
  assert.ok(faltan.some((t) => t.id === esperando), "el que no tiene definitivo está en la lista de faltantes");
  assert.ok(!faltan.some((t) => t.id === id));
  assert.ok(trabajo);
});

test("el cronograma del cliente: pasos con su nombre, sin notas ni documentos de trabajo; el definitivo solo después de enviado", conBase, async () => {
  const id = await nuevoTramite({ nombre: "Registro mercantil", pasos: leerPasos("Pedir la clave (sin documento)\nDepositar | 3 (sin documento)\nRetirar | 6 (sin documento)\nPaso que no aplica | 7 (sin documento)") });
  const d = await detalle(id);
  await leer(cliente, (tx) => tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por) VALUES (${cliente}, ${id}, ${HOY}, 'El cliente no contesta, ojo', ${ana})`);
  await marcar(id, d.pendientes[0].id, "hecho");
  await marcar(id, d.pendientes[1].id, "en_proceso");
  await marcar(id, d.pendientes[3].id, "no_aplica", { autoriza: true, motivo: "No hace falta" });
  const final = await subir(cliente, "registro-final", "tramite", id, null);
  await leer(cliente, (tx) => tramites.ponerDefinitivo(tx, { tramiteId: id, documentoId: final, clase: null }));

  const c = await leer(cliente, (tx) => tramites.cronogramaDeTramite(tx, id, HOY));
  assert.deepEqual(c.pasos.map((p) => [p.texto, p.estado]), [["Pedir la clave", "hecho"], ["Depositar", "en_proceso"], ["Retirar", "pendiente"]], "«No aplica» no se le muestra");
  assert.equal(c.entrega, (await detalle(id)).plazo);
  assert.equal(c.definitivoId, null, "todavía no se le ha enviado");
  assert.ok(!JSON.stringify(c).includes("no contesta"), "las notas internas no salen");
  assert.ok(!JSON.stringify(c).includes("Ana"), "ni nombres del equipo");

  await marcar(id, d.pendientes[1].id, "hecho");
  await marcar(id, d.pendientes[2].id, "hecho");
  await etapa(id, "completado", { entregaDocumento: final });
  await leer(cliente, (tx) => tx`UPDATE tramites SET entrega_enviada = now() WHERE id = ${id}`);
  const luego = await leer(cliente, (tx) => tramites.cronogramaDeTramite(tx, id, HOY));
  assert.equal(luego.definitivoId, final);
  assert.equal(luego.entregado, true);
  assert.equal(luego.entrega, null);
  assert.ok((await leer(cliente, (tx) => tramites.tramitesDelCliente(tx))).some((t) => t.id === id));
  assert.equal(await leer(otro, (tx) => tramites.cronogramaDeTramite(tx, id, HOY)), null, "otra empresa no lo ve");
});

test("el enlace del cronograma: mensaje de la firma, enlace de 30 días que se busca por su hash y que se puede retirar", conBase, async () => {
  const id = await nuevoTramite({ nombre: "Marca", pasos: [] });
  const p = await leer(cliente, (tx) => md.datosDe(tx, cliente, { tipo: "cronograma", id }));
  assert.equal(p.enlace.tipo, "cronograma");
  assert.equal(p.datos["trámite"], "Marca");
  const token = md.nuevoToken();
  const mid = await leer(cliente, (tx) => md.registrarEnvio(tx, {
    empresaId: cliente, usuarioId: ana, clave: "cronograma_tramite", nombre: "Cronograma del trámite", texto: `Mire: https://x.do/c/${token}`, destino: "elegir",
    telefono: null, ref: { tipo: "cronograma", id }, enlace: p.enlace, token,
  }));
  assert.ok(mid);
  const e = await md.enlaceVigente(token);
  assert.equal(e.tipo, "cronograma");
  assert.equal(e.ref_id, id);
  assert.equal(await md.enlaceVigente("a".repeat(30)), null);
  await sql`UPDATE enlaces_documento SET revocado_en = now() WHERE id = ${(await sql`SELECT enlace_id FROM mensajes_enviados WHERE id = ${mid}`)[0].enlace_id}`;
  assert.equal(await md.enlaceVigente(token), null, "retirado");
  assert.equal((await sql`SELECT count(*)::int AS n FROM plantillas_mensaje WHERE firma_id = ${firma} AND clave = 'cronograma_tramite'`)[0].n, 1);
});

const avisos = (empresa) => leer(empresa, (tx) => alertas.alertasDeEmpresa(tx, { empresaId: empresa, hoy: HOY, propia: false }));
const enviarPedido = (empresa, tipo, id, cuando) => leer(empresa, (tx) => tx`
  INSERT INTO mensajes_enviados (empresa_id, clave, nombre, texto, destino, ref_tipo, ref_id, enviado_por, enviado_en)
  VALUES (${empresa}, 'requisitos_servicio', 'Requisitos', 'texto', 'elegir', ${tipo}, ${id}, ${ana}, ${cuando})`);

test("pedido sin respuesta de un trámite: a los 3 días laborables sale la alerta y enviar de nuevo la apaga", conBase, async () => {
  const id = await nuevoTramite({ nombre: "Con pedido", pasos: [], requisitos: [{ texto: "Cédula", obligatorio: true }] });
  const alerta = async () => (await avisos(cliente)).filter((a) => a.tipo === "pedido" && a.enlace.endsWith(id));
  assert.equal((await alerta()).length, 0, "sin haberlo pedido, no hay alerta");
  await enviarPedido(cliente, "pedido_tramite", id, "2026-12-07T12:00:00-04:00"); // lunes: toca el jueves 10
  assert.equal((await alerta()).length, 0, "pasaron 2 días laborables");
  await leer(cliente, (tx) => tx`UPDATE mensajes_enviados SET enviado_en = '2026-12-03T12:00:00-04:00' WHERE ref_id = ${id}`); // jueves 3: tocó el martes 8
  const [a] = await alerta();
  assert.match(a.texto, /no ha respondido/);
  assert.deepEqual(a.mensaje, { clave: "requisitos_servicio", ref: { tipo: "pedido_tramite", id } });
  await enviarPedido(cliente, "pedido_tramite", id, "2026-12-09T08:00:00-04:00"); // volverlo a pedir apaga la alerta
  assert.equal((await alerta()).length, 0);
  await leer(cliente, (tx) => tx`UPDATE mensajes_enviados SET enviado_en = '2026-11-20T12:00:00-04:00' WHERE ref_id = ${id}`);
  assert.equal((await alerta()).length, 1, "y vuelve cuando pasan otros 3 sin respuesta");
  // Llegó lo que faltaba: ya no se avisa.
  const d = await detalle(id);
  await leer(cliente, (tx) => tramites.marcarRequisitoTramite(tx, { tramiteId: id, requisitoId: d.requisitos[0].id, estado: "recibido", usuarioId: ana }));
  assert.equal((await alerta()).length, 0);
});

test("pedido sin respuesta de una solicitud: lo mismo", conBase, async () => {
  const [{ id }] = await leer(cliente, (tx) => tx`INSERT INTO solicitudes (empresa_id, origen, servicio, descripcion, estado, creado_por)
    VALUES (${cliente}, 'tramite', 'Activación de RNC', 'Activación de RNC', 'en_proceso', ${ana}) RETURNING id`);
  await leer(cliente, (tx) => tx`INSERT INTO requisitos_solicitud (empresa_id, solicitud_id, texto, obligatorio) VALUES (${cliente}, ${id}, 'Cédula', true)`);
  await enviarPedido(cliente, "pedido", id, "2026-12-03T12:00:00-04:00");
  const [a] = (await avisos(cliente)).filter((x) => x.tipo === "pedido" && x.enlace.endsWith(id));
  assert.match(a.texto, /Activación de RNC/);
  assert.deepEqual(a.mensaje.ref, { tipo: "pedido", id });
  await leer(cliente, (tx) => tx`UPDATE solicitudes SET estado = 'descartada' WHERE id = ${id}`);
  assert.equal((await avisos(cliente)).filter((x) => x.tipo === "pedido" && x.enlace.endsWith(id)).length, 0);
});
