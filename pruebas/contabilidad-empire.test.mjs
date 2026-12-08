// Reconstrucción, entrega 4c: para qué es cada banco, el 10 % de la aplicación como traspaso, las deudas con su asiento y la reportería de
// Empire con su revisión. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { insertarAsiento, revertirAsiento } from "../lib/asientos.ts";
import { cuentaDeLaAplicacion } from "../lib/cargo-aplicacion.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarBorradorCompra, registrarCompra } from "../lib/compras.ts";
import { asentarDeuda, marcarDeudaRegistrada } from "../lib/deuda-asiento.ts";
import { prepararIgualas } from "../lib/igualas-db.ts";
import { guardarDeuda } from "../lib/presupuesto-metas.ts";
import { periodoReporte, reporteEmpire, revisionContable, tablaReporteEmpire } from "../lib/reportes-empire.ts";
import { anularSalida, cuentasParaSalida, registrarSalida } from "../lib/salidas.ts";
import { cuentaDeAhorro, cuentaParaPagar } from "../lib/uso-banco.ts";
import { emitir, registrarCobro } from "../lib/ventas.ts";

test("con el uso marcado se sugiere de dónde pagar y a dónde ahorrar", () => {
  const cuentas = [
    { id: "caja", codigo: "110101", nombre: "Caja general" },
    { id: "corriente", codigo: "110103", nombre: "Banco cuenta corriente" },
    { id: "ahorros", codigo: "110104", nombre: "Banco cuenta de ahorros" },
    { id: "otra", codigo: "110109", nombre: "Banco BHD" },
  ];
  assert.deepEqual([cuentaParaPagar(cuentas), cuentaDeAhorro(cuentas)], ["corriente", "ahorros"], "sin marcar, como antes");
  const marcadas = cuentas.map((c) => ({ ...c, uso: c.id === "otra" ? "operacion" : c.id === "corriente" ? "ahorro" : null }));
  assert.deepEqual([cuentaParaPagar(marcadas), cuentaDeAhorro(marcadas)], ["otra", "corriente"]);
  const apartadas = cuentas.map((c) => ({ ...c, uso: c.id === "corriente" ? "aplicacion" : null }));
  assert.equal(cuentaParaPagar(apartadas), "otra", "la de la aplicación no se sugiere para pagar");
  assert.equal(cuentaParaPagar([]), "");
});

test("el período del reporte es un mes o el año hasta ese mes", () => {
  assert.deepEqual(periodoReporte("2026-02", undefined, "2026-12-07"), { mes: "2026-02", anio: false, desde: "2026-02-01", hasta: "2026-02-28" });
  assert.deepEqual(periodoReporte("malo", "anio", "2026-12-07"), { mes: "2026-12", anio: true, desde: "2026-01-01", hasta: "2026-12-31" });
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c, cliente, factura;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const banco = (codigo, nombre, uso) => leer((tx) => tx`
  INSERT INTO cuentas_bancarias (empresa_id, cuenta_id, banco, nombre, saldo_inicial, fecha_inicial, creado_por, uso)
  VALUES (${empresa}, ${c[codigo]}, 'Banco', ${nombre}, 0, '2026-12-01', ${ana}, ${uso})`);
const app = () => leer((tx) => cuentaDeLaAplicacion(tx, "2026-12-31"));
const traspaso = (origen, destino, monto) => leer((tx) => registrarSalida(tx, empresa, ana, {
  tipo: "traspaso", fecha: "2026-12-31", origenId: c[origen], destinoId: c[destino], monto,
}));

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-4c-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma 4c ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire 4c SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    const crear = async (codigo, n) => {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, r.id);
    };
    for (const [codigo, n] of CATALOGO_RD) await crear(codigo, n);
    await crear("110190", "Banco de la aplicación");
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    await tx`SELECT configurar_tributaria(${empresa})`;
    return Object.fromEntries(ids);
  });
  factura = await leer(async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    const [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${empresa}, 'Iguala', 10000, ${itbis}) RETURNING id`;
    [{ id: cliente }] = await tx`INSERT INTO clientes (empresa_id, nombre, rnc, tipo_identificacion, usa_aplicacion) VALUES (${empresa}, 'Cliente con App', '130000063', 'rnc', true) RETURNING id`;
    await tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion)
      VALUES (${empresa}, ${cliente}, 'normal', ${servicio}, 10000, '2026-11-10', 30)`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${empresa}, 'B01', 1, 100, 1, '2027-12-31')`;
    await prepararIgualas(tx, { empresaId: empresa, usuarioId: ana, periodo: "202612", hoy: "2026-12-30", soloHastaHoy: false });
    const [{ id }] = await tx`SELECT id FROM facturas WHERE periodo = '202612'`;
    await emitir(tx, { empresaId: empresa, usuarioId: ana, facturaId: id });
    return id;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally { await sql.end(); }
});

test("solo una cuenta puede ser la de la aplicación, y las salidas saben para qué es cada una", conBase, async () => {
  await banco("110103", "Corriente", "operacion");
  await banco("110104", "Ahorros", "ahorro");
  await banco("110190", "Aplicación", "aplicacion");
  await assert.rejects(banco("110101", "Otra", "aplicacion"), /cuentas_bancarias_de_la_aplicacion|duplicate|duplicada/);
  // La aplicación puede cambiar para qué es una cuenta que ya existe.
  await leer((tx) => tx`UPDATE cuentas_bancarias SET uso = 'otro', uso_nota = 'Prueba' WHERE cuenta_id = ${c["110104"]}`);
  await leer((tx) => tx`UPDATE cuentas_bancarias SET uso = 'ahorro', uso_nota = NULL WHERE cuenta_id = ${c["110104"]}`);
  const { efectivo } = await leer((tx) => cuentasParaSalida(tx));
  assert.deepEqual([cuentaParaPagar(efectivo), cuentaDeAhorro(efectivo)], [c["110103"], c["110104"]]);
});

test("del 10 % cobrado falta pasar lo que no ha entrado a su cuenta desde otro banco", conBase, async () => {
  // Iguala de 10,000 + 10 % = 11,000 + ITBIS = 12,980, cobrada completa: el cargo es 1,000.
  await leer((tx) => registrarCobro(tx, {
    empresaId: empresa, usuarioId: ana, clienteId: cliente, fecha: "2026-12-31", moneda: "DOP", tasa: 10000n, cuentaDestinoId: c["110103"],
    formaPago: "transferencia", referencia: null, notas: null, recibido: 1298000n, retenciones: [], aplicaciones: [{ facturaId: factura, monto: 1298000n }],
  }));
  let a = await app();
  assert.deepEqual([a.cobrado, a.pasado, a.falta, a.cuenta.saldo], [100000n, 0n, 100000n, 0n]);
  const s = await traspaso("110103", "110190", 60000n);
  a = await app();
  assert.deepEqual([a.pasado, a.falta, a.cuenta.saldo], [60000n, 40000n, 60000n]);
  // Un traspaso anotado desde el banco o a mano también cuenta; devolver una parte lo resta.
  await leer((tx) => insertarAsiento(tx, {
    empresaId: empresa, usuarioId: ana, fecha: "2026-12-31", concepto: "Traspaso", origen: "manual",
    lineas: [{ cuentaId: c["110190"], debe: 30000n, haber: 0n }, { cuentaId: c["110103"], debe: 0n, haber: 30000n }],
  }));
  await traspaso("110190", "110103", 10000n);
  a = await app();
  assert.deepEqual([a.pasado, a.falta, a.cuenta.saldo], [80000n, 20000n, 80000n]);
  // Pagar un gasto de la aplicación desde esa cuenta baja su saldo, no lo pasado.
  await leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "oficina", fecha: "2026-12-31", origenId: c["110190"], destinoId: c["610206"], monto: 5000n }));
  a = await app();
  assert.deepEqual([a.pasado, a.cuenta.saldo], [80000n, 75000n]);
  await leer((tx) => anularSalida(tx, s.id, ana, "Se anotó mal"));
  a = await app();
  assert.deepEqual([a.pasado, a.falta], [20000n, 80000n]);
});

test("una deuda cargada aparece sin asiento hasta que se hace o se dice que ya estaba", conBase, async () => {
  const cargar = (acreedor, inicial) => leer((tx) => guardarDeuda(tx, empresa, {
    acreedor, tipo: "Financiamiento negocio", inicial, pagoMensual: 100000n, cuentaPrestamoId: c["210401"], cuentaInteresId: c["620102"], proxima: "2027-01-15",
  }));
  const revisar = () => leer((tx) => revisionContable(tx, "2026-12-31"));
  const prestamo = async () => (await revisar()).cuadres.find((x) => x.nombre.startsWith("Deudas del negocio"));

  const uno = await cargar("Banco que prestó", 500000n);
  const dos = await cargar("Vendedor de muebles", 300000n);
  assert.deepEqual((await revisar()).deudasSinAsiento.map((x) => [x.acreedor, x.monto]), [["Banco que prestó", 500000n], ["Vendedor de muebles", 300000n]]);
  assert.deepEqual([(await prestamo()).registro, (await prestamo()).contabilidad], [800000n, 0n]);

  await assert.rejects(leer((tx) => asentarDeuda(tx, empresa, ana, uno, { contraId: c["210401"], fecha: "2026-12-31" })), /contra qué cuenta/);
  const a = await leer((tx) => asentarDeuda(tx, empresa, ana, uno, { contraId: c["110103"], fecha: "2026-12-31" }));
  const lineas = await leer((tx) => tx`SELECT cuenta_id, debe::text, haber::text FROM lineas_asiento WHERE asiento_id = ${a.id} ORDER BY orden`);
  assert.deepEqual(lineas.map((l) => [l.cuenta_id, l.debe, l.haber]), [[c["110103"], "5000.00", "0.00"], [c["210401"], "0.00", "5000.00"]]);
  await assert.rejects(leer((tx) => asentarDeuda(tx, empresa, ana, uno, { contraId: c["110103"], fecha: "2026-12-31" })), /ya está en la contabilidad/);
  assert.deepEqual([(await prestamo()).registro, (await prestamo()).contabilidad], [800000n, 500000n]);

  await leer((tx) => marcarDeudaRegistrada(tx, empresa, ana, dos));
  assert.deepEqual((await revisar()).deudasSinAsiento, []);
  // Si se reversa su asiento, vuelve a quedar sin él.
  await leer((tx) => revertirAsiento(tx, { empresaId: empresa, asientoId: a.id, usuarioId: ana, fecha: "2026-12-31", motivo: "error" }));
  assert.deepEqual((await revisar()).deudasSinAsiento.map((x) => x.acreedor), ["Banco que prestó"]);
  await leer((tx) => asentarDeuda(tx, empresa, ana, uno, { contraId: c["110103"], fecha: "2026-12-31" }));
});

test("la reportería junta lo que deben, lo que hay que pagar, los gastos y los estados, y la revisión cuadra", conBase, async () => {
  await leer(async (tx) => {
    const [{ id: proveedorId }] = await tx`INSERT INTO proveedores (empresa_id, nombre, tipo_identificacion, rnc) VALUES (${empresa}, 'Papelería', 'rnc', '130000064') RETURNING id`;
    const [{ id: exento }] = await tx`SELECT id FROM impuestos WHERE tipo = 'exento' LIMIT 1`;
    const compraId = await guardarBorradorCompra(tx, {
      empresaId: empresa, usuarioId: ana, proveedorId, tipo: "B01", ncf: "B0100000044", fecha: "2026-12-02", vence: "2026-12-20", moneda: "DOP",
      tasa: 10000n, tipoGasto: "02", itbisAlCosto: false, notas: null,
      lineas: [{ cuentaId: c["610206"], descripcion: "Papel", clase: "bien", cantidad: 10000n, precio: 200000n, impuestoIds: [exento] }],
    });
    await registrarCompra(tx, { empresaId: empresa, usuarioId: ana, compraId });
  });
  const r = await leer((tx) => reporteEmpire(tx, { desde: "2026-12-01", hasta: "2026-12-31", corte: "2026-12-31" }));
  assert.equal(r.totalDeben, 0n, "la iguala ya se cobró");
  const clases = r.porPagar.map((x) => x.clase);
  for (const clase of ["Suplidor", "Cuota de deuda", "Impuestos y TSS"]) assert.ok(clases.includes(clase), clase);
  assert.equal(r.porPagar.find((x) => x.clase === "Suplidor").monto, 200000n);
  assert.equal(r.porPagar.find((x) => x.clase === "Impuestos y TSS").monto, 198000n, "el ITBIS de la iguala");
  assert.equal(r.resultado.ingresos, 1100000n);
  assert.equal(r.resultado.gastos, 205000n);
  assert.equal(r.resultado.utilidad, 895000n);
  assert.deepEqual(r.gastos.map((g) => [g.codigo, g.monto]), [["610206", 205000n]]);
  assert.equal(r.situacion.activos, r.situacion.pasivos + r.situacion.patrimonio, "el balance cuadra");

  const rev = await leer((tx) => revisionContable(tx, "2026-12-31"));
  assert.deepEqual(rev.sinAsiento, []);
  const suplidores = rev.cuadres.find((x) => x.nombre === "Lo que se les debe a los suplidores");
  assert.deepEqual([suplidores.registro, suplidores.contabilidad], [200000n, 200000n]);

  const tabla = tablaReporteEmpire(r, { empresa: "Empire", detalle: "d", generado: "g" });
  assert.ok(tabla.filas.some((f) => f[0] === "Ganancia del período" && f[3] === "8950.00"));
  assert.ok(tabla.filas.every((f) => f.length === tabla.columnas.length));
});
