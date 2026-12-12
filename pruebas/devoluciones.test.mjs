// Entrega 7b de los ajustes del 11-dic: la nota de crédito y la anulación revierten la factura en cuentas por cobrar, contabilidad y presupuesto.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, cliente, itbis, ingreso, caja, ventas, cxc, presupuesto, db;

const en = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${propia}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  const m = await import("../lib/empresas.ts");
  [ventas, cxc, presupuesto] = await Promise.all([import("../lib/ventas.ts"), import("../lib/cxc.ts"), import("../lib/presupuesto.ts")]);
  ({ db } = await import("../lib/db.ts"));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`dev-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => m.crearFirma(tx, { nombre: `Firma dev ${marca}`, rnc: null, usuarioId: ana }));
  const fd = new FormData(); fd.set("nombre", "Empire Dev SRL");
  propia = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(async (tx) => {
    [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    [{ id: ingreso }] = await tx`SELECT id FROM cuentas WHERE codigo LIKE '4101%' AND de_detalle ORDER BY codigo LIMIT 1`;
    [{ id: cliente }] = await tx`INSERT INTO clientes (empresa_id, nombre) VALUES (${propia}, 'Cliente Dev') RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31'), (${propia}, 'B04', 1, 100, 1, '2028-12-31')`;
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

const hoy = "2026-12-10";
const factura = () => en(async (tx) => {
  const id = await ventas.guardarBorradorFactura(tx, {
    empresaId: propia, usuarioId: ana, clienteId: cliente, tipo: "B02", fecha: hoy, vence: hoy, moneda: "DOP", tasa: 10000n, notas: null,
    lineas: [{ servicioId: null, descripcion: "Servicio", cantidad: 10000n, precio: 100000n, cuentaId: ingreso, impuestoIds: [itbis] }],
  });
  await ventas.emitir(tx, { empresaId: propia, usuarioId: ana, facturaId: id });
  return id;
});
const cobrar = (facturaId, monto) => en((tx) => ventas.registrarCobro(tx, {
  empresaId: propia, usuarioId: ana, clienteId: cliente, fecha: hoy, moneda: "DOP", tasa: 10000n, cuentaDestinoId: caja,
  formaPago: "efectivo", referencia: null, notas: null, recibido: monto, retenciones: [], aplicaciones: [{ facturaId, monto }],
}));
const nota = (facturaId, subtotal, devolverDesde) => en((tx) => ventas.emitirNotaCredito(tx, {
  empresaId: propia, usuarioId: ana, facturaId, fecha: hoy, subtotal, impuestoId: itbis, motivo: "Devolución", devolverDesde,
}));
const anular = (id) => en((tx) => ventas.anularFactura(tx, { empresaId: propia, usuarioId: ana, facturaId: id, motivo: "04" }));
const foto = () => en(async (tx) => {
  const [c] = await tx`SELECT COALESCE(sum(l.debe - l.haber), 0)::text AS n FROM lineas_asiento l JOIN asientos a ON a.id = l.asiento_id WHERE a.estado = 'contabilizado' AND l.cuenta_id = ${caja}`;
  const pendiente = (await cxc.pendientesAl(tx, hoy)).reduce((s, f) => s + f.saldo, 0n);
  const ingresos = (await presupuesto.ingresosDelAnio(tx, 2026))[11];
  return { caja: c.n, pendiente, ingresos: ingresos.generales + ingresos.servicios + ingresos.igualas };
});

test("sin pago: la nota rebaja lo pendiente y la anulación lo deja en cero, sin tocar el presupuesto", conBase, async () => {
  const id = await factura();
  const n = await nota(id, 50000n);
  assert.deepEqual(await foto(), { caja: "0", pendiente: 59000n, ingresos: 0n });
  await anular(n);
  await anular(id);
  assert.deepEqual(await foto(), { caja: "0", pendiente: 0n, ingresos: 0n });
});

test("ya pagada: la nota devuelve el dinero y revierte banco, cuentas por cobrar y presupuesto", conBase, async () => {
  const id = await factura();
  const recibo = await cobrar(id, 118000n);
  await assert.rejects(nota(id, 100000n), /elige de qué cuenta se devuelve/);
  const n = await nota(id, 100000n, caja);
  assert.deepEqual(await foto(), { caja: "0.00", pendiente: 0n, ingresos: 0n });
  await assert.rejects(en((tx) => ventas.anularCobro(tx, { empresaId: propia, usuarioId: ana, numero: recibo, motivo: "x" })), /ya se devolvió dinero/);
  await anular(n);
  assert.deepEqual(await foto(), { caja: "1180.00", pendiente: 0n, ingresos: 118000n });
  const [b] = await en((tx) => tx`SELECT count(*)::int AS n FROM bitacora WHERE accion = 'comprobante_anulado'`);
  assert.ok(b.n >= 1, "queda quién anuló");
});

test("con abono: solo se devuelve lo que pasa de lo pendiente", conBase, async () => {
  const antes = await foto();
  const id = await factura();
  await cobrar(id, 50000n);
  await nota(id, 100000n, caja);
  const despues = await foto();
  assert.equal(despues.pendiente, antes.pendiente);
  assert.equal(despues.ingresos, antes.ingresos);
  assert.equal(Number(despues.caja), Number(antes.caja));
  const estado = await en((tx) => cxc.estadoCuenta(tx, propia, cliente, "DOP", "2026-12-01", "2026-12-31"));
  assert.ok(estado.movimientos.some((m) => m.tipo === "devolucion" && m.cargo === 50000n));
});
