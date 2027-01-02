// Fase 3, entrega 18a: la página pública de talleres y el espacio del estudiante desde su enlace, sin sesión.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, caja, t, ins, portal, db, taller, edicion, otra, maria, pedro, contactoMaria, contactoPedro, hoy;

const en = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${propia}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const publico = (fn) => portal.enEmpresaPublica(propia, fn);
const fd = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const pdf = () => new File([Buffer.from("%PDF-1.4\nprueba\n%%EOF")], "trabajo.pdf", { type: "application/pdf" });
const pedir = (mas = {}) => fd({ nombre: "Laura Web", telefono: "809-555-7777", acepto: "si", eleccion: `e:${edicion}`, ...mas });

before(async () => {
  if (!sql) return;
  const m = await import("../lib/empresas.ts");
  [t, ins, portal] = await Promise.all(["talleres", "talleres-inscripciones", "talleres-portal"].map((x) => import(`../lib/${x}.ts`)));
  hoy = (await import("../lib/montos.ts")).hoyISO();
  ({ db } = await import("../lib/db.ts"));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`por-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => m.crearFirma(tx, { nombre: `Firma portal ${marca}`, rnc: null, usuarioId: ana }));
  propia = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Empire Portal SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(async (tx) => {
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
    taller = await t.guardarTaller(tx, propia, null, fd({ nombre: "Finanzas", sesiones: "2", cupo: "10", precio_base: "4,000", publicar_web: "si" }));
    otra = await t.guardarTaller(tx, propia, null, fd({ nombre: "Escondido", sesiones: "1", cupo: "10", precio_base: "100" }));
    edicion = await t.crearEdicion(tx, propia, taller, fd({ fecha: ["2099-03-06"], cupo: "2", reserva: "1,000", estado: "abierto" }));
    // Una fecha en curso, con sesión hoy, para la asistencia.
    maria = await ins.registrarInteresado(tx, propia, ana, fd({ nombre: "María", telefono: "8095550101", edicion: await t.crearEdicion(tx, propia, taller, fd({ fecha: [hoy], cupo: "5", reserva: "1,000", estado: "abierto" })) }));
    await ins.cobrarTaller(tx, { empresaId: propia, usuarioId: ana, inscripcionId: maria, edicionId: null, precio: "", monto: "1,000", fecha: hoy, forma: "efectivo", cuentaId: caja, referencia: null, comprobante: "B02", aLaEmpresa: false });
    pedro = await ins.registrarInteresado(tx, propia, ana, fd({ nombre: "Pedro", telefono: "8095550102", edicion }));
    contactoMaria = (await ins.inscripcionesDe(tx, { id: maria }))[0].contacto_id;
    contactoPedro = (await ins.inscripcionesDe(tx, { id: pedro }))[0].contacto_id;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("la web muestra solo lo publicado, y lo que se pide entra como interesado nuevo", conBase, async () => {
  assert.equal((await portal.empresaDeLaWeb(firma)).id, propia);
  const lista = await publico(portal.talleresDeLaWeb);
  assert.deepEqual(lista.map((x) => x.nombre), ["Finanzas"]);
  assert.deepEqual(lista[0].fechas.filter((f) => f.id === edicion).map((f) => f.libres), [2]);
  await assert.rejects(portal.solicitarPorLaWeb(propia, pedir({ acepto: "" }), "1.1.1.1"), /acepta/);
  await assert.rejects(portal.solicitarPorLaWeb(propia, pedir({ telefono: "" }), "1.1.1.1"), /teléfono o su correo/);
  await assert.rejects(portal.solicitarPorLaWeb(propia, pedir({ eleccion: `t:${otra}` }), "1.1.1.1"), /Elija el taller/);
  await portal.solicitarPorLaWeb(propia, pedir(), "2.2.2.2");
  await portal.solicitarPorLaWeb(propia, pedir(), "2.2.2.2"); // repetido: misma respuesta, sin duplicar
  await portal.solicitarPorLaWeb(propia, pedir({ pagina: "robot", nombre: "Robot" }), "2.2.2.2");
  const web = (await en((tx) => ins.inscripcionesDe(tx, { edicionId: edicion }))).filter((i) => i.origen === "web");
  assert.deepEqual(web.map((i) => [i.nombre, i.estado]), [["Laura Web", "nuevo"]]);
  for (let n = 0; n < 3; n++) await portal.solicitarPorLaWeb(propia, pedir(), "2.2.2.2");
  await assert.rejects(portal.solicitarPorLaWeb(propia, pedir(), "2.2.2.2"), /varias solicitudes/);
});

test("el enlace del estudiante sirve solo para él, vence y se puede quitar", conBase, async () => {
  const token = await en((tx) => portal.crearEnlace(tx, propia, contactoMaria));
  assert.deepEqual(await portal.estudianteDelEnlace(token), { empresaId: propia, contactoId: contactoMaria });
  const nuevo = await en((tx) => portal.crearEnlace(tx, propia, contactoMaria));
  assert.equal(await portal.estudianteDelEnlace(token), null);
  const d = await publico((tx) => portal.portalDe(tx, contactoMaria));
  assert.deepEqual([d.nombre, d.talleres.length, d.talleres[0].dentro, d.talleres[0].pagos.length], ["María", 1, true, 1]);
  await en((tx) => portal.quitarEnlace(tx, contactoMaria));
  assert.equal(await portal.estudianteDelEnlace(nuevo), null);
});

test("asistencia con el código de hoy, materiales y entrega de tarea: solo quien reservó", conBase, async () => {
  const [i] = await en((tx) => ins.inscripcionesDe(tx, { id: maria }));
  const codigo = await en((tx) => portal.codigoDeHoy(tx, propia, i.edicion_id));
  assert.match(codigo, /^\d{6}$/);
  await assert.rejects(publico((tx) => portal.marcarMiAsistencia(tx, propia, contactoMaria, maria, "abc")), /no es el de hoy/);
  await publico((tx) => portal.marcarMiAsistencia(tx, propia, contactoMaria, maria, codigo));
  await assert.rejects(publico((tx) => portal.marcarMiAsistencia(tx, propia, contactoPedro, maria, codigo)), /no está en su lista/);
  await assert.rejects(publico((tx) => portal.marcarMiAsistencia(tx, propia, contactoPedro, pedro, codigo)), /confirmada su reserva/);

  await en((tx) => portal.agregarMaterial(tx, propia, i.edicion_id, fd({ titulo: "Presentación", archivo: pdf() })));
  await assert.rejects(en((tx) => portal.agregarMaterial(tx, propia, i.edicion_id, fd({ titulo: "Mal", enlace: "javascript:alert(1)" }))), /https/);
  const [m] = await en((tx) => portal.materialesDe(tx, i.edicion_id));
  assert.ok(await publico((tx) => portal.archivoDelEstudiante(tx, contactoMaria, "material", m.id)));
  assert.equal(await publico((tx) => portal.archivoDelEstudiante(tx, contactoPedro, "material", m.id)), null);

  const tarea = await en(async (tx) => {
    const [f] = await tx`INSERT INTO taller_tarea_formatos (empresa_id, taller_id, nombre) VALUES (${propia}, ${taller}, 'Mi presupuesto') RETURNING id`;
    const [x] = await tx`INSERT INTO edicion_tareas (empresa_id, edicion_id, formato_id, entrega) VALUES (${propia}, ${i.edicion_id}, ${f.id}, ${hoy}) RETURNING id`;
    return x.id;
  });
  await publico((tx) => portal.entregarMiTarea(tx, propia, contactoMaria, maria, tarea, fd({ archivo: pdf() })));
  await publico((tx) => portal.entregarMiTarea(tx, propia, contactoMaria, maria, tarea, fd({ archivo: pdf() })));
  const d = await publico((tx) => portal.portalDe(tx, contactoMaria));
  assert.equal(d.talleres[0].asistio.length, 1);
  assert.ok(d.talleres[0].tareas[0].entrega);
  assert.equal((await en((tx) => tx`SELECT count(*)::int AS n FROM tarea_entregas`))[0].n, 1);
});

test("el aviso de pago no toca la contabilidad hasta confirmarlo, y no pasa de lo que falta", conBase, async () => {
  const avisar = (monto) => publico((tx) => portal.avisarMiPago(tx, propia, contactoMaria, maria, fd({ monto, comprobante: pdf() })));
  await assert.rejects(avisar("5,000"), /pasa de lo que falta/);
  await assert.rejects(publico((tx) => portal.avisarMiPago(tx, propia, contactoMaria, maria, fd({ monto: "100" }))), /comprobante/);
  await avisar("3,000");
  assert.equal((await en((tx) => ins.inscripcionesDe(tx, { id: maria })))[0].pagado, "1000.00");
  const [a] = await en((tx) => portal.avisosPendientes(tx));
  assert.deepEqual([a.participante, a.monto], ["María", "3000.00"]);
  await en(async (tx) => {
    const r = await portal.resolverAviso(tx, a.id, "confirmado");
    await ins.cobrarTaller(tx, { empresaId: propia, usuarioId: ana, inscripcionId: r.inscripcion_id, edicionId: null, precio: "", monto: r.monto, fecha: r.fecha, forma: "transferencia", cuentaId: caja, referencia: null, comprobante: "B02", aLaEmpresa: false });
  });
  assert.equal((await en((tx) => ins.inscripcionesDe(tx, { id: maria })))[0].estado, "inscrito");
  await assert.rejects(en((tx) => portal.resolverAviso(tx, a.id, "rechazado", "doble")), /ya se resolvió/);
});
