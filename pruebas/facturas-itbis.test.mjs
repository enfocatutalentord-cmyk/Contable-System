// Rediseño por menú, entrega F: facturas del 18 %, del 16 %, exentas o con una parte de cada una, con el ITBIS tal como vienen; y las
// cuentas que se ponen solas en las tasas de un cliente. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarBorradorCompra } from "../lib/compras.ts";
import { aprobarSubida, leerTasaPedida, subirFactura, tramosItbis } from "../lib/facturas-subidas.ts";
import { cuentasDeImpuesto, cuentasDeRetencion, itbisDeFactura } from "../lib/fiscal.ts";
import { revisarFactura } from "../lib/validar-fiscal.ts";

const partes = (t) => t.map((x) => [x.tasa, x.base, x.itbis]);

test("una sola tasa cuando el ITBIS es el de ella, con el redondeo por renglón", () => {
  assert.deepEqual(partes(tramosItbis(100000n, 18000n)), [[18, 100000n, 18000n]]);
  assert.deepEqual(partes(tramosItbis(100000n, 16000n)), [[16, 100000n, 16000n]]);
  assert.deepEqual(partes(tramosItbis(100000n, 18003n)), [[18, 100000n, 18003n]], "unos centavos de redondeo: se respeta el de la factura");
  assert.deepEqual(partes(tramosItbis(2000n, 320n)), [[16, 2000n, 320n]], "en montos pequeños no se confunde el 16 con el 18");
  assert.deepEqual(partes(tramosItbis(100000n, 0n)), [[0, 100000n, 0n]]);
});

test("con parte exenta, se separa la base que da exactamente ese ITBIS", () => {
  const m = tramosItbis(100000n, 9000n);
  assert.deepEqual(partes(m), [[18, 50000n, 9000n], [0, 50000n, 0n]]);
  assert.equal(m.reduce((a, x) => a + x.base, 0n), 100000n);
  assert.deepEqual(partes(tramosItbis(100000n, 8000n, "16")), [[16, 50000n, 8000n], [0, 50000n, 0n]]);
  for (let itbis = 1n; itbis < 1500n; itbis += 7n) {
    const t = tramosItbis(10000n, itbis);
    assert.equal(t.reduce((a, x) => a + x.base, 0n), 10000n, `suma ${itbis}`);
    assert.equal(t.reduce((a, x) => a + x.itbis, 0n), itbis);
  }
});

test("un ITBIS que pasa de la tasa se rechaza; la tasa elegida manda", () => {
  assert.throws(() => tramosItbis(100000n, 19000n), /pasa del 18 %/);
  assert.throws(() => tramosItbis(100000n, 18000n, "16"), /pasa del 16 %/);
  assert.deepEqual(partes(tramosItbis(100000n, 16000n, "18")).map((p) => p[0]), [18, 0], "si se dice que es del 18 %, el resto es exento");
  assert.equal(leerTasaPedida("16"), "16");
  assert.equal(leerTasaPedida("raro"), "auto");
});

test("el ITBIS de una factura se respeta hasta RD$1.00 de diferencia", () => {
  assert.equal(itbisDeFactura(undefined, 500n), 500n);
  assert.equal(itbisDeFactura(560n, 500n), 560n);
  assert.equal(itbisDeFactura(601n, 500n), null);
  assert.equal(itbisDeFactura(-1n, 0n), null);
});

test("la revisión ya no avisa por el 16 % y sí por lo que no cuadra", () => {
  const base = { tipo: "gasto", rncContraparte: "132151119", ncf: "B0100000001", subtotal: 10000n, total: 11800n, rncEmpresa: "133097346", qr: null, repetida: false };
  const textos = (itbis) => revisarFactura({ ...base, itbis }).marcas.map((m) => m.texto).join(" ");
  assert.doesNotMatch(textos(1600n), /ITBIS/);
  assert.doesNotMatch(textos(1800n), /ITBIS/);
  assert.match(textos(900n), /parte es exenta/);
  assert.match(textos(2500n), /pasa del 18 %/);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-itbis-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma itbis ${marca}`}) RETURNING id`;
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id, rnc) VALUES ('Colmado Prueba SRL', ${firma}, '133097346') RETURNING id`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of CATALOGO_RD) {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6}) RETURNING id`;
      ids.set(codigo, r.id);
    }
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    await tx`SELECT configurar_tributaria(${empresa})`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally { await sql.end(); }
});

let n = 0;
const aprobar = async (tipo, subtotal, itbis, extra = {}) => {
  const ncf = tipo === "gasto" ? `B01000007${String(++n).padStart(2, "0")}` : `B02000007${String(++n).padStart(2, "0")}`;
  const datos = { rnc: tipo === "gasto" ? "132151119" : null, nombre: "Suplidor", ncf, fecha: "2026-12-02", subtotal, itbis };
  const s = await leer((tx) => subirFactura(tx, { tipo, rncContraparte: datos.rnc, nombreContraparte: datos.nombre, ncf, fecha: datos.fecha, subtotal, itbis,
    total: subtotal + itbis, qr: null, empresaId: empresa, usuarioId: ana, archivo: null }));
  return leer((tx) => aprobarSubida(tx, { ...datos, ...extra, empresaId: empresa, usuarioId: ana, id: s.id, tipoGasto: "02", clase: "bien", registrar: true }));
};
const lineasCompra = (id) => leer((tx) => tx`SELECT l.descripcion, l.subtotal::text, l.itbis::text, i.nombre FROM lineas_compra l
  JOIN impuestos_linea_compra il ON il.linea_id = l.id JOIN impuestos i ON i.id = il.impuesto_id WHERE l.compra_id = ${id} ORDER BY l.orden`);

test("una compra del 16 % se registra con su tasa; una mezclada, en dos líneas con el total exacto", conBase, async () => {
  const a = await aprobar("gasto", 100000n, 16000n);
  assert.deepEqual((await lineasCompra(a.compraId)).map((l) => [l.nombre, l.subtotal, l.itbis]), [["ITBIS 16 %", "1000.00", "160.00"]]);
  const b = await aprobar("gasto", 250000n, 18000n);
  assert.deepEqual((await lineasCompra(b.compraId)).map((l) => [l.nombre, l.subtotal, l.itbis]), [["ITBIS 18 %", "1000.00", "180.00"], ["Exento", "1500.00", "0.00"]]);
  assert.match((await lineasCompra(b.compraId))[1].descripcion, /exento$/);
  const [t] = await leer((tx) => tx`SELECT subtotal::text, itbis::text, total::text, estado FROM compras WHERE id = ${b.compraId}`);
  assert.deepEqual({ ...t }, { subtotal: "2500.00", itbis: "180.00", total: "2680.00", estado: "registrada" });
});

test("el ITBIS con centavos de redondeo queda como en la factura, en compras y en ventas", conBase, async () => {
  const c = await aprobar("gasto", 123457n, 22225n);
  const [t] = await leer((tx) => tx`SELECT itbis::text, total::text FROM compras WHERE id = ${c.compraId}`);
  assert.deepEqual({ ...t }, { itbis: "222.25", total: "1456.82" });
  const v = await aprobar("ingreso", 100000n, 16001n);
  const [f] = await leer((tx) => tx`SELECT itbis::text, total::text, estado, ncf FROM facturas WHERE id = ${v.facturaId}`);
  assert.deepEqual([f.itbis, f.total, f.estado], ["160.01", "1160.01", "emitida"]);
  const mixta = await aprobar("ingreso", 300000n, 18000n);
  const lineas = await leer((tx) => tx`SELECT l.subtotal::text, i.nombre FROM lineas_factura l JOIN impuestos_linea_factura il ON il.linea_id = l.id
    JOIN impuestos i ON i.id = il.impuesto_id WHERE l.factura_id = ${mixta.facturaId} ORDER BY l.orden`);
  assert.deepEqual(lineas.map((l) => [l.nombre, l.subtotal]), [["ITBIS 18 %", "1000.00"], ["Exento", "2000.00"]]);
});

test("un ITBIS imposible no se aprueba y el formulario de compra no deja forzar cualquier ITBIS", conBase, async () => {
  await assert.rejects(aprobar("gasto", 100000n, 30000n), /pasa del 18 %/);
  const [{ id: proveedorId }] = await leer((tx) => tx`SELECT id FROM proveedores LIMIT 1`);
  const [{ id: imp }] = await leer((tx) => tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`);
  await assert.rejects(leer((tx) => guardarBorradorCompra(tx, { empresaId: empresa, usuarioId: ana, proveedorId, tipo: "B01", ncf: "B0100000799", fecha: "2026-12-02",
    vence: "2026-12-02", moneda: "DOP", tasa: 10000n, tipoGasto: "02", itbisAlCosto: false, notas: null,
    lineas: [{ descripcion: "X", clase: "bien", cantidad: 10000n, precio: 100000n, cuentaId: null, impuestoIds: [imp], itbisExacto: 5000n }] })), /no corresponde/);
});

test("las tasas de un cliente toman sus cuentas solas", conBase, async () => {
  const codigos = await leer((tx) => tx`SELECT id, codigo FROM cuentas`);
  const de = (id) => codigos.find((c) => c.id === id)?.codigo;
  const i = await leer((tx) => cuentasDeImpuesto(tx, "itbis"));
  assert.deepEqual([de(i.ventas), de(i.compras)], ["210201", "110401"]);
  assert.ok(await leer((tx) => cuentasDeImpuesto(tx, "propina")), "sin otra igual, las del ITBIS");
  const isr = await leer((tx) => cuentasDeRetencion(tx, "isr"));
  assert.deepEqual([de(isr.porTerceros), de(isr.aTerceros)], ["110403", "210203"]);
  const itbis = await leer((tx) => cuentasDeRetencion(tx, "itbis"));
  assert.deepEqual([de(itbis.porTerceros), de(itbis.aTerceros)], ["110404", "210202"]);
});
