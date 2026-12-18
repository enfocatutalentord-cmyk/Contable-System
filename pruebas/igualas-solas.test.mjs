// Reconstrucción, entrega 3a: las igualas se preparan solas, la mensualidad del sistema sale en la misma factura (o sola), un clic revisa y
// emite, el aumento anual entra solo y se recuerda cobrar el IR-2 aparte. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { alertasDeIgualas } from "../lib/alertas.ts";
import { crearClienteCompleto, leerClienteCompleto } from "../lib/cliente-nuevo.ts";
import { leerCondiciones } from "../lib/condiciones.ts";
import { conEmpresa, db } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { generarDeFirma, generarDelDia } from "../lib/generar-igualas.ts";
import { aumentoQueToca, conAumento, ultimoCierre } from "../lib/igualas.ts";
import {
  guardarMensualidad, igualasDelPeriodo, ir2PorCobrar, listarAcuerdos, listarMensualidades, marcarIr2Cobrado, prepararIgualas, puedeEnviarse,
  revisarYEmitir, servicioDeSistema, verificarSiEsIguala,
} from "../lib/igualas-db.ts";
import { emisorEcf, registrarEcfEmitida, tocaEcf } from "../lib/ventas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
const acuerdo = (extra = {}) => ({
  tipo: "normal", monto: "10000.00", tarifa_especial: null, tarifa_hasta: null, cuota: null, deuda_hasta: null, inicio: "2026-03-10",
  dia_facturacion: 25, creado: "2026-12-01", ...extra,
});

test("el aumento toca desde el mes siguiente al aniversario, solo el último y solo con el acuerdo ya en el sistema", () => {
  const toca = (a, hoy, periodo = hoy.slice(0, 4) + hoy.slice(5, 7), aplicados = [], arranque = "2026-12-01") => aumentoQueToca(a, { hoy, periodo, aplicados, arranque });
  assert.equal(toca(acuerdo(), "2027-03-28"), null, "el mes del aniversario todavía no");
  assert.equal(toca(acuerdo(), "2027-04-01"), "2027-03-10");
  assert.equal(toca(acuerdo(), "2027-04-01", "202703"), null, "al recuperar marzo se factura con el monto de marzo");
  assert.equal(toca(acuerdo(), "2027-03-28", "202704"), null, "preparar abril por adelantado no adelanta el aumento");
  assert.equal(toca(acuerdo(), "2027-04-01", undefined, ["2027-03-10"]), null, "ya aplicado");
  assert.equal(toca(acuerdo({ inicio: "2023-03-10" }), "2026-12-07"), null, "un contrato viejo recién cargado trae el monto de hoy");
  assert.equal(toca(acuerdo({ tipo: "cero" }), "2027-04-01"), null, "la declaración en cero no sube");
  assert.deepEqual(conAumento(acuerdo(), "2027-03-10"), { desde: "202704", anterior: "10000.00", nuevo: "11000.00" });
  assert.equal(ultimoCierre(12, "2027-01-01"), "2026-12-31");
  assert.equal(ultimoCierre(12, "2027-12-31"), "2026-12-31", "el día del cierre todavía no cerró");
  assert.equal(ultimoCierre(9, "2027-10-01"), "2027-09-30");
});

test("la mensualidad del sistema se escribe junto a las condiciones, con o sin iguala", () => {
  assert.deepEqual(leerCondiciones(fd({ cond_sistema_monto: "1,500" }), "2026-12-01"), { iguala: null, usaAplicacion: false, sistema: "1500.00" });
  assert.match(leerCondiciones(fd({ cond_sistema_monto: "0" }), "2026-12-01"), /no es un monto válido/);
});

test("a una factura le toca ser electrónica solo si la empresa es emisora, desde su fecha y con un comprobante B que tenga equivalente", () => {
  const e = { emisor_ecf: true, ecf_desde: "2027-02-01", ecf_via: null, ecf_proveedor: null };
  assert.equal(tocaEcf(e, "2027-02-01", "B01"), true);
  assert.equal(tocaEcf(e, "2027-01-31", "B01"), false, "antes de la fecha sigue con serie B");
  assert.equal(tocaEcf(e, "2027-02-01", "E31"), false, "ya es electrónica");
  assert.equal(tocaEcf({ ...e, ecf_desde: null }, "2026-12-01", "B02"), true, "sin fecha, desde ya");
  assert.equal(tocaEcf({ ...e, emisor_ecf: false }, "2027-03-01", "B02"), false, "sin la marca nada cambia");
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, servicio, conIguala, soloSistema;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-solas-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma solas ${marca}`, rnc: null, usuarioId: ana }));
  await sql`UPDATE firmas SET fecha_arranque = '2026-12-01' WHERE id = ${firma}`;
  propia = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre: "Empire Solas SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await conEmpresa(propia, async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Registros contables', 0, ${itbis}) RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${propia}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

const crear = async (nombre, condiciones) => {
  const datos = leerClienteCompleto(fd({ cli_nombre: nombre, llegada_tipo: condiciones.cond_monto ? "iguala" : "por_trabajo", llegada_como: "web", ...condiciones }), true, "2026-12-07");
  assert.equal(typeof datos, "object", String(datos));
  const r = await crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: propia, ...datos });
  // Estas pruebas siguen el camino con valor fiscal: el cliente queda con comprobante de consumo.
  await conEmpresa(propia, (tx) => tx`UPDATE clientes SET ncf_predeterminado = 'B02' WHERE nombre = ${nombre}`);
  return r;
};
const preparar = (periodo, hoy, soloHastaHoy = true) => conEmpresa(propia, (tx) => prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo, hoy, soloHastaHoy }));
const facturas = (periodo) => conEmpresa(propia, (tx) => tx`
  SELECT f.id, c.nombre AS cliente, f.acuerdo_id IS NOT NULL AS iguala, f.mensualidad_id IS NOT NULL AS sistema, f.subtotal::text, f.estado,
         to_char(f.vence, 'YYYY-MM-DD') AS vence, cargo_de_factura(f.id)::text AS cargo,
         (SELECT string_agg(l.descripcion || ' = ' || l.subtotal::numeric(18,2), ' | ' ORDER BY l.orden) FROM lineas_factura l WHERE l.factura_id = f.id) AS lineas
    FROM facturas f JOIN clientes c ON c.id = f.cliente_id WHERE f.periodo = ${periodo} AND NOT f.anulada ORDER BY c.nombre, f.subtotal DESC`);
const resumen = (f) => [f.cliente, f.iguala, f.sistema, f.subtotal];

test("con iguala salen las dos líneas en una factura; sin iguala, la mensualidad sola; nada se repite", conBase, async () => {
  conIguala = await crear("A Iguala y Sistema SRL", { cond_monto: "10000", cond_servicio: servicio, cond_inicio: "2026-12-01", cond_dia: "26", cond_dia_pago: "10", cond_usa_aplicacion: "on", cond_sistema_monto: "1500" });
  soloSistema = await crear("B Solo Sistema SRL", { cond_sistema_monto: "2000" });
  // Se guardaron «hoy» según el reloj de la máquina; la prueba fija las fechas de diciembre de 2026.
  await conEmpresa(propia, async (tx) => {
    await tx`UPDATE mensualidades_sistema SET desde = '2026-12-01', creado = '2026-12-01'`;
    await tx`UPDATE acuerdos_cliente SET creado = '2026-12-01'`;
  });
  assert.equal((await preparar("202612", "2026-12-24")).creadas, 0, "el 24 todavía no toca a nadie");
  assert.equal((await preparar("202612", "2026-12-25")).creadas, 1, "el 25 solo la mensualidad de quien no tiene iguala; la otra espera su día");
  assert.equal((await preparar("202612", "2026-12-26")).creadas, 1);
  assert.equal((await preparar("202612", "2026-12-30")).creadas, 0, "no se repite");
  const [a, b] = await facturas("202612");
  assert.deepEqual(resumen(a), ["A Iguala y Sistema SRL", true, true, "12500.00"]);
  assert.equal(a.lineas, "Iguala de diciembre 2026 = 11000.00 | Pago de sistema contable de diciembre 2026 = 1500.00", "el cargo va en la iguala, no en el sistema");
  assert.equal(a.cargo, "1000.00", "el cargo por la aplicación sale solo de la iguala");
  assert.equal(a.vence, "2027-01-10");
  assert.deepEqual(resumen(b), ["B Solo Sistema SRL", false, true, "2000.00"]);
  assert.equal(b.vence, "2027-01-05");
  assert.equal((await conEmpresa(propia, (tx) => listarAcuerdos(tx))).length, 1, "pagar el sistema no crea iguala");
  const filas = await conEmpresa(propia, (tx) => igualasDelPeriodo(tx, "202612"));
  assert.deepEqual(filas.map((f) => [f.cliente, !!f.acuerdo_id, !!f.factura_id]), [["A Iguala y Sistema SRL", true, true], ["B Solo Sistema SRL", false, true]]);
});

test("si el sistema se pone después de facturada la iguala, va en su propia factura", conBase, async () => {
  await crear("C Iguala SRL", { cond_monto: "5000", cond_servicio: servicio, cond_inicio: "2026-12-01" });
  await conEmpresa(propia, (tx) => tx`UPDATE acuerdos_cliente SET creado = '2026-12-01'`);
  await preparar("202612", "2026-12-26");
  const [{ id: cliente }] = await conEmpresa(propia, (tx) => tx`SELECT id FROM clientes WHERE nombre = 'C Iguala SRL'`);
  await conEmpresa(propia, (tx) => guardarMensualidad(tx, { empresaId: propia, clienteId: cliente, monto: "900.00", desde: "2026-12-27", diaFacturacion: 25, diaPago: 5, activa: true, hoy: "2026-12-27" }));
  await conEmpresa(propia, (tx) => tx`UPDATE mensualidades_sistema SET creado = '2026-12-01' WHERE cliente_id = ${cliente}`);
  assert.equal((await preparar("202612", "2026-12-27")).creadas, 1);
  assert.deepEqual((await facturas("202612")).filter((f) => f.cliente === "C Iguala SRL").map(resumen),
    [["C Iguala SRL", true, false, "5000.00"], ["C Iguala SRL", false, true, "900.00"]]);
  assert.equal((await preparar("202612", "2026-12-28")).creadas, 0);
  const [{ n }] = await conEmpresa(propia, (tx) => tx`SELECT count(*)::int AS n FROM servicios WHERE pago_sistema`);
  assert.equal(n, 1, "un solo servicio «Pago de sistema contable» en el catálogo");
});

test("un clic revisa y emite: toma el NCF, queda verificada y se puede enviar", conBase, async () => {
  const [a] = await facturas("202612");
  assert.equal(await conEmpresa(propia, (tx) => puedeEnviarse(tx, a.id)), false);
  await conEmpresa(propia, (tx) => revisarYEmitir(tx, { empresaId: propia, usuarioId: ana, facturaId: a.id }));
  const [f] = await conEmpresa(propia, (tx) => tx`SELECT estado, ncf FROM facturas WHERE id = ${a.id}`);
  assert.deepEqual([f.estado, f.ncf], ["emitida", "B0200000001"]);
  assert.equal(await conEmpresa(propia, (tx) => puedeEnviarse(tx, a.id)), true);
  const solo = (await facturas("202612")).find((x) => x.cliente === "B Solo Sistema SRL");
  await conEmpresa(propia, (tx) => revisarYEmitir(tx, { empresaId: propia, usuarioId: ana, facturaId: solo.id }));
  assert.equal(await conEmpresa(propia, (tx) => puedeEnviarse(tx, solo.id)), true, "la que solo lleva el sistema también");
});

test("la preparación del día corre una vez y recupera el día de facturación que se perdió", conBase, async () => {
  assert.equal((await generarDelDia(propia, ana, "2026-12-30")).creadas, 0, "diciembre ya estaba preparado");
  assert.equal(await generarDelDia(propia, ana, "2026-12-30"), null, "la segunda vez del día no hace nada");
  // La tarea no corrió el 31 de enero ni antes: el 2 de febrero se recupera enero.
  const r = await generarDelDia(propia, ana, "2027-02-02");
  assert.equal(r.creadas, 3, "A, B y C; a C ya le va el sistema en la misma factura de la iguala");
  assert.deepEqual((await facturas("202701")).map(resumen), [["A Iguala y Sistema SRL", true, true, "12500.00"], ["B Solo Sistema SRL", false, true, "2000.00"], ["C Iguala SRL", true, true, "5900.00"]]);
  assert.equal((await facturas("202702")).length, 0, "las de febrero esperan su día");
  assert.equal((await generarDelDia(propia, ana, "2027-02-03")).creadas, 0, "recuperado una vez, no se repite");
  const dias = await conEmpresa(propia, (tx) => tx`SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, creadas FROM generaciones_igualas ORDER BY fecha`);
  assert.deepEqual(dias.map((d) => [d.fecha, d.creadas]), [["2026-12-30", 0], ["2027-02-02", 3], ["2027-02-03", 0]]);
  await generarDeFirma(firma, "2027-02-26");
  assert.equal((await facturas("202702")).length, 3, "y por la firma completa");
});

test("un cliente inactivo no se factura ni la iguala ni el sistema", conBase, async () => {
  await sql`UPDATE empresas SET activa = false WHERE id = ${soloSistema}`;
  const r = await preparar("202703", "2027-03-30");
  assert.ok(r.inactivos.includes("B Solo Sistema SRL"));
  assert.ok(!(await facturas("202703")).some((f) => f.cliente === "B Solo Sistema SRL"));
  await sql`UPDATE empresas SET activa = true WHERE id = ${soloSistema}`;
});

test("IR-2 aparte: se recuerda desde que cierra el ejercicio y se apaga al marcarlo", conBase, async () => {
  const pendientes = (hoy) => conEmpresa(propia, async (tx) => ir2PorCobrar(tx, await listarAcuerdos(tx), hoy, "2026-12-01"));
  assert.deepEqual(await pendientes("2026-12-31"), [], "el ejercicio 2026 todavía no ha cerrado (y el de 2025 venció antes del arranque)");
  const enero = await pendientes("2027-01-02");
  assert.deepEqual(enero.map((x) => [x.cliente, x.ejercicio, x.vence]),
    [["A Iguala y Sistema SRL", "202612", "2027-04-30"], ["C Iguala SRL", "202612", "2027-04-30"]]);
  const alertas = await conEmpresa(propia, (tx) => alertasDeIgualas(tx, { hoy: "2027-01-02", base: `/e/${propia}`, arranque: "2026-12-01" }));
  assert.ok(alertas.some((a) => /A Iguala y Sistema SRL: cobrar aparte el IR-2/.test(a.texto)), JSON.stringify(alertas.map((a) => a.texto)));
  await conEmpresa(propia, (tx) => marcarIr2Cobrado(tx, { empresaId: propia, usuarioId: ana, clienteId: enero[0].clienteId, ejercicio: "202612" }));
  assert.deepEqual((await pendientes("2027-01-02")).map((x) => x.cliente), ["C Iguala SRL"]);
  // Una persona física no presenta IR-2.
  await sql`UPDATE empresas SET tipo_persona = 'fisica' WHERE firma_id = ${firma} AND id <> ${propia}`;
  assert.deepEqual(await pendientes("2027-01-02"), []);
  assert.ok(conIguala);
});

test("cuando se emita factura electrónica, el clic no gasta un comprobante B y registrar la e-CF deja la iguala verificada", conBase, async () => {
  await sql`UPDATE empresas SET emisor_ecf = true, ecf_desde = '2027-02-01' WHERE id = ${propia}`;
  const d = (facturaId) => ({ empresaId: propia, usuarioId: ana, facturaId });
  const [enero] = await facturas("202701");
  await conEmpresa(propia, (tx) => revisarYEmitir(tx, d(enero.id)));
  const [febrero] = await facturas("202702");
  await assert.rejects(conEmpresa(propia, (tx) => revisarYEmitir(tx, d(febrero.id))), /factura electrónica.*e-NCF/);
  const [antes] = await conEmpresa(propia, (tx) => tx`SELECT estado, ncf, tipo_ncf FROM facturas WHERE id = ${febrero.id}`);
  assert.deepEqual([antes.estado, antes.ncf, antes.tipo_ncf], ["borrador", null, "B02"]);
  assert.equal(await conEmpresa(propia, (tx) => emisorEcf(tx, propia)).then((e) => e.ecf_desde), "2027-02-01");
  await conEmpresa(propia, async (tx) => {
    await registrarEcfEmitida(tx, { ...d(febrero.id), encf: "E320000000001", codigo: "ABC123", firmada: null });
    assert.equal(await verificarSiEsIguala(tx, d(febrero.id)), true);
  });
  const [f] = await conEmpresa(propia, (tx) => tx`SELECT estado, ncf, tipo_ncf FROM facturas WHERE id = ${febrero.id}`);
  assert.deepEqual([f.estado, f.ncf, f.tipo_ncf], ["emitida", "E320000000001", "E32"]);
  assert.equal(await conEmpresa(propia, (tx) => puedeEnviarse(tx, febrero.id)), true);
  await sql`UPDATE empresas SET emisor_ecf = false, ecf_desde = NULL WHERE id = ${propia}`;
});

test("aislamiento: otra empresa no ve las mensualidades", conBase, async () => {
  const otra = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre: "Otra Solas SRL" })) });
  assert.equal((await conEmpresa(otra, (tx) => listarMensualidades(tx))).length, 0);
  assert.ok((await conEmpresa(otra, (tx) => servicioDeSistema(tx, otra, "2026-12-07"))).id, "cada empresa tiene el suyo");
});
