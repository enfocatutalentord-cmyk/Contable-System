// Rediseño de la firma, entrega 5: pasos que se editan, mueven y quitan; cierre sin completar; «esperando al cliente»; tiempo dedicado y la
// empresa en constitución que pasa a ser cliente sola. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { leerPasos } from "../lib/tramites-pasos.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, cliente, nuevaEmpresa, tramites, solicitudes;
const HOY = "2026-12-22";
const leer = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const crear = (empresa, extra = {}) => leer(empresa, (tx) => tramites.crearTramiteNuevo(tx, {
  empresaId: empresa, usuarioId: ana, nombre: "Registro mercantil", institucion: "camara", fecha: HOY, dias: 10, etapa: "pendiente", esperaMotivo: null,
  esperaDias: null, responsable: ana, pasos: leerPasos("Reunir documentos\nDepositar\nRetirar"), plantillaId: null, feriados: new Set(), sinDefinitivo: true, ...extra,
}));
const detalle = (empresa, id) => leer(empresa, (tx) => tramites.detalleTramite(tx, id));
const textos = async (id) => (await detalle(cliente, id)).pendientes.map((p) => p.texto);

before(async () => {
  if (!sql) return;
  [tramites, solicitudes] = await Promise.all([import("../lib/tramites.ts"), import("../lib/solicitudes.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-tramn-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = [await usuario("Ana"), await usuario("Beto")];
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma trámites nuevos ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Pasos SRL', ${firma}) RETURNING id`;
  [{ id: nuevaEmpresa }] = await sql`INSERT INTO empresas (nombre, firma_id, estado_cliente, en_constitucion, nombre_provisional)
    VALUES ('Nombre Provisional', ${firma}, 'prospecto', true, true) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  const { db } = await import("../lib/db.ts");
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("los pasos se editan, se mueven y se quitan, con su responsable y sus notas", conBase, async () => {
  const id = await crear(cliente);
  const [a, b, c] = (await detalle(cliente, id)).pendientes;
  await leer(cliente, (tx) => tramites.editarPaso(tx, { tramiteId: id, pendienteId: b.id, texto: "Depositar en la Cámara", vence: "2026-12-28", espera: 3, responsable: beto, notas: "Ir temprano" }));
  const editado = (await detalle(cliente, id)).pendientes[1];
  assert.deepEqual([editado.texto, editado.vence, editado.espera_dias, editado.responsable, editado.notas], ["Depositar en la Cámara", "2026-12-28", 3, "Beto", "Ir temprano"]);

  await leer(cliente, (tx) => tramites.moverPaso(tx, id, c.id, "arriba"));
  assert.deepEqual(await textos(id), ["Reunir documentos", "Retirar", "Depositar en la Cámara"]);
  await leer(cliente, (tx) => tramites.moverPaso(tx, id, a.id, "arriba")); // ya es el primero: no cambia
  assert.deepEqual(await textos(id), ["Reunir documentos", "Retirar", "Depositar en la Cámara"]);
  await leer(cliente, (tx) => tramites.quitarPaso(tx, id, c.id));
  assert.deepEqual(await textos(id), ["Reunir documentos", "Depositar en la Cámara"]);
});

test("«esperando al cliente» vuelve a «en proceso» cuando llega lo obligatorio", conBase, async () => {
  const id = await crear(cliente, { requisitos: [{ texto: "Cédula", obligatorio: true }] });
  await sql`UPDATE tramites SET etapa = 'esperando' WHERE id = ${id}`;
  const [r] = (await detalle(cliente, id)).requisitos;
  await leer(cliente, (tx) => tramites.marcarRequisitoTramite(tx, { tramiteId: id, requisitoId: r.id, estado: "recibido", usuarioId: ana }));
  assert.equal((await detalle(cliente, id)).etapa, "en_proceso");
});

test("se cierra sin completar con su motivo, y no desde el cambio de estado", conBase, async () => {
  const id = await crear(cliente);
  await assert.rejects(leer(cliente, (tx) => tramites.cerrarTramite(tx, { id, como: "descartado", motivo: " ", usuarioId: ana, hoy: HOY })), /motivo/i);
  await assert.rejects(leer(cliente, (tx) => tramites.cambiarEtapa(tx, { id, etapa: "cancelado", esperaMotivo: null, esperaDias: null, usuarioId: ana, hoy: HOY, feriados: new Set(), respuesta: null })));
  await leer(cliente, (tx) => tramites.cerrarTramite(tx, { id, como: "descartado", motivo: "El cliente desistió", usuarioId: ana, hoy: HOY }));
  const d = await detalle(cliente, id);
  assert.equal(d.etapa, "descartado");
  assert.match(d.respuesta, /El cliente desistió/);
  assert.equal(tramites.tramiteCerrado(d.etapa), true);
});

test("el tiempo dedicado se anota en el trámite", conBase, async () => {
  const id = await crear(cliente);
  await leer(cliente, (tx) => tx`INSERT INTO tiempos_solicitud (empresa_id, tramite_id, usuario_id, fecha, dias, minutos_dia, creado_por) VALUES (${cliente}, ${id}, ${beto}, ${HOY}, 2, 45, ${ana})`);
  const t = await leer(cliente, (tx) => solicitudes.tiemposDeTramite(tx, id));
  assert.equal(solicitudes.minutosDe(t), 90);
});

test("la empresa en constitución pasa a ser cliente al tener RNC y nombre definitivo, y avisa a la administradora", conBase, async () => {
  await crear(nuevaEmpresa, { creaEmpresa: true });
  const ficha = async () => (await sql`SELECT estado_cliente, tipo_cliente FROM empresas WHERE id = ${nuevaEmpresa}`)[0];
  await sql`UPDATE empresas SET rnc = '133809249' WHERE id = ${nuevaEmpresa}`;
  assert.equal((await ficha()).estado_cliente, "prospecto", "con el nombre provisional todavía no");
  await sql`UPDATE empresas SET nombre = 'Definitiva SRL', nombre_provisional = false WHERE id = ${nuevaEmpresa}`;
  assert.deepEqual({ ...(await ficha()) }, { estado_cliente: "activo", tipo_cliente: "por_trabajo" });
  const avisos = await sql`SELECT usuario_id FROM avisos_usuario WHERE enlace = ${`/e/${nuevaEmpresa}/empresa`}`;
  assert.deepEqual(avisos.map((a) => a.usuario_id), [ana]);
});
