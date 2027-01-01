// Fase 2, entrega 13d: tareas de impuestos según la iguala y recordatorios al cliente. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { db } from "../lib/db.ts";
import { generarTareasDeImpuestos, obligacionesDelMes } from "../lib/impuestos-por-iguala.ts";
import { recordatoriosDelDia, tocaRepetir } from "../lib/recordatorios-cliente.ts";

const base = { mes: "2027-01", juridica: true, mesCierre: 12, calendario: [], prorrogas: [], feriados: new Set(["2027-01-01"]) };

test("cada iguala da solo los impuestos que incluye, con su fecha", () => {
  const o = obligacionesDelMes({ ...base, incluidos: ["606_607_608", "it1", "tss", "registro"] });
  assert.deepEqual(o.map((x) => [x.formato, x.periodo, x.vence]), [
    ["606", "2026-12", "2027-01-15"], ["607", "2026-12", "2027-01-15"], ["608", "2026-12", "2027-01-15"], ["IT-1", "2026-12", "2027-01-20"], ["TSS", "2026-12", "2027-01-06"],
  ]);
  assert.deepEqual(obligacionesDelMes({ ...base, incluidos: ["registro", "asesoria"] }), []);
});

test("el IR-2 sale en el mes en que vence y solo para sociedades", () => {
  assert.equal(obligacionesDelMes({ ...base, mes: "2027-04", incluidos: ["anual"] })[0].periodo, "2026-12");
  assert.deepEqual(obligacionesDelMes({ ...base, mes: "2027-03", incluidos: ["anual"] }), []);
  assert.deepEqual(obligacionesDelMes({ ...base, mes: "2027-04", incluidos: ["anual"], juridica: false }), []);
});

test("el recordatorio espera 3 días laborables y se detiene a la tercera vez", () => {
  const d = { ultimo: "2027-01-04", feriados: new Set() };
  assert.equal(tocaRepetir({ ...d, enviados: 1, hoy: "2027-01-06" }), false);
  assert.equal(tocaRepetir({ ...d, enviados: 1, hoy: "2027-01-07" }), true);
  assert.equal(tocaRepetir({ ...d, enviados: 3, hoy: "2027-01-07" }), true);
  assert.equal(tocaRepetir({ ...d, enviados: 4, hoy: "2027-01-07" }), false);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, cliente;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-auto-${marca}@x.do`}, 'Ana Auto', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma auto ${marca}`}) RETURNING id`;
  await sql`SELECT crear_calendario_fiscal(${firma})`;
  await sql`SELECT crear_plantillas_mensaje(${firma})`;
  await sql`SELECT crear_plantillas_mensaje_extra(${firma})`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true)`;
  [{ id: propia }] = await sql`INSERT INTO empresas (nombre, firma_id, contabilidad_propia) VALUES ('Empire Auto SRL', ${firma}, true) RETURNING id`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_cliente, correo) VALUES ('Cliente Fijo SRL', ${firma}, 'iguala', 'cliente@x.do') RETURNING id`;
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${propia}, true), set_config('app.usuario_id', ${ana}, true)`;
    const [c] = await tx`SELECT id FROM clientes WHERE empresa_id = ${propia} AND empresa_vinculada_id = ${cliente}`;
    const [s] = await tx`INSERT INTO servicios (empresa_id, nombre, precio) VALUES (${propia}, 'Iguala', 5000) RETURNING id`;
    await tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion, servicios_incluidos)
             VALUES (${propia}, ${c.id}, 'normal', ${s.id}, 5000, '2026-12-01', 25, ${["606_607_608", "it1"]})`;
  });
});

after(async () => {
  if (!sql) return;
  await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`.catch(() => {});
  await sql`DELETE FROM tareas WHERE firma_id = ${firma}`.catch(() => {});
  await db().end();
  await sql.end();
});

test("apagado no crea ni envía nada", conBase, async () => {
  assert.deepEqual(await generarTareasDeImpuestos(firma, "2027-01-11"), { creadas: 0, cerradas: 0 });
  assert.deepEqual(await recordatoriosDelDia(firma, "2027-01-11", async () => { throw new Error("no debe enviar"); }), { enviados: 0, fallos: 0 });
});

test("encendido crea las tareas una sola vez y marca hecha la presentada", conBase, async () => {
  await sql`UPDATE firmas SET impuestos_por_iguala = true WHERE id = ${firma}`;
  assert.equal((await generarTareasDeImpuestos(firma, "2027-01-11")).creadas, 4);
  assert.equal((await generarTareasDeImpuestos(firma, "2027-01-11")).creadas, 0);
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${cliente}, true), set_config('app.usuario_id', ${ana}, true)`;
    await tx`INSERT INTO envios_dgii (empresa_id, formato, periodo, referencia, huella, registros, en_cero, enviado_por) VALUES (${cliente}, '606', '202612', 'x', 'x', 0, true, ${ana})`;
  });
  assert.equal((await generarTareasDeImpuestos(firma, "2027-01-11")).cerradas, 1);
  const [t] = await sql`SELECT estado FROM tareas WHERE firma_id = ${firma} AND obligacion = '606'`;
  assert.equal(t.estado, "hecha");
});

test("pide las facturas del mes una sola vez, y si el correo falla no queda como enviado", conBase, async () => {
  await sql`UPDATE firmas SET recordar_pendientes = true WHERE id = ${firma}`;
  const enviados = [];
  const bien = async (d) => { enviados.push(d); return { ok: true }; };
  assert.deepEqual(await recordatoriosDelDia(firma, "2027-01-11", async () => ({ ok: false, error: "sin correo" })), { enviados: 0, fallos: 1 });
  assert.deepEqual(await recordatoriosDelDia(firma, "2027-01-11", bien), { enviados: 1, fallos: 0 });
  assert.equal(enviados[0].para, "cliente@x.do");
  assert.match(enviados[0].parrafos.join(" "), /diciembre 2026/);
  assert.deepEqual(await recordatoriosDelDia(firma, "2027-01-11", bien), { enviados: 0, fallos: 0 });
});
