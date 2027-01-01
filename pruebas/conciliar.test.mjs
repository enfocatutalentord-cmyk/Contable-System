// Fase 2, entrega 7: Conciliar. Cada cuánto toca, qué se une solo, el estado leído de un PDF y el cierre a la fecha del banco.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { armarMovimientos, leerCsv, sugerirFormato } from "../lib/archivos-banco.ts";
import { insertarAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { registrarDesdeMovimiento } from "../lib/conciliacion.ts";
import { cerrarAlCorte, csvDeEstado, cuentasPorConciliar, guardarFrecuencia, hechasDe, parejas, proximoCorte, quitarCierre, resumenConciliar, unirSolo } from "../lib/conciliar.ts";
import { leerEstadoCuenta } from "../lib/lectura-ia.ts";

const linea = (id, fecha, monto, referencia = null) => ({ id, fecha, monto, referencia, ref_doc: null });
const mov = (id, fecha, monto, referencia = null) => ({ id, fecha, monto, referencia });

test("próximo corte: semana, quincena (15 y fin de mes) y fin de mes", () => {
  assert.equal(proximoCorte("2027-01-01", "semanal"), "2027-01-08");
  assert.equal(proximoCorte("2027-01-01", "quincenal"), "2027-01-15");
  assert.equal(proximoCorte("2027-01-15", "quincenal"), "2027-01-31");
  assert.equal(proximoCorte("2027-01-31", "quincenal"), "2027-02-15");
  assert.equal(proximoCorte("2027-02-15", "quincenal"), "2027-02-28");
  assert.equal(proximoCorte("2027-01-01", "mensual"), "2027-01-31");
  assert.equal(proximoCorte("2027-12-31", "mensual"), "2028-01-31");
});

test("se une solo lo que no deja duda", () => {
  // Un candidato de cada lado: se une.
  assert.deepEqual(parejas([mov("m1", "2027-01-05", 100n)], [linea("l1", "2027-01-03", 100n)]), [["m1", "l1"]]);
  // Dos registros iguales o dos movimientos para uno: lo decide la persona.
  assert.deepEqual(parejas([mov("m1", "2027-01-05", 100n)], [linea("l1", "2027-01-05", 100n), linea("l2", "2027-01-04", 100n)]), []);
  assert.deepEqual(parejas([mov("m1", "2027-01-05", 100n), mov("m2", "2027-01-06", 100n)], [linea("l1", "2027-01-05", 100n)]), []);
  // La referencia deshace el empate.
  assert.deepEqual(parejas([mov("m1", "2027-01-05", 100n, "TRF-9001")], [linea("l1", "2027-01-05", 100n, "x"), linea("l2", "2027-01-04", 100n, "trf 9001")]), [["m1", "l2"]]);
  // Lejos en el tiempo, no.
  assert.deepEqual(parejas([mov("m1", "2027-01-20", 100n)], [linea("l1", "2027-01-05", 100n)]), []);
});

const estado = {
  saldoInicial: "1000.00", saldoFinal: "1300.00",
  movimientos: [
    { fecha: "2027-01-05", descripcion: 'Depósito "caja"; sucursal', referencia: "R1", debito: null, credito: "500.00", saldo: "1500.00" },
    { fecha: "2027-01-06", descripcion: "Comisión", referencia: null, debito: "200.00", credito: null, saldo: "1300.00" },
    { fecha: null, descripcion: "ilegible", referencia: null, debito: "5.00", credito: null, saldo: null },
  ],
};

test("estado leído de un PDF: pasa a la tabla que ya se sabe leer y se comprueba con los saldos", () => {
  const r = csvDeEstado(estado);
  assert.equal(r.filas, 2);
  assert.equal(r.sinLeer, 1);
  assert.equal(r.cuadra, true);
  const filas = leerCsv(r.csv);
  const l = armarMovimientos(filas, { ...sugerirFormato(filas), orden: "amd" });
  assert.deepEqual(l.movimientos.map((m) => [m.fecha, m.monto, m.saldo]), [["2027-01-05", 50000n, 150000n], ["2027-01-06", -20000n, 130000n]]);
  assert.equal(csvDeEstado({ ...estado, saldoFinal: "9.00" }).cuadra, false);
  assert.equal(csvDeEstado({ ...estado, saldoFinal: null }).cuadra, null);
});

test("lectura del PDF: descarta lo que no tiene forma y avisa si no es un estado", async () => {
  const responde = (j) => async () => new Response(JSON.stringify({ steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(j) }] }] }));
  const pdf = { tipo: "application/pdf", bytes: new Uint8Array([37, 80, 68, 70]) };
  const l = await leerEstadoCuenta(pdf, { llave: "x", pedir: responde({ es_estado: true, saldo_inicial: "10", saldo_final: null, movimientos: [{ fecha: "31/01/2027", descripcion: "a", credito: "1" }] }) });
  assert.equal(l.movimientos[0].fecha, null);
  await assert.rejects(() => leerEstadoCuenta(pdf, { llave: "x", pedir: responde({ es_estado: false, movimientos: [] }) }), /no parece un estado/);
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c, cuenta, n = 0;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const registrar = (fecha, monto, cuentaContra) => leer((tx) => insertarAsiento(tx, {
  empresaId: empresa, usuarioId: ana, fecha, concepto: `Movimiento ${fecha}`, referencia: null, origen: "manual", juntar: false,
  lineas: [
    { cuentaId: c["110102"], debe: monto > 0n ? monto : 0n, haber: monto < 0n ? -monto : 0n, descripcion: "" },
    { cuentaId: cuentaContra, debe: monto < 0n ? -monto : 0n, haber: monto > 0n ? monto : 0n, descripcion: "" },
  ],
}));
const movimiento = (fecha, monto, descripcion) => leer(async (tx) => {
  const [m] = await tx`INSERT INTO movimientos_banco (empresa_id, cuenta_bancaria_id, importacion_id, fecha, descripcion, monto, huella, ocurrencia, orden)
    SELECT ${empresa}, ${cuenta}, i.id, ${fecha}, ${descripcion}, ${monto}, ${`h${n++}`}, 1, ${n} FROM importaciones_banco i WHERE i.cuenta_bancaria_id = ${cuenta} LIMIT 1 RETURNING id`;
  return m.id;
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-conciliar-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma conciliar ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Conciliar SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, nombre] of CATALOGO_RD) {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${nombre}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, r.id);
    }
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    return Object.fromEntries(ids);
  });
  await leer(async (tx) => {
    [{ id: cuenta }] = await tx`INSERT INTO cuentas_bancarias (empresa_id, cuenta_id, banco, nombre, moneda, saldo_inicial, fecha_inicial, creado_por)
      VALUES (${empresa}, ${c["110102"]}, 'Popular', 'Corriente', 'DOP', 0, '2027-01-01', ${ana}) RETURNING id`;
    await tx`INSERT INTO importaciones_banco (empresa_id, cuenta_bancaria_id, nombre, tipo, tamano, sha256, contenido, creado_por)
      VALUES (${empresa}, ${cuenta}, 'e.csv', 'csv', 1, ${"a".repeat(64)}, ${Buffer.from("a")}, ${ana})`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
  } catch { /* la auditoría puede retener filas */ } finally {
    await sql.end();
  }
});

test("toca conciliar según la frecuencia de la cuenta", conBase, async () => {
  const ver = (hoy) => leer((tx) => cuentasPorConciliar(tx, hoy)).then((l) => l[0]);
  assert.equal((await ver("2027-01-01")).toca, null);
  await leer((tx) => guardarFrecuencia(tx, cuenta, "mensual", "2027-01-01"));
  assert.deepEqual([(await ver("2027-01-31")).toca, (await ver("2027-01-31")).atrasada, (await ver("2027-02-01")).atrasada], ["2027-02-01", false, true]);
  await assert.rejects(() => leer((tx) => guardarFrecuencia(tx, cuenta, "diaria", "2027-01-01")), /cada cuánto/);
});

test("une solo, muestra lo que no cuadra y cierra cuando todo se explica", conBase, async () => {
  await registrar("2027-01-05", 500000n, c["410101"]);      // cobro que sí está en el banco
  await registrar("2027-01-20", 120000n, c["410101"]);      // depósito en tránsito
  await movimiento("2027-01-06", "5000.00", "Depósito");
  const comision = await movimiento("2027-01-21", "-150.00", "Comisión");
  assert.equal(await leer((tx) => unirSolo(tx, cuenta, ana)), 1);
  let r = await leer((tx) => resumenConciliar(tx, cuenta));
  assert.deepEqual([r.hasta, r.conciliados, r.total, r.reporte.pendientesMes], ["2027-01-21", 1, 2, 1]);
  assert.deepEqual(r.reporte.depositosTransito.map((x) => x.monto), [120000n]);
  await assert.rejects(() => leer((tx) => cerrarAlCorte(tx, cuenta, ana)), /por explicar/);

  await leer((tx) => registrarDesdeMovimiento(tx, { empresaId: empresa, movimientoId: comision, cuentaId: c["620101"], concepto: "Comisión", tasa: null, usuarioId: ana }));
  r = await leer((tx) => resumenConciliar(tx, cuenta));
  assert.equal(r.reporte.diferencia, 0n);
  assert.equal(await leer((tx) => cerrarAlCorte(tx, cuenta, ana)), "2027-01-21");
  await assert.rejects(() => leer((tx) => cerrarAlCorte(tx, cuenta, ana)), /Ya está cerrada/);
  const [h] = await leer((tx) => hechasDe(tx, cuenta));
  assert.deepEqual([h.hasta, h.saldo_banco, h.saldo_libros, h.movimientos], ["2027-01-21", "4850.00", "6050.00", 2]);
  // El siguiente corte se cuenta desde la última conciliación.
  assert.equal((await leer((tx) => cuentasPorConciliar(tx, "2027-02-01")))[0].toca, "2027-02-01");
  await leer((tx) => quitarCierre(tx, cuenta, h.id));
  assert.equal((await leer((tx) => hechasDe(tx, cuenta))).length, 0);
});
