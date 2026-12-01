// Rediseño por menú, entrega E: el presupuesto como centro. Cada categoría con su cuenta; lo real sale de salidas, pagos a suplidores y
// banco; se paga desde el presupuesto; cada banco dice cómo va su conciliación.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { insertarAsiento, revertirAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarBorradorCompra, registrarCompra, registrarPago } from "../lib/compras.ts";
import {
  agregarCategoria, cambiarCategoria, CATEGORIA_APP, categoriasDe, ingresosDelAnio, quitarCategoria, realDelAnio, repartir, sembrarCategorias, sumar,
  totalIngresos,
} from "../lib/presupuesto.ts";
import { bancosDelPresupuesto, comprasPorPagar, estadoDeBanco, pagarDesdePresupuesto } from "../lib/presupuesto-centro.ts";
import { agregarPendiente, listarPendientes } from "../lib/presupuesto-pendientes.ts";
import { registrarSalida } from "../lib/salidas.ts";

test("repartir un pago entre las cuentas de la compra sin perder centavos", () => {
  assert.deepEqual(repartir(100n, [1n, 1n, 1n]), [33n, 33n, 34n]);
  assert.deepEqual(repartir(59000n, [118000n]), [59000n]);
  assert.deepEqual(repartir(1000n, [750n, 250n]), [750n, 250n]);
  assert.deepEqual(repartir(500n, [0n, 0n]), [0n, 500n], "sin pesos, todo a la última");
  assert.deepEqual(repartir(5n, []), []);
});

test("cómo va la conciliación de un banco, en palabras", () => {
  const b = { id: "x", saldo: 0n, al: "2026-11-30", pendientes: 0, cerrado: null };
  assert.equal(estadoDeBanco({ ...b, al: null }).texto, "Falta importar el estado de cuenta");
  assert.equal(estadoDeBanco({ ...b, pendientes: 2 }).texto, "2 movimientos por conciliar");
  assert.equal(estadoDeBanco({ ...b, pendientes: 1 }).texto, "1 movimiento por conciliar");
  assert.deepEqual(estadoDeBanco(b), { texto: "Falta cerrar noviembre 2026", bien: false, periodo: "202611" });
  assert.equal(estadoDeBanco({ ...b, cerrado: "202610" }).bien, false);
  assert.deepEqual(estadoDeBanco({ ...b, cerrado: "202611" }), { texto: "Cuadrada hasta noviembre 2026", bien: true, periodo: "202611" });
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-centro-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma centro ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Centro SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of [...CATALOGO_RD, ["110204", "Cuenta corriente – Patricia Paulino"]]) {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, r.id);
    }
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    await tx`SELECT configurar_tributaria(${empresa})`;
    return Object.fromEntries(ids);
  });
  await leer((tx) => sembrarCategorias(tx, empresa));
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

const categorias = () => leer((tx) => categoriasDe(tx, "oficina", false));
const mes = async (n, anio = 2026) => (await leer((tx) => realDelAnio(tx, anio)))[n - 1];
let suplidor = 0;
// Una factura de suplidor registrada, con una línea por cada [cuenta, precio en centavos]; exenta para que las cuentas sean claras.
const compra = (lineas, { fecha = "2026-05-02", retenciones = [] } = {}) => leer(async (tx) => {
  const n = ++suplidor;
  const [{ id: proveedorId }] = await tx`
    INSERT INTO proveedores (empresa_id, nombre, tipo_identificacion, rnc, retenciones)
    VALUES (${empresa}, ${`Suplidor ${n}`}, 'rnc', ${String(101000000 + n)}, ${retenciones}) RETURNING id`;
  const [{ id: exento }] = await tx`SELECT id FROM impuestos WHERE tipo = 'exento' LIMIT 1`;
  const id = await guardarBorradorCompra(tx, {
    empresaId: empresa, usuarioId: ana, proveedorId, tipo: "B01", ncf: `B01000000${String(n).padStart(2, "0")}`, fecha, vence: fecha, moneda: "DOP", tasa: 10000n,
    tipoGasto: "02", itbisAlCosto: false, notas: null,
    lineas: lineas.map(([cuentaId, precio]) => ({ descripcion: "Servicio", clase: "servicio", cantidad: 10000n, precio, cuentaId, impuestoIds: [exento] })),
  });
  await registrarCompra(tx, { empresaId: empresa, usuarioId: ana, compraId: id });
  return { id, proveedorId };
});

test("cada categoría con su cuenta; la de la aplicación se crea una sola vez y sigue siendo ella", conBase, async () => {
  const de = Object.fromEntries((await categorias()).map((k) => [k.nombre, k]));
  assert.equal(de["Internet oficina"].cuentaId, c["610204"]);
  assert.equal(de["Nómina"].cuentaId, c["610101"]);
  assert.equal(de["Comisiones"].cuentaId, null, "las dudosas se unen a mano");
  assert.equal(de[CATEGORIA_APP].aplicacion, true);
  assert.match(de[CATEGORIA_APP].cuenta, /^6102\d\d · Gastos de la aplicación$/);
  await leer((tx) => cambiarCategoria(tx, de[CATEGORIA_APP].id, "App Empire", de[CATEGORIA_APP].cuentaId));
  await leer((tx) => sembrarCategorias(tx, empresa));
  const despues = await categorias();
  assert.deepEqual(despues.filter((k) => k.aplicacion).map((k) => k.nombre), ["App Empire"]);
  assert.equal(despues.length, 14, "no se vuelve a crear");
  await leer((tx) => cambiarCategoria(tx, de[CATEGORIA_APP].id, CATEGORIA_APP, de[CATEGORIA_APP].cuentaId));
  await assert.rejects(leer((tx) => cambiarCategoria(tx, de["Comisiones"].id, "Comisiones", c["110103"])), /gasto o de costo/);
});

test("anotar un gasto solo con la categoría: la cuenta la pone ella", conBase, async () => {
  const s = await leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "oficina", fecha: "2026-03-02", origenId: c["110103"], destinoId: "", monto: 250000n, categoria: "Internet oficina" }));
  const [l] = await leer((tx) => tx`SELECT l.cuenta_id FROM lineas_asiento l JOIN salidas s ON s.asiento_id = l.asiento_id WHERE s.id = ${s.id} AND l.debe > 0`);
  assert.equal(l.cuenta_id, c["610204"]);
  await leer((tx) => agregarPendiente(tx, empresa, ana, { tipo: "oficina", fecha: "2026-03-20", categoria: "Software", descripcion: null, monto: 100n, cuentaId: "" }));
  assert.equal((await leer((tx) => listarPendientes(tx)))[0].cuentaId, c["610211"]);
  await assert.rejects(leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "oficina", fecha: "2026-03-02", origenId: c["110103"], destinoId: "", monto: 1n, categoria: "Comisiones" })), /cuenta de gasto/);
});

test("una factura de suplidor cuenta cuando se paga, repartida entre sus categorías", conBase, async () => {
  const f = await compra([[c["610204"], 600000n], [c["610202"], 400000n]]);
  assert.equal(sumar((await mes(5)).oficina), 0n, "registrada y sin pagar todavía no cuenta");
  const [porPagar] = await leer((tx) => comprasPorPagar(tx));
  assert.deepEqual([porPagar.id, porPagar.saldo, porPagar.categoria, porPagar.noDirecto], [f.id, 1000000n, "Internet oficina", null]);
  // Un abono de la mitad: cada categoría recibe su parte.
  await leer((tx) => registrarPago(tx, { empresaId: empresa, usuarioId: ana, proveedorId: f.proveedorId, fecha: "2026-05-10", moneda: "DOP", tasa: 10000n, cuentaOrigenId: c["110103"],
    formaPago: "02", referencia: null, notas: null, pagado: 500000n, retenciones: [], aplicaciones: [{ compraId: f.id, monto: 500000n }] }));
  const m = await mes(5);
  assert.equal(m.oficina.get("Internet oficina"), 300000n);
  assert.equal(m.oficina.get("Electricidad oficina"), 200000n);
  // El resto, desde el presupuesto.
  const r = await leer((tx) => pagarDesdePresupuesto(tx, empresa, ana, f.id, { origenId: c["110103"], fecha: "2026-06-03", formaPago: "02" }));
  assert.equal(r.monto, 500000n);
  assert.equal(sumar((await mes(6)).oficina), 500000n, "cuenta en el mes en que se paga");
  assert.equal((await leer((tx) => comprasPorPagar(tx))).length, 0);
  await assert.rejects(leer((tx) => pagarDesdePresupuesto(tx, empresa, ana, f.id, { origenId: c["110103"], fecha: "2026-06-03", formaPago: "02" })), /ya no está por pagar/);
});

test("desde el presupuesto no se paga lo que lleva retenciones ni desde una cuenta que no es de efectivo", conBase, async () => {
  const [ret] = await leer((tx) => tx`SELECT id FROM retenciones LIMIT 1`);
  const con = await compra([[c["610205"], 100000n]], { retenciones: [ret.id] });
  const sin = await compra([[c["610206"], 200000n]]);
  const lista = await leer((tx) => comprasPorPagar(tx));
  assert.equal(lista.find((x) => x.id === con.id).noDirecto, "lleva retenciones");
  assert.equal(lista.find((x) => x.id === con.id).categoria, "Honorarios profesionales", "sin categoría unida, el nombre de la cuenta");
  await assert.rejects(leer((tx) => pagarDesdePresupuesto(tx, empresa, ana, con.id, { origenId: c["110103"], fecha: "2026-06-03", formaPago: "02" })), /lleva retenciones/);
  await assert.rejects(leer((tx) => pagarDesdePresupuesto(tx, empresa, ana, sin.id, { origenId: c["610201"], fecha: "2026-06-03", formaPago: "02" })), /banco o la caja/);
  assert.equal((await leer((tx) => comprasPorPagar(tx))).length, 2, "nada cambió");
});

test("lo anotado en el banco o en un asiento cae en su categoría; lo revertido se cancela; los ingresos sueltos también entran", conBase, async () => {
  const asiento = (fecha, origen, lineas) => leer((tx) => insertarAsiento(tx, {
    empresaId: empresa, usuarioId: ana, fecha, concepto: "Prueba", origen, juntar: false,
    lineas: lineas.map(([cuentaId, debe, haber]) => ({ cuentaId, debe, haber })),
  }));
  await asiento("2026-07-05", "banco", [[c["620101"], 5000n, 0n], [c["110103"], 0n, 5000n]]);
  await asiento("2026-07-06", "manual", [[c["610204"], 7000n, 0n], [c["110101"], 0n, 7000n]]);
  const error = await asiento("2026-07-07", "manual", [[c["610202"], 9000n, 0n], [c["110103"], 0n, 9000n]]);
  await leer((tx) => revertirAsiento(tx, { empresaId: empresa, usuarioId: ana, asientoId: error.id, fecha: "2026-07-08", motivo: "Repetido" }));
  // Un gasto que no movió efectivo (depreciación) no es un pago.
  await asiento("2026-07-09", "manual", [[c["610212"], 3000n, 0n], [c["120106"], 0n, 3000n]]);
  await asiento("2026-07-10", "banco", [[c["110103"], 1200n, 0n], [c["420101"], 0n, 1200n]]);
  const m = await mes(7);
  assert.equal(m.oficina.get("Comisiones bancarias"), 5000n);
  assert.equal(m.oficina.get("Internet oficina"), 7000n);
  assert.equal(m.oficina.has("Electricidad oficina"), false, "revertido");
  assert.equal(sumar(m.oficina), 12000n);
  const ing = (await leer((tx) => ingresosDelAnio(tx, 2026)))[6];
  assert.equal(ing.otros, 1200n);
  assert.equal(totalIngresos(ing), 1200n);
});

test("el pago de un préstamo del negocio cuenta como deuda", conBase, async () => {
  const [{ id: deudaId }] = await leer((tx) => tx`INSERT INTO deudas_presupuesto (empresa_id, acreedor, tipo, de_negocio, balance_inicial, cuenta_prestamo_id, cuenta_interes_id)
    VALUES (${empresa}, 'Préstamo BHD', 'Financiamiento negocio', true, 1000, ${c["220101"]}, ${c["620102"]}) RETURNING id`);
  await leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "deuda", fecha: "2026-08-01", origenId: c["110103"], destinoId: "", monto: 10000n, interes: 1000n, deudaId }));
  const m = await mes(8);
  assert.equal(m.deuda, 10000n);
  assert.equal(m.socia, 0n);
});

test("el gasto de la aplicación se anota en su categoría", conBase, async () => {
  await leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "oficina", fecha: "2026-09-01", origenId: c["110103"], destinoId: "", monto: 4200n, categoria: CATEGORIA_APP }));
  assert.equal((await mes(9)).oficina.get(CATEGORIA_APP), 4200n);
  // Quitar una categoría la esconde, pero lo gastado se sigue viendo con su nombre.
  const nueva = "Capacitación";
  await leer((tx) => agregarCategoria(tx, empresa, "oficina", nueva, c["610208"]));
  await leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "oficina", fecha: "2026-09-02", origenId: c["110103"], destinoId: "", monto: 100n, categoria: nueva }));
  const { id } = (await categorias()).find((k) => k.nombre === nueva);
  await leer((tx) => quitarCategoria(tx, id));
  assert.equal((await mes(9)).oficina.get(nueva), 100n);
});

test("cada cuenta de efectivo con lo que dicen los libros y cómo va su conciliación", conBase, async () => {
  await leer((tx) => tx`INSERT INTO cuentas_bancarias (empresa_id, cuenta_id, banco, nombre, saldo_inicial, fecha_inicial, creado_por)
    VALUES (${empresa}, ${c["110103"]}, 'Popular', 'Corriente', 500, '2026-01-01', ${ana})`);
  const bancos = await leer((tx) => bancosDelPresupuesto(tx, "2026-09-01", "2026-09-30"));
  const corriente = bancos.find((b) => b.codigo === "110103");
  assert.equal(corriente.salidas, 4300n);
  assert.deepEqual([corriente.banco.saldo, corriente.banco.al, corriente.banco.pendientes, corriente.banco.cerrado], [50000n, null, 0, null]);
  assert.equal(bancos.find((b) => b.codigo === "110101").banco, null, "la caja no está en Bancos");
});
