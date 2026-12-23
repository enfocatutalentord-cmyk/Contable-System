import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import postgres from "postgres";
import { cifrasDeFormato, comparar, declaradoDe, ErrorComparar, guardarDeclarado, leerDeclarado, leerTxt, segunSistema } from "../lib/comparar-impuestos.ts";
import { aTxt, COLUMNAS_606, COLUMNAS_607, soloCampos } from "../lib/formatos-dgii.ts";

// Entrega 15: lo calculado contra lo presentado.
const fd = (campos) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(campos)) f.set(k, v);
  return f;
};
const fila = (columnas, montos) => Object.fromEntries(columnas.map(([k, , tipo]) => [k, montos[k] ?? (tipo === "monto" ? 0n : "01")]));
const armado = (formato, columnas, filas) => ({ formato, columnas, filas: soloCampos(filas.map((m) => fila(columnas, m)), columnas), avisos: [], huella: "", detalle: [] });

test("el TXT que genera el sistema, leído de vuelta, da las mismas cifras", () => {
  for (const [formato, columnas, filas] of [
    ["606", COLUMNAS_606, [{ totalFacturado: 100050n, itbisFacturado: 18009n, itbisRetenido: 5400n, itbisAdelantar: 18009n }, { totalFacturado: 5000n }]],
    ["607", COLUMNAS_607, [{ montoFacturado: 250000n, itbisFacturado: 45000n }, { montoFacturado: 1n }]],
  ]) {
    const a = armado(formato, columnas, filas);
    const leido = leerTxt(aTxt(a, "131000001", "202611"), formato, "1-31-00000-1", "202611");
    const sistema = cifrasDeFormato(a);
    const c = comparar(formato, sistema, { valores: leido, motivos: {} });
    assert.deepEqual(c.lineas.filter((l) => l.presentado !== null).map((l) => l.diferencia), Object.keys(leido).map(() => 0n));
    assert.equal(c.estado, "coincide");
  }
});

test("un archivo de otro formato, otro cliente, otro mes o incompleto se rechaza", () => {
  const txt = "608|131000001|202611|1\r\nB0100000001|20261101|05";
  assert.deepEqual(leerTxt(txt, "608", "131000001", "202611"), { registros: "1" });
  assert.throws(() => leerTxt(txt, "606", "131000001", "202611"), ErrorComparar);
  assert.throws(() => leerTxt(txt, "608", "131000002", "202611"), /RNC/);
  assert.throws(() => leerTxt(txt, "608", "131000001", "202612"), /período/);
  assert.throws(() => leerTxt("608|131000001|202611|3\r\nB0100000001|20261101|05", "608", "131000001", "202611"), /3 registros/);
});

test("coincide, con diferencia, incompleto y sin cargar", () => {
  const s = { I1: 100000n, I21: 18000n, I25: 5000n, I34: 0n, I68: 13000n };
  const d = (valores, motivos = {}) => comparar("IT-1", s, { valores, motivos });
  assert.equal(comparar("IT-1", s, null).estado, "sin_cargar");
  assert.equal(d({ I1: "1000.00", I21: "180.00", I25: "50.00", I68: "130.00" }).estado, "coincide"); // la 34 en cero no hace falta
  assert.equal(d({ I68: "130.00" }).estado, "incompleto");
  const x = d({ I68: "150.00" }, { I68: "Se presentó con una factura de más" });
  assert.equal(x.estado, "diferencia");
  assert.equal(x.lineas.at(-1).diferencia, 2000n);
  assert.equal(x.lineas.at(-1).motivo, "Se presentó con una factura de más");
  assert.throws(() => leerDeclarado(fd({ v_I68: "mucho" }), "IT-1"), ErrorComparar);
  assert.throws(() => leerDeclarado(fd({ v_registros: "1.5" }), "608"), ErrorComparar);
  assert.deepEqual(leerDeclarado(fd({ v_I68: "1,500", m_I68: " a  mano " }), "IT-1"), { valores: { I68: "1500.00" }, motivos: { I68: "a mano" } });
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, empresa, otra;
const leer = (eid, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${eid}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-comp-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  const [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma comp ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Compara SRL', '130000031', ${firma}) RETURNING id`;
  [{ id: otra }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Otra SRL', '130000032', ${firma}) RETURNING id`;
});
after(async () => {
  if (!sql) return;
  await sql`DELETE FROM empresas WHERE id IN (${empresa}, ${otra})`;
  await sql`DELETE FROM firmas WHERE nombre = ${`Firma comp ${marca}`}`;
  await sql.end();
});

test("se calcula cada formato, se guarda lo presentado y otra empresa no lo ve", conBase, async () => {
  for (const f of ["606", "607", "608", "IT-1", "IR-17"]) {
    const s = await leer(empresa, (tx) => segunSistema(tx, f, "202611"));
    assert.ok(Object.values(s).every((v) => v === 0n), f);
  }
  const guardar = (valores) => leer(empresa, (tx) => guardarDeclarado(tx, { empresaId: empresa, usuarioId: ana, formato: "IT-1", periodo: "202611", declarado: { valores, motivos: {} }, acuse: null }));
  await guardar({ I68: "10.00" });
  await guardar({ I68: "20.00" });
  assert.equal((await leer(empresa, (tx) => declaradoDe(tx, "202611")))["IT-1"].valores.I68, "20.00");
  assert.deepEqual(await leer(otra, (tx) => declaradoDe(tx, "202611")), {});
});
