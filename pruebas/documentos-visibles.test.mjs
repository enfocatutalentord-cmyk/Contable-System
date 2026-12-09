// Reconstrucción · Entrega 8c: lo que el cliente ve del expediente. Lo subido nace interno; lo marca visible una administradora de la firma o quien
// lo subió; el cliente solo ve y baja lo visible. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { db } from "../lib/db.ts";
import { cambiarVisibilidad, documentosParaElCliente, guardarArchivos, listarExpediente, retirarDelExpediente } from "../lib/expediente.ts";
import { documentosLegales, subirLegales } from "../lib/legales.ts";

const pdf = (n) => new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, n]);
const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, beto, firma, empresa;

const como = (usuario, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${usuario}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const subir = (nombre, n, extra = {}) => como(ana, (tx) => guardarArchivos(tx, { empresaId: empresa, usuarioId: ana, archivos: [{ nombre, bytes: pdf(n) }], carpeta: "02", anio: 2026, descripcion: nombre, ...extra }));

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-vis-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: beto }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`beto-vis-${marca}@x.do`}, 'Beto', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma visibles ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Visible SRL', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${ana}, ${beto})`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("lo que se sube nace interno y el cliente no ve nada", conBase, async () => {
  const [id] = await subir("Hoja de acuerdo", 1);
  const [e] = (await como(ana, (tx) => listarExpediente(tx, empresa))).filter((x) => x.id === id);
  assert.equal(e.visible, false);
  assert.equal(e.subidoPor, ana);
  assert.equal((await como(ana, (tx) => documentosParaElCliente(tx, empresa))).length, 0);
});

test("quien lo subió o una administradora lo marca visible; otra persona del equipo no", conBase, async () => {
  const [id] = await subir("Carta de ajuste", 2);
  await assert.rejects(como(beto, (tx) => cambiarVisibilidad(tx, { empresaId: empresa, documentoId: id, visible: true, usuarioId: beto, administradora: false })), /Solo quien subió/);
  assert.equal((await como(ana, (tx) => documentosParaElCliente(tx, empresa))).length, 0, "no cambió");
  await como(ana, (tx) => cambiarVisibilidad(tx, { empresaId: empresa, documentoId: id, visible: true, usuarioId: ana, administradora: false }));
  const vistos = await como(ana, (tx) => documentosParaElCliente(tx, empresa));
  assert.deepEqual(vistos.map((d) => d.descripcion), ["Carta de ajuste"]);
  const [fila] = await sql`SELECT visible_por, visible_en FROM documentos WHERE id = ${id}`;
  assert.equal(fila.visible_por, ana);
  assert.ok(fila.visible_en);
  // Una administradora puede con lo de otra persona y también dejarlo interno otra vez.
  await como(beto, (tx) => cambiarVisibilidad(tx, { empresaId: empresa, documentoId: id, visible: false, usuarioId: beto, administradora: true }));
  assert.equal((await como(ana, (tx) => documentosParaElCliente(tx, empresa))).length, 0);
  const [vuelto] = await sql`SELECT visible_por, visible_en FROM documentos WHERE id = ${id}`;
  assert.deepEqual([vuelto.visible_por, vuelto.visible_en], [null, null]);
});

test("se puede subir ya visible, y un documento retirado deja de verse", conBase, async () => {
  const [id] = await subir("Entregable listo", 3, { visible: true });
  assert.deepEqual((await como(ana, (tx) => documentosParaElCliente(tx, empresa))).map((d) => d.descripcion), ["Entregable listo"]);
  await como(ana, (tx) => retirarDelExpediente(tx, id, ana, false));
  assert.equal((await como(ana, (tx) => documentosParaElCliente(tx, empresa))).length, 0);
  await assert.rejects(como(ana, (tx) => cambiarVisibilidad(tx, { empresaId: empresa, documentoId: id, visible: true, usuarioId: ana, administradora: true })), /ya no está/);
});

test("lo legal también nace interno y se puede subir visible; las otras entidades nunca pueden ser visibles", conBase, async () => {
  await como(ana, (tx) => subirLegales(tx, { empresaId: empresa, usuarioId: ana, archivos: [{ nombre: "estatutos.pdf", bytes: pdf(4) }], clase: "estatutos", nombre: "Estatutos" }));
  await como(ana, (tx) => subirLegales(tx, { empresaId: empresa, usuarioId: ana, archivos: [{ nombre: "rnc.pdf", bytes: pdf(5) }], clase: "rnc", nombre: "Constancia de RNC", visible: true }));
  const legales = await como(ana, (tx) => documentosLegales(tx, empresa));
  assert.deepEqual(legales.map((d) => [d.descripcion, d.visible, d.del_expediente]).sort(), [["Constancia de RNC", true, true], ["Estatutos", false, true]]);
  // La base no deja marcar como visible algo que no es del expediente.
  const [soporte] = await como(ana, (tx) => guardarArchivos(tx, { empresaId: empresa, usuarioId: ana, archivos: [{ nombre: "x.pdf", bytes: pdf(6) }], entidad: "auditoria", entidadId: empresa, carpeta: null, anio: null, descripcion: null, visible: true }));
  const [f] = await sql`SELECT visible_cliente FROM documentos WHERE id = ${soporte}`;
  assert.equal(f.visible_cliente, false, "una evidencia de auditoría nunca nace visible");
  await assert.rejects(sql`UPDATE documentos SET visible_cliente = true WHERE id = ${soporte}`, /documentos_visible_solo_expediente/);
});

test("el cambio de visibilidad queda en el historial", conBase, async () => {
  const [id] = await subir("Con historial", 7);
  await como(ana, (tx) => cambiarVisibilidad(tx, { empresaId: empresa, documentoId: id, visible: true, usuarioId: ana, administradora: false }));
  const h = await sql`SELECT 1 FROM auditoria WHERE tabla = 'documentos' AND registro_id = ${id} AND accion = 'update' AND despues->>'visible_cliente' = 'true'`;
  assert.ok(h.length >= 1);
});
