// Reconstrucción 6c: empresa nueva dentro del trámite «Creación de empresa»: nombre provisional que se cambia, nombre aprobado con su
// certificado, documentos de cada paso en «Documentos del cliente» y cierre como cliente por trabajo. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { claseDePaso } from "../lib/empresa-nueva.ts";
import { leerPasos } from "../lib/tramites-pasos.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, nueva, otra, tramites, nueva_, legales, exp;
const HOY = "2026-12-09";
const leer = (empresa, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
let n = 0;
const pdf = (nombre) => ({ nombre: `${nombre}.pdf`, bytes: new Uint8Array(Buffer.from(`%PDF-1.4 ${nombre} ${++n}`)) });
const subir = async (empresa, nombre, entidad, entidadId) => {
  const a = pdf(nombre);
  const [{ id }] = await leer(empresa, (tx) => tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por)
    VALUES (${empresa}, ${entidad}, ${entidadId}, ${a.nombre}, 'application/pdf', ${a.bytes.length}, ${createHash("sha256").update(a.bytes).digest("hex")}, ${Buffer.from(a.bytes)}, ${ana}) RETURNING id`);
  return id;
};
const crear = (empresa, extra = {}) => leer(empresa, (tx) => tramites.crearTramiteNuevo(tx, {
  empresaId: empresa, usuarioId: ana, nombre: "Creación de empresa", institucion: "otra", fecha: "2026-12-01", dias: 20, etapa: "en_proceso", esperaMotivo: null,
  esperaDias: null, responsable: ana, plantillaId: null, feriados: new Set(), sinDefinitivo: true, creaEmpresa: true,
  pasos: leerPasos("Nombre comercial en ONAPI (certificado)\nEstatutos (por Formalízate)\nOficina Virtual de la DGII (sin documento)"), ...extra,
}));
const empresa = (id) => leer(id, (tx) => nueva_.nombreDeEmpresa(tx, id));
const detalle = (empresaId, id) => leer(empresaId, (tx) => tramites.detalleTramite(tx, id));
const etapa = (empresaId, id, nuevaEtapa) => leer(empresaId, (tx) => tramites.cambiarEtapa(tx, { id, etapa: nuevaEtapa, esperaMotivo: null, esperaDias: null, usuarioId: ana, hoy: HOY, feriados: new Set(), respuesta: null }));
const marcar = (empresaId, tramiteId, pendienteId, extra = {}) => leer(empresaId, (tx) => tramites.cambiarPendiente(tx, { tramiteId, pendienteId, estado: "hecho", usuarioId: ana, hoy: HOY, feriados: new Set(), ...extra }));

before(async () => {
  if (!sql) return;
  [tramites, nueva_, legales, exp] = await Promise.all(["tramites", "empresa-nueva", "legales", "expediente"].map((m) => import(`../lib/${m}.ts`)));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-empnueva-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma empresa nueva ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true)`;
  [{ id: nueva }] = await sql`INSERT INTO empresas (nombre, firma_id, nombre_provisional, en_constitucion) VALUES ('Panadería Aurora SRL', ${firma}, true, true) RETURNING id`;
  [{ id: otra }] = await sql`INSERT INTO empresas (nombre, firma_id, nombre_provisional, en_constitucion) VALUES ('Otra Provisional SRL', ${firma}, true, true) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  const { db } = await import("../lib/db.ts");
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("cada paso de la creación sabe qué documento legal es", () => {
  assert.equal(claseDePaso("Nombre comercial en ONAPI (certificado)"), "onapi");
  assert.equal(claseDePaso("Estatutos (por Formalízate o con el formato del sistema)"), "estatutos");
  assert.equal(claseDePaso("Acta de asamblea constitutiva y nómina de socios"), "acta");
  assert.equal(claseDePaso("Registro mercantil"), "registro");
  assert.equal(claseDePaso("RNC"), "rnc");
  for (const t of ["Oficina Virtual de la DGII", "Solicitud de comprobantes (NCF o e-CF)", "Registro en TSS y Ministerio de Trabajo (si tendrá empleados)", "Cuenta bancaria", "Pagar la tasa"]) {
    assert.equal(claseDePaso(t), null, t);
  }
});

test("el nombre provisional se cambia con su historia y al cargar el aprobado pasa a ser el formal", conBase, async () => {
  const t = await crear(nueva);
  assert.equal((await detalle(nueva, t)).crea_empresa, true);
  const cambiar = (nombre) => leer(nueva, (tx) => nueva_.cambiarNombreProvisional(tx, { empresaId: nueva, tramiteId: t, usuarioId: ana, hoy: HOY, nombre }));
  await assert.rejects(cambiar("Panadería Aurora SRL"), /ya es el nombre propuesto/);
  await assert.rejects(cambiar("A"), /Escribe el nombre propuesto/);
  await cambiar("  Panadería   Aurora   del Norte SRL ");
  let e = await empresa(nueva);
  assert.equal(e.nombre, "Panadería Aurora del Norte SRL");
  assert.equal(e.provisional, true);
  assert.deepEqual(e.historia.map((h) => [h.nombre, h.aprobado]), [["Panadería Aurora SRL", false], ["Panadería Aurora del Norte SRL", false]]);

  // Sin certificado no se aprueba.
  const aprobar = (nombre, certificado) => leer(nueva, (tx) => nueva_.aprobarNombre(tx, { empresaId: nueva, tramiteId: t, usuarioId: ana, hoy: HOY, nombre, certificado }));
  await assert.rejects(aprobar("Panadería Aurora del Norte SRL", undefined), /Carga el certificado de ONAPI/);
  const { pasoId } = await aprobar("Panadería Aurora del Norte SRL", pdf("certificado-onapi"));
  e = await empresa(nueva);
  assert.equal(e.provisional, false);
  assert.equal(e.nombre, "Panadería Aurora del Norte SRL");
  assert.deepEqual(e.historia.map((h) => h.aprobado), [false, false, true]);
  assert.ok(e.historia[2].documento_id, "el certificado queda con el nombre aprobado");
  // El certificado queda como documento legal de ONAPI y en el paso del nombre comercial.
  const legal = await leer(nueva, (tx) => legales.documentosLegales(tx, nueva));
  assert.deepEqual(legal.map((d) => [d.id, d.clase_legal, d.tramite, d.definitivo]), [[e.historia[2].documento_id, "onapi", "Creación de empresa", false]]);
  const d = await detalle(nueva, t);
  assert.equal(d.pendientes.find((p) => p.id === pasoId).documento_id, e.historia[2].documento_id);
  // Aprobado, ya no se cambia ni se vuelve a aprobar.
  await assert.rejects(cambiar("Otro nombre SRL"), /ya está aprobado/);
  await assert.rejects(aprobar("Otro nombre SRL", pdf("otro")), /ya está aprobado/);
  // La historia no se reescribe.
  await assert.rejects(leer(nueva, (tx) => tx`UPDATE empresa_nombres SET nombre = 'x' WHERE empresa_id = ${nueva}`), /permission denied/);
  await assert.rejects(leer(nueva, (tx) => tx`DELETE FROM empresa_nombres WHERE empresa_id = ${nueva}`), /permission denied/);
  // Ni siquiera quien es dueño de la base la reescribe.
  await assert.rejects(sql`UPDATE empresa_nombres SET nombre = 'x' WHERE empresa_id = ${nueva}`, /no se cambia/);
  await assert.rejects(sql`DELETE FROM empresa_nombres WHERE empresa_id = ${nueva}`, /no se cambia/);
});

test("un trámite que no crea una empresa no toca el nombre", conBase, async () => {
  const t = await crear(otra, { creaEmpresa: false, nombre: "Estatutos" });
  await assert.rejects(leer(otra, (tx) => nueva_.cambiarNombreProvisional(tx, { empresaId: otra, tramiteId: t, usuarioId: ana, hoy: HOY, nombre: "Nuevo nombre SRL" })), /no crea una empresa nueva/);
  assert.equal((await empresa(otra)).nombre, "Otra Provisional SRL");
});

test("el documento de cada paso sale en Documentos del cliente con su clase; los que no son legales se quedan en el trámite", conBase, async () => {
  const [{ id: t }] = await leer(nueva, (tx) => tx`SELECT id FROM tramites WHERE crea_empresa AND empresa_id = ${nueva}`);
  const d = await detalle(nueva, t);
  const [onapi, estatutos, oficina] = d.pendientes;
  // El del nombre comercial ya tiene el certificado del nombre aprobado; se cierra en su orden.
  await marcar(nueva, t, onapi.id);
  await assert.rejects(marcar(nueva, t, oficina.id), /primero termina/);
  const docEstatutos = await subir(nueva, "estatutos-firmados", "tramite", t);
  await marcar(nueva, t, estatutos.id, { documentoId: docEstatutos });
  const oficinaDoc = await subir(nueva, "constancia-oficina", "tramite", t);
  await marcar(nueva, t, oficina.id, { documentoId: oficinaDoc });
  const legal = await leer(nueva, (tx) => legales.documentosLegales(tx, nueva));
  assert.deepEqual(legal.map((x) => x.clase_legal).sort(), ["estatutos", "onapi"]);
  assert.ok(!legal.some((x) => x.id === oficinaDoc), "lo de la Oficina Virtual no es un documento legal");
  // Y también en el expediente, carpeta 01.
  const elementos = await leer(nueva, (tx) => exp.listarExpediente(tx, nueva));
  assert.ok(elementos.some((x) => x.carpeta === "01" && x.documentoId === docEstatutos));
  assert.ok(!elementos.some((x) => x.documentoId === oficinaDoc && x.carpeta === "01"));
  // Una clase que ya tenía no se pisa.
  const [{ clase_legal }] = await leer(nueva, (tx) => tx`SELECT clase_legal FROM documentos WHERE id = ${docEstatutos}`);
  assert.equal(clase_legal, "estatutos");
});

test("completar el trámite exige el nombre aprobado y deja la empresa como cliente por trabajo; reabrirlo la devuelve a constitución", conBase, async () => {
  // Con el nombre todavía provisional no se completa, aunque no queden pasos.
  const sinNombre = await crear(otra, { pasos: [] });
  await assert.rejects(etapa(otra, sinNombre, "completado"), /falta cargar el nombre aprobado/);
  await assert.rejects(crear(otra, { pasos: [], etapa: "completado" }), /no se registra ya completado/);

  const [{ id: t }] = await leer(nueva, (tx) => tx`SELECT id FROM tramites WHERE crea_empresa AND empresa_id = ${nueva}`);
  assert.equal((await empresa(nueva)).en_constitucion, true);
  await etapa(nueva, t, "completado");
  let e = await empresa(nueva);
  assert.equal(e.en_constitucion, false);
  assert.equal(e.tipo_cliente, "por_trabajo");
  const notas = (await detalle(nueva, t)).notas.map((x) => x.texto);
  assert.ok(notas.some((x) => /cliente por trabajo realizado/.test(x)));
  assert.ok(notas.some((x) => /Nombre aprobado por ONAPI/.test(x)));
  await etapa(nueva, t, "en_proceso");
  e = await empresa(nueva);
  assert.equal(e.en_constitucion, true);
  assert.equal(e.tipo_cliente, "por_trabajo");

  // Un cliente que ya era fijo se respeta.
  await sql`UPDATE empresas SET tipo_cliente = 'iguala' WHERE id = ${nueva}`;
  await etapa(nueva, t, "completado");
  assert.equal((await empresa(nueva)).tipo_cliente, "iguala");
});

test("el tipo «Creación de empresa» crea una empresa y no entrega un definitivo único", conBase, async () => {
  await sql`SELECT crear_tipos_tramite(${firma})`;
  const [tipo] = await sql`SELECT crea_empresa, entrega_documento, jsonb_array_length(pasos) AS pasos FROM plantillas_tramite WHERE firma_id = ${firma} AND nombre = 'Creación de empresa'`;
  assert.deepEqual({ ...tipo }, { crea_empresa: true, entrega_documento: false, pasos: 9 });
});
