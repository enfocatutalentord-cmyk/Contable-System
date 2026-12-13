// Reconstrucción 5b: tipos de solicitud. A quién le toca, qué se le pide y con qué mensaje; la solicitud no se completa sin su documento y,
// completada, se envía con un clic. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { leerRequisitos, leerTipo, requisitosEnTexto } from "../lib/tipos-solicitud.ts";

test("un requisito por línea, con las viñetas fuera y «(opcional)» al final", () => {
  const r = leerRequisitos("- Cédula del solicitante\n\n2) Estados de cuenta\n• Logo de la empresa (Opcional)\n   ");
  assert.deepEqual(r, [
    { texto: "Cédula del solicitante", obligatorio: true }, { texto: "Estados de cuenta", obligatorio: true }, { texto: "Logo de la empresa", obligatorio: false },
  ]);
  assert.equal(requisitosEnTexto(r), "Cédula del solicitante\nEstados de cuenta\nLogo de la empresa (opcional)");
  assert.equal(leerRequisitos("2026 en adelante")[0].texto, "2026 en adelante", "un año no es una viñeta");
  assert.throws(() => leerRequisitos("x\n".repeat(31)), /Hasta 30/);
});

test("el tipo pide nombre; lo que no es un identificador queda vacío", () => {
  const fd = new FormData();
  fd.set("nombre", "  Carta   laboral ");
  fd.set("responsable", "quien sea");
  assert.deepEqual(leerTipo(fd), { nombre: "Carta laboral", responsableId: null, servicioId: null, plantillaId: null, requisitos: [], mensaje: null });
  fd.set("nombre", "a");
  assert.throws(() => leerTipo(fd), /nombre del tipo/);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, otraFirma, cliente, otro, tipos, md, tareas, alertas, formularios;
const HOY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date());
const comoFirma = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.usuario_id', ${ana}, true)`; return fn(tx); });
const leer = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const datos = (extra = {}) => ({ nombre: "Estado financiero", responsableId: ana, servicioId: null, plantillaId: null, requisitos: leerRequisitos("Balanza\nNota (opcional)"), mensaje: "Hola. Para su [servicio] falta:\n[requisitos]", ...extra });
const subir = async (empresa, nombre) => {
  const pdf = Buffer.from(`%PDF-1.4 ${nombre}`);
  const [{ id }] = await leer(empresa, (tx) => tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por, carpeta)
    VALUES (${empresa}, 'expediente', ${empresa}, ${`${nombre}.pdf`}, 'application/pdf', ${pdf.length}, ${createHash("sha256").update(pdf).digest("hex")}, ${pdf}, ${ana}, '06') RETURNING id`);
  return id;
};
const nuevaSolicitud = async (tipo, empresa = cliente) => leer(empresa, async (tx) => {
  const [{ id }] = await tx`
    INSERT INTO solicitudes (empresa_id, origen, tipo, servicio, descripcion, creado_por, responsable_id, tipo_solicitud_id)
    VALUES (${empresa}, 'whatsapp', 'requerimiento', ${tipo.nombre}, ${tipo.nombre}, ${ana}, ${ana}, ${tipo.id}) RETURNING id`;
  await tipos.copiarRequisitos(tx, empresa, id, tipo.requisitos);
  return id;
});
const estadoDe = async (id) => (await sql`SELECT estado, completada_en IS NOT NULL AS completada, entregada_en IS NOT NULL AS entregada FROM solicitudes WHERE id = ${id}`)[0];
const tareasDe = async (id) => (await sql`SELECT tipo, estado, responsable_id FROM tareas WHERE solicitud_id = ${id} ORDER BY tipo`).map((t) => [t.tipo, t.estado, t.responsable_id]);

before(async () => {
  if (!sql) return;
  [tipos, md, tareas, alertas, formularios] = await Promise.all(["tipos-solicitud", "mensajes-db", "tareas", "alertas", "formularios"].map((m) => import(`../lib/${m}.ts`)));
  const usuario = async (n) => (await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`${n.toLowerCase()}-tipos-${marca}@x.do`}, ${n}, 'x') RETURNING id`)[0].id;
  [ana, beto] = await Promise.all(["Ana", "Beto"].map(usuario));
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma tipos ${marca}`}) RETURNING id`;
  [{ id: otraFirma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Otra firma tipos ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true), (${firma}, ${beto}, false)`;
  await sql`UPDATE firmas SET responsable_entregas_id = ${beto} WHERE id = ${firma}`;
  await sql`SELECT crear_plantillas_mensaje_extra(${firma})`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Tipos SRL', ${firma}) RETURNING id`;
  [{ id: otro }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Otro de Tipos SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM chat_mensajes WHERE firma_id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM plantillas_mensaje WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id IN (${firma}, ${otraFirma})`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("los tipos son de la firma: nombre sin repetir, responsable del equipo, y se pueden quitar y devolver", conBase, async () => {
  await tipos.guardarTipo(firma, ana, null, datos());
  await assert.rejects(tipos.guardarTipo(firma, ana, null, datos({ nombre: "estado FINANCIERO" })), /Ya hay un tipo/);
  await assert.rejects(tipos.guardarTipo(otraFirma, ana, null, datos()), /alguien del equipo/);
  const [t] = await tipos.tiposDe(firma);
  assert.deepEqual([t.nombre, t.responsable, t.requisitos.length], ["Estado financiero", "Ana", 2]);
  await tipos.guardarTipo(firma, ana, t.id, datos({ responsableId: beto }));
  assert.equal((await tipos.tipoDe(firma, t.id)).responsable, "Beto");
  await assert.rejects(tipos.guardarTipo(otraFirma, ana, t.id, datos({ responsableId: null })), /ya no está/);
  await tipos.cambiarActivoTipo(otraFirma, t.id, false);
  assert.equal((await tipos.tiposDe(firma)).length, 1, "otra firma no lo toca");
  await tipos.cambiarActivoTipo(firma, t.id, false);
  assert.equal((await tipos.tiposDe(firma)).length, 0);
  await tipos.cambiarActivoTipo(firma, t.id, true);
});

test("no se completa sin documento ni con un requisito pendiente; completada queda por enviar", conBase, async () => {
  const [tipo] = await tipos.tiposDe(firma);
  const id = await nuevaSolicitud(tipo);
  await tipos.encargarSolicitud({ firmaId: firma, empresaId: cliente, solicitudId: id, titulo: tipo.nombre, responsableId: ana, usuarioId: ana, hoy: HOY });
  assert.deepEqual(await tareasDe(id), [["asignada", "pendiente", ana]]);

  await assert.rejects(leer(cliente, (tx) => formularios.cambiarSolicitud(tx, id, "completada")), /falta 1 requisito obligatorio|falta cargar el documento/);
  await assert.rejects(leer(cliente, (tx) => formularios.cambiarSolicitud(tx, id, "entregada")), /falta 1 requisito obligatorio|falta cargar el documento/);
  const doc = await subir(cliente, "estado");
  assert.deepEqual(await leer(cliente, (tx) => tipos.ponerDocumento(tx, id, doc)), { completada: false, faltan: 1 });
  assert.equal((await estadoDe(id)).estado, "recibida");
  await leer(cliente, (tx) => tx`UPDATE requisitos_solicitud SET estado = 'recibido' WHERE solicitud_id = ${id} AND obligatorio`);
  assert.deepEqual(await leer(cliente, (tx) => tipos.completarSolicitud(tx, id)), { completada: true, faltan: 0 });
  assert.deepEqual({ ...(await estadoDe(id)) }, { estado: "completada", completada: true, entregada: false });
  assert.deepEqual(await tareasDe(id), [["asignada", "hecha", ana]], "trabajarla se cierra sola");

  const aviso = { firmaId: firma, empresaId: cliente, solicitudId: id, titulo: tipo.nombre, cliente: "Cliente Tipos SRL", usuarioId: ana, hoy: HOY };
  await tipos.avisarSolicitudLista(aviso);
  await tipos.avisarSolicitudLista(aviso); // no se repite
  assert.deepEqual(await tareasDe(id), [["asignada", "hecha", ana], ["entrega", "pendiente", beto]]);
  const chat = await sql`SELECT texto, enlace FROM chat_mensajes WHERE firma_id = ${firma}`;
  assert.equal(chat.length, 1);
  assert.match(chat[0].texto, /Listo para enviar: «Estado financiero» de Cliente Tipos SRL/);
  assert.equal(chat[0].enlace, `/e/${cliente}/solicitudes/${id}`);
  const avisos = (await leer(cliente, (tx) => alertas.alertasDeEmpresa(tx, { empresaId: cliente, hoy: HOY, propia: false }))).map((a) => a.texto);
  assert.ok(avisos.includes("«Estado financiero» está lista: falta enviársela al cliente"));

  // El envío lleva el enlace al documento; al registrarlo queda entregada, y deshacerlo la devuelve.
  const ref = { tipo: "entrega_solicitud", id };
  const p = await leer(cliente, (tx) => md.datosDe(tx, cliente, ref));
  assert.deepEqual(p.enlace, { tipo: "documento", refId: doc, titulo: "Estado financiero: estado.pdf" });
  const token = md.nuevoToken();
  const enviar = (texto) => leer(cliente, (tx) => md.registrarEnvio(tx, {
    empresaId: cliente, usuarioId: ana, clave: "entrega_solicitud", nombre: "Entrega de solicitud", texto, destino: "elegir", telefono: null, ref, enlace: p.enlace, token,
  }));
  await assert.rejects(enviar("Sin el enlace"), /tiene que llevar el documento/);
  const mensaje = await enviar(`Aquí está: https://x.do/d/${token}`);
  assert.deepEqual({ ...(await estadoDe(id)) }, { estado: "entregada", completada: true, entregada: true });
  assert.deepEqual(await tareasDe(id), [["asignada", "hecha", ana], ["entrega", "hecha", beto]]);
  assert.ok((await sql`SELECT 1 FROM gestiones WHERE empresa_id = ${cliente} AND origen = 'solicitud_entrega'`).length);
  await assert.rejects(leer(cliente, (tx) => tipos.ponerDocumento(tx, id, doc)), /Ya se le envió/);
  await leer(cliente, (tx) => md.deshacerEnvio(tx, { mensajeId: mensaje, usuarioId: ana, administrador: true }));
  assert.deepEqual({ ...(await estadoDe(id)) }, { estado: "completada", completada: true, entregada: false });
  assert.deepEqual(await tareasDe(id), [["asignada", "hecha", ana], ["entrega", "pendiente", beto]]);

  // Reabrirla devuelve el trabajo a quien lo hace y quita el envío pendiente.
  await leer(cliente, (tx) => formularios.cambiarSolicitud(tx, id, "en_proceso"));
  assert.deepEqual(await tareasDe(id), [["asignada", "pendiente", ana]]);
  assert.equal((await estadoDe(id)).completada, false);

  // Marcar a mano la tarea de una solicitud no la repite en la bitácora.
  const [{ id: tarea }] = await sql`SELECT id FROM tareas WHERE solicitud_id = ${id}`;
  const gestiones = async () => (await sql`SELECT count(*)::int AS n FROM gestiones WHERE empresa_id = ${cliente}`)[0].n;
  const antes = await gestiones();
  await comoFirma((tx) => tareas.marcarTarea(tx, { firmaId: firma, tareaId: tarea, hecha: true, usuarioId: ana }));
  assert.equal(await gestiones(), antes);
});

test("el mensaje de los requisitos es el del tipo, con lo que todavía falta", conBase, async () => {
  const [tipo] = await tipos.tiposDe(firma);
  const id = await nuevaSolicitud(tipo, otro);
  const p = await leer(otro, (tx) => md.datosDe(tx, otro, { tipo: "pedido", id }));
  assert.equal(md.armarTexto("el predeterminado", p, null), "Hola. Para su Estado financiero falta:\n• Balanza\n• Nota (opcional)");
  assert.equal(p.enlace, null);
  await tipos.guardarTipo(firma, ana, tipo.id, datos({ mensaje: null }));
  const q = await leer(otro, (tx) => md.datosDe(tx, otro, { tipo: "pedido", id }));
  assert.match(md.armarTexto("Para [servicio]:\n[requisitos]", q, null), /^Para Estado financiero:\n• Balanza/);
  await leer(otro, (tx) => tx`UPDATE requisitos_solicitud SET estado = 'recibido' WHERE solicitud_id = ${id}`);
  await assert.rejects(leer(otro, (tx) => md.datosDe(tx, otro, { tipo: "pedido", id })), /No falta ningún requisito/);
});

test("ni el documento de otro cliente ni el tipo de otra firma; sin tipo todo sigue como antes", conBase, async () => {
  const [tipo] = await tipos.tiposDe(firma);
  const id = await nuevaSolicitud(tipo);
  const ajeno = await subir(otro, "ajeno");
  await assert.rejects(leer(cliente, (tx) => tipos.ponerDocumento(tx, id, ajeno)), /no es de este cliente/);
  const [{ id: tipoAjeno }] = await sql`INSERT INTO tipos_solicitud (firma_id, nombre) VALUES (${otraFirma}, 'De otra firma') RETURNING id`;
  await assert.rejects(nuevaSolicitud({ id: tipoAjeno, nombre: "De otra firma", requisitos: [] }), /no es de esta firma/);
  const sin = await leer(cliente, async (tx) => (await tx`INSERT INTO solicitudes (empresa_id, origen, descripcion, creado_por) VALUES (${cliente}, 'llamada', 'Sin tipo', ${ana}) RETURNING id`)[0].id);
  await leer(cliente, (tx) => formularios.cambiarSolicitud(tx, sin, "entregada"));
  assert.equal((await estadoDe(sin)).estado, "entregada");
});

test("las entregadas salen por el día en que se entregaron, y ese día se puede corregir", conBase, async () => {
  const [{ id }] = await leer(cliente, (tx) => tx`
    INSERT INTO solicitudes (empresa_id, origen, tipo, descripcion) VALUES (${cliente}, 'whatsapp', 'requerimiento', 'Carta para el banco') RETURNING id`);
  await leer(cliente, (tx) => formularios.cambiarSolicitud(tx, id, "entregada"));
  const ver = async (d, h) => (await leer(cliente, (tx) => formularios.listarRealizadas(tx, d, h))).filter((s) => s.id === id).map((s) => s.entregada);
  assert.deepEqual(await ver(HOY, HOY), [HOY]);
  await assert.rejects(leer(cliente, (tx) => formularios.cambiarEntrega(tx, id, "2999-01-01", HOY)), /después de hoy/);
  assert.equal(await leer(cliente, (tx) => formularios.cambiarEntrega(tx, id, "2026-01-15", HOY)), HOY);
  assert.deepEqual([await ver(HOY, HOY), await ver("2026-01-15", "2026-01-15")], [[], ["2026-01-15"]]);
  await leer(cliente, (tx) => formularios.cambiarSolicitud(tx, id, "en_proceso"));
  assert.deepEqual(await ver("2026-01-01", HOY), []);
  await assert.rejects(leer(cliente, (tx) => formularios.cambiarEntrega(tx, id, "2026-01-15", HOY)), /entregada/);
});
