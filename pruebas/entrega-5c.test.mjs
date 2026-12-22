// Reconstrucción 5c: tareas «en proceso», la alerta de un impuesto que solo se quita con su acuse o la notificación de la DGII, el aviso
// de impuestos sin confirmar y las secciones nuevas del reporte del mes. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { anotarPendiente, repartirAgenda } from "../lib/agenda-auxiliar.ts";
import { alertasDeEmpresa, grupoDeAlerta } from "../lib/alertas.ts";
import { db } from "../lib/db.ts";
import { estadoDelMes, guardarAcuse, quitarPresentacion, tieneAcuse } from "../lib/impuestos-mes.ts";
import { armarReporte, comoLoAprobado, huellaReporte, tablaReporte } from "../lib/reporte-mensual.ts";
import { crearTareaSuelta, misPendientes } from "../lib/tareas.ts";

test("«falta confirmar sus impuestos» va en la campana de impuestos", () => {
  assert.equal(grupoDeAlerta("sin_impuestos"), "impuestos");
});

test("lo que está en proceso y es de más adelante sigue en «próximos»", () => {
  const p = { id: "a", titulo: "a", desde: "2026-12-15", hasta: "2026-12-15", hora: null, estado: "en_proceso", tipo: "asignada" };
  assert.deepEqual(repartirAgenda([p], "2026-12-11", "2026-12-11", new Set()).proximos.map((x) => x.id), ["a"]);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, cliente;

const comoFirma = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.usuario_id', ${ana}, true)`; return fn(tx); });
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${cliente}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-5c-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma 5c ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true)`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id, creada) VALUES ('Cliente 5c SRL', ${firma}, '2026-01-05') RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM tareas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("una tarea pasa a en proceso, sigue contando como pendiente y puede volver", conBase, async () => {
  await comoFirma((tx) => crearTareaSuelta(tx, { firmaId: firma, tipo: "asignada", titulo: "Preparar carta", fecha: "2026-12-08", hora: null, responsableId: ana, empresaId: cliente, creadoPor: ana }));
  const [{ id }] = await sql`SELECT id FROM tareas WHERE firma_id = ${firma}`;
  const anotar = (accion) => comoFirma((tx) => anotarPendiente(tx, { firmaId: firma, tareaId: id, usuarioId: ana, accion, hoy: "2026-12-08" }));
  const estado = async () => (await sql`SELECT estado FROM tareas WHERE id = ${id}`)[0].estado;
  await anotar("en_proceso");
  assert.equal(await estado(), "en_proceso");
  assert.equal(await comoFirma((tx) => misPendientes(tx, firma, ana, "2026-12-08")), 1);
  assert.equal(await comoFirma((tx) => misPendientes(tx, firma, null, "2026-12-08")), 1, "sin persona: las de todo el equipo");
  await anotar("pendiente");
  assert.equal(await estado(), "pendiente");
  const m = await sql`SELECT que FROM tarea_movimientos WHERE tarea_id = ${id} ORDER BY creado`;
  assert.deepEqual(m.map((x) => x.que), ["en_proceso", "pendiente"]);
  await anotar("en_proceso");
  await anotar("hecha");
  assert.equal(await estado(), "hecha");
});

const HOY = "2026-12-08";
const impuestos = async () => (await leer((tx) => alertasDeEmpresa(tx, { empresaId: cliente, hoy: HOY, propia: false })))
  .filter((a) => grupoDeAlerta(a.tipo) === "impuestos");

test("sin impuestos confirmados no salen declaraciones: solo el aviso de confirmarlos", conBase, async () => {
  assert.deepEqual((await impuestos()).map((a) => [a.tipo, a.texto.slice(0, 31)]), [["sin_impuestos", "Falta confirmar sus impuestos e"]]);
});

test("la alerta de un impuesto sigue hasta que tiene su acuse; los meses viejos no se pierden", conBase, async () => {
  await leer((tx) => tx`INSERT INTO obligaciones_empresa (empresa_id, clave, activa) VALUES (${cliente}, 'f606', true), (${cliente}, 'it1', false)`);
  // La firma trabaja desde octubre: septiembre vence el 15 de octubre y también debe salir.
  await sql`UPDATE firmas SET fecha_arranque = '2026-10-01' WHERE id = ${firma}`;
  const textos = async () => (await impuestos()).map((a) => a.texto).sort();
  assert.deepEqual(await textos(), [
    "606 de noviembre sin presentar: vence el 15/12/2026 (faltan 7 días)",
    "606 de octubre sin presentar: venció el 15/11/2026",
    "606 de septiembre sin presentar: venció el 15/10/2026",
  ]);
  const presentar = (periodo) => leer((tx) => tx`
    INSERT INTO envios_dgii (empresa_id, formato, periodo, huella, registros, enviado_por) VALUES (${cliente}, '606', ${periodo}, 'x', 0, ${ana})`);
  await presentar("202609");
  await presentar("202610");
  await presentar("202611");
  assert.deepEqual(await textos(), [
    "606 de noviembre presentado: falta cargar el acuse o la notificación de la DGII",
    "606 de octubre presentado: falta cargar el acuse o la notificación de la DGII",
    "606 de septiembre presentado: falta cargar el acuse o la notificación de la DGII",
  ]);
  assert.equal((await impuestos()).find((a) => /noviembre/.test(a.texto)).enlace, `/e/${cliente}/dgii?mes=2026-11#f606`);
  assert.equal((await leer((tx) => estadoDelMes(tx, "202611", HOY))).declaraciones[0].sinAcuse, true);

  const acuse = (periodo, n) => leer((tx) => guardarAcuse(tx, { empresaId: cliente, usuarioId: ana, formato: "606", periodo, constancia: { nombre: "acuse.png", bytes: new Uint8Array([...png, n]) } }));
  await assert.rejects(leer((tx) => guardarAcuse(tx, { empresaId: cliente, usuarioId: ana, formato: "606", periodo: "202611", constancia: null })), /Elige el archivo/);
  await assert.rejects(acuse("202608", 1), /Primero márcalo como presentado/);
  await acuse("202609", 2);
  await acuse("202610", 3);
  await acuse("202611", 4);
  assert.deepEqual(await textos(), []);
  assert.equal(await leer((tx) => tieneAcuse(tx, "606", "202611")), true);
  assert.equal((await leer((tx) => estadoDelMes(tx, "202611", HOY))).declaraciones[0].sinAcuse, false);

  // Quitar la marca retira también el acuse y vuelve a avisar.
  await leer((tx) => quitarPresentacion(tx, "606", "202611"));
  assert.deepEqual(await textos(), ["606 de noviembre sin presentar: vence el 15/12/2026 (faltan 7 días)"]);
});

test("el reporte del mes lleva las solicitudes atendidas, los trámites con su paso y los documentos preparados", conBase, async () => {
  await leer(async (tx) => {
    const [{ id: doc }] = await tx`
      INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, descripcion, subido_por, carpeta, anio)
      VALUES (${cliente}, 'expediente', ${cliente}, 'carta.png', 'image/png', 3, ${"a".repeat(64)}, ${Buffer.from([1, 2, 3])}, 'Carta de trabajo', ${ana}, '06', 2026) RETURNING id`;
    await tx`INSERT INTO solicitudes (empresa_id, descripcion, estado, documento_id, completada_en, entregada_en, origen)
      VALUES (${cliente}, 'Carta para el banco', 'entregada', ${doc}, '2026-11-20T15:00:00Z', '2026-11-21T15:00:00Z', 'whatsapp')`;
    const [{ id: t }] = await tx`INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por, creado)
      VALUES (${cliente}, 'dgii', 'Cambio de dirección', '2026-11-03', '2026-12-30', ${ana}, '2026-11-03T15:00:00Z') RETURNING id`;
    await tx`INSERT INTO pendientes_tramite (empresa_id, tramite_id, orden, texto, hecho, hecho_en, estado, creado_por) VALUES
      (${cliente}, ${t}, 1, 'Depositar', true, '2026-11-05T15:00:00Z', 'hecho', ${ana}), (${cliente}, ${t}, 2, 'Retirar la respuesta', false, NULL, 'pendiente', ${ana})`;
  });
  const d = await leer((tx) => armarReporte(tx, cliente, "202611", HOY));
  assert.deepEqual(d.solicitudes.map((s) => [s.que, s.estado]), [["Carta para el banco", "Entregada"]]);
  assert.deepEqual(d.tramites.map((t) => [t.nombre, t.paso, t.estado]), [["Cambio de dirección · DGII", "1 de 2 pasos hechos · sigue: Retirar la respuesta", "En curso"]]);
  assert.deepEqual(d.documentos.map((x) => x.nombre), ["Carta de trabajo"]);
  const todas = ["servicios", "solicitudes", "tramites", "documentos", "facturas"];
  const t = tablaReporte(d, null, { empresa: "Firma", generado: "hoy" }, todas);
  assert.deepEqual(t.negritas.map((i) => t.filas[i][0]), ["1. Actividades del mes", "Trámites", "2. Solicitudes atendidas",
    "3. Trámites y en qué paso van", "4. Documentos preparados", "5. Facturas del mes"]);

  // Un reporte aprobado antes de la 5c no trae esas secciones: no se marca como cambiado ni salen en su PDF.
  const { solicitudes, tramites, documentos, actividades, ...viejo } = d;
  assert.ok(solicitudes && tramites && documentos && actividades);
  assert.equal(huellaReporte(comoLoAprobado(d, viejo)), huellaReporte(viejo));
  assert.equal(huellaReporte(comoLoAprobado(d, d)), huellaReporte(d));
  const tv = tablaReporte(viejo, null, { empresa: "Firma", generado: "hoy" }, todas);
  assert.deepEqual(tv.negritas.map((i) => tv.filas[i][0]), ["1. Servicios realizados en el mes", "2. Facturas del mes"]);
});
