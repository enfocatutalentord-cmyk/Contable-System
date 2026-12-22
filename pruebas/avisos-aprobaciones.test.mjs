// Rediseño de la firma, entrega 6: avisos (aprobaciones, chat, citas y lo de hoy), «enviar a aprobación» con rechazo y el comprobante de un
// envío que no se borra. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, cliente, lib, avisos, bandeja;
const leer = (usuario, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${cliente}, true), set_config('app.usuario_id', ${usuario}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const de = async (usuario) => (await sql`SELECT titulo, texto FROM avisos_usuario WHERE firma_id = ${firma} AND usuario_id = ${usuario} ORDER BY creado`).map((a) => a.titulo);
const solicitud = async () => (await leer(beto, (tx) => tx`
  INSERT INTO solicitudes (empresa_id, origen, servicio, descripcion, creado_por) VALUES (${cliente}, 'agenda', 'Carta', 'Para el banco', ${beto}) RETURNING id`))[0].id;

before(async () => {
  if (!sql) return;
  [lib, avisos, bandeja] = await Promise.all([import("../lib/aprobaciones.ts"), import("../lib/avisos.ts"), import("../lib/bandeja.ts")]);
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-avis-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = [await usuario("Ana"), await usuario("Beto")];
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma avisos ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Avisos SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  const { db } = await import("../lib/db.ts");
  try {
    await sql`DELETE FROM chat_mensajes WHERE firma_id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("enviar a aprobación avisa a la administradora; devolver, rechazar y aprobar avisan a quien lo pidió", conBase, async () => {
  const sid = await solicitud();
  const pedir = () => leer(beto, async (tx) => lib.solicitarAprobacion(tx, { empresaId: cliente, usuarioId: beto, tipo: "solicitud", referenciaId: sid, ...await lib.tituloDe(tx, "solicitud", sid) }));
  const id = await pedir();
  assert.deepEqual(await de(ana), ["Te piden una aprobación"]);
  await assert.rejects(leer(beto, (tx) => lib.rechazar(tx, { empresaId: cliente, usuarioId: beto, id, motivo: "no va" })), /no lo rechaza/);
  await assert.rejects(leer(ana, (tx) => lib.rechazar(tx, { empresaId: cliente, usuarioId: ana, id, motivo: " " })), /por qué/);
  await leer(ana, (tx) => lib.devolver(tx, { empresaId: cliente, usuarioId: ana, id, motivo: "Falta la firma" }));
  await pedir();
  await leer(ana, (tx) => lib.rechazar(tx, { empresaId: cliente, usuarioId: ana, id, motivo: "No corresponde" }));
  assert.equal((await leer(ana, (tx) => lib.aprobacionDe(tx, "solicitud", sid))).estado, "rechazada");
  await pedir(); // un trabajo rechazado se puede volver a mandar
  await leer(ana, (tx) => lib.aprobar(tx, { empresaId: cliente, usuarioId: ana, id }));
  assert.deepEqual(await de(beto), ["Te lo devolvieron para corregir", "Lo rechazaron", "Aprobado, ya puedes enviarlo"]);
});

test("el mensaje del chat avisa a los demás del equipo y el contador baja al verlos", conBase, async () => {
  await sql`INSERT INTO chat_mensajes (firma_id, hilo, autor_id, texto) VALUES (${firma}, 'general', ${ana}, 'Reunión a las 3')`;
  assert.ok((await de(beto)).includes("Mensaje de Ana"));
  assert.ok(!(await de(ana)).includes("Mensaje de Ana"));
  assert.ok((await avisos.avisosSinVer(firma, beto)) > 0);
  await avisos.marcarAvisosVistos(firma, beto);
  assert.equal(await avisos.avisosSinVer(firma, beto), 0);
});

test("la cita avisa al agendarla y 30 minutos antes, una sola vez; lo que vence hoy, una vez al día", conBase, async () => {
  await leer(beto, (tx) => tx`INSERT INTO citas (empresa_id, titulo, fecha, hora, asistentes, creado_por) VALUES (${cliente}, 'Revisión', '2027-01-11', '10:00', ${[ana]}, ${beto})`);
  await sql`INSERT INTO tareas (firma_id, titulo, desde, hasta, periodo, responsable_id, tipo, creado_por)
    VALUES (${firma}, 'Llamar al banco', '2027-01-11', '2027-01-11', '2027-01-11', ${ana}, 'asignada', ${ana})`;
  const antes = new Date("2027-01-11T12:00:00Z"), cerca = new Date("2027-01-11T13:45:00Z"); // 8:00 y 9:45 en Santo Domingo
  await avisos.anotarRecordatorios(firma, antes);
  let suyos = await de(ana);
  assert.ok(suyos.includes("Te agendaron una cita") && suyos.includes("Pendientes para hoy"));
  assert.ok(!suyos.includes("Tienes una cita en menos de 30 minutos"));
  await avisos.anotarRecordatorios(firma, cerca);
  await avisos.anotarRecordatorios(firma, cerca);
  suyos = await de(ana);
  assert.equal(suyos.filter((t) => t === "Tienes una cita en menos de 30 minutos").length, 1);
  assert.equal(suyos.filter((t) => t === "Pendientes para hoy").length, 1);
});

test("deshacer un envío conserva su comprobante", conBase, async () => {
  const [{ id }] = await leer(ana, (tx) => tx`
    INSERT INTO mensajes_enviados (empresa_id, clave, nombre, texto, destino, telefono, enviado_por)
    VALUES (${cliente}, 'constancia', 'Constancia', 'Hola', 'contacto', '18095550000', ${ana}) RETURNING id`);
  await leer(ana, (tx) => tx`DELETE FROM mensajes_enviados WHERE id = ${id}`);
  const lista = await leer(ana, (tx) => bandeja.enviadosDe(tx, cliente, { desde: null, hasta: null, medio: "" }));
  assert.equal(lista.length, 1);
  assert.match(lista[0].deshecho, /^Ana, /);
  await assert.rejects(leer(ana, (tx) => tx`DELETE FROM envios_deshechos WHERE id = ${id}`), /permission denied|permiso denegado/);
});
