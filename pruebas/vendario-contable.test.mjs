// Integración con Vendario, parte 2: de cada evento al asiento (cuadra al centavo, cuentas mapeadas por el contable) y a los documentos del
// 606/607/608 e IT-1. Venta con NCF y cobro, venta sin comprobante, anulación enlazada, devolución con nota, gasto con pago, cierre de caja,
// cuenta sin mapear (pendiente y reproceso), cliente no aceptado y cliente con solo el servicio de ITBIS (sin asiento).
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { centavos, impuestos, leerEntry, leerNcf, mapearLineas, Pendiente, tasaDe, tipoGasto } from "../lib/vendario-contable.ts";
import { verificar } from "../lib/vendario-firma.ts";
import { leerSobre } from "../lib/vendario-sobre.ts";

process.env.E2V_SECRET = "clave-de-prueba-e2v";
process.env.VENDARIO_URL = "https://vendario.prueba/functions/v1";

// ───── Puras ─────
const ENTRY_VENTA = [{ account: "CAJA", debit: "1180.00", credit: "0.00" }, { account: "VENTAS", debit: "0.00", credit: "1000.00" },
  { account: "ITBIS_POR_PAGAR", debit: "0.00", credit: "180.00" }, { account: "COSTO_VENTAS", debit: "640.00", credit: "0.00" },
  { account: "INVENTARIO", debit: "0.00", credit: "640.00" }];

test("el asiento del evento cuadra al centavo o queda pendiente", () => {
  assert.equal(leerEntry(ENTRY_VENTA).length, 5);
  assert.throws(() => leerEntry([{ account: "CAJA", debit: "1180.00", credit: "0" }, { account: "VENTAS", debit: "0", credit: "1179.99" }]), /no cuadra/);
  assert.throws(() => leerEntry(null), Pendiente);
  assert.throws(() => mapearLineas(leerEntry(ENTRY_VENTA), new Map([["CAJA", "x"]])), /Cuenta sin mapear: VENTAS, ITBIS_POR_PAGAR, COSTO_VENTAS, INVENTARIO/);
});

test("impuestos por tasa, NCF, tipo de gasto y montos sin decimales flotantes", () => {
  const i = impuestos({ subtotal: "1000.00", discount: "0.00", taxes: [{ code: "ITBIS18", rate: "18.00", base: "1000.00", tax: "180.00" }], total: "1180.00" });
  assert.deepEqual([i.subtotal, i.total, i.tasas.length], [100000n, 118000n, 1]);
  // Parte exenta: lo que no está en ninguna tasa.
  const m = impuestos({ subtotal: "1500.00", taxes: [{ rate: "18.00", base: "1000.00", tax: "180.00" }], total: "1680.00" });
  assert.deepEqual(m.tasas.map((t) => [t.tasa, t.base]), [["18", 100000n], ["0", 50000n]]);
  // Gasto: tasa sin indicar, se deduce de base e impuesto.
  assert.equal(tasaDe({ tasa: null, base: 50000n, itbis: 9000n }), 18);
  assert.throws(() => impuestos({ subtotal: "100.00", taxes: [], total: "118.00" }), /no es subtotal/);
  assert.deepEqual(leerNcf("b0100000045"), { ncf: "B0100000045", tipo: "B01" });
  assert.deepEqual(leerNcf("E310000000001"), { ncf: "E310000000001", tipo: "E31" });
  assert.equal(leerNcf("B01"), null);
  assert.equal(tipoGasto({ category: { dgii_606_type: "2" } }, "expense.posted"), "02");
  assert.equal(tipoGasto({}, "purchase.received"), "09");
  assert.equal(centavos("0.10") + centavos("0.20"), 30n);
});

// ───── Con la base ─────
const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let v, r, firma, ana, antes;
const ORG = `org-c-${marca}`, ORG2 = `org-i-${marca}`;
const RNC = "1" + String(marca).slice(-8), RNC2 = "2" + String(marca).slice(-8);
let seq = 0;
const sobre = (org, rnc, type, data, conSeq = true) => ({ version: "1.0", id: randomUUID(), type, created_at: new Date().toISOString(), org: { vendario_id: org, rnc }, seq: conSeq ? ++seq : null, data });
const recibir = async (s) => {
  const cuerpo = JSON.stringify(s);
  await v.guardarMensaje(leerSobre(cuerpo).sobre, cuerpo);
  await v.procesarMensaje(s.id);
  if (s.type === "accounting.event") return r.contabilizarEvento(s.id);
};
const alta = (org, rnc, servicios) => sobre(org, rnc, "client.enroll", {
  services: servicios, start_date: "2026-10-01", history: { from: "2026-10-01", to: "2026-11-13" },
  company: { rnc, legal_name: `FERRETERIA ${org}`, trade_name: "Ferretería" }, contact: { name: "Dueño" },
  authorization: { by_name: "Dueño", at: "2026-11-13T14:00:00Z", text_version: "2026-11-13" },
}, false);
const venta = (org, rnc, ncf, pagos, extra = {}) => sobre(org, rnc, "accounting.event", {
  event_type: "sale.posted", source: { kind: "sale", id: randomUUID(), number: `V-${++seq}` }, reverses: null, historical: false, date: "2026-11-10",
  occurred_at: "2026-11-10T14:05:20Z", fiscal: { ncf, ncf_type: ncf?.slice(1, 3) ?? null, modified_ncf: null },
  party: ncf?.startsWith("B01") ? { kind: "customer", doc_type: "RNC", doc: "101234567", name: "Constructora X" } : null,
  amounts: { subtotal: "1000.00", discount: "0.00", taxes: [{ code: "ITBIS18", rate: "18.00", base: "1000.00", tax: "180.00" }], total: "1180.00" },
  payments: pagos, cost_of_sales: "640.00", entry: ENTRY_VENTA.map((l) => (l.account === "CAJA" && pagos[0]?.kind === "credit" ? { ...l, account: "CXC_CLIENTES" } : { ...l })), ...extra,
});
const empresaDe = async (org) => (await sql`SELECT empresa_id, id FROM vendario_clientes WHERE org_id = ${org}`)[0];
const ver = async (empresaId, fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.empresa_id', ${empresaId}, true)`; return fn(tx); });
const cuadra = async (empresaId, asientoId) => {
  const [a] = await ver(empresaId, (tx) => tx`SELECT sum(debe)::text AS d, sum(haber)::text AS h FROM lineas_asiento WHERE asiento_id = ${asientoId}`);
  assert.equal(a.d, a.h, "el asiento cuadra");
  return a.d;
};
const evento = async (id) => (await sql`SELECT * FROM vendario_eventos WHERE id = ${id}`)[0];

before(async () => {
  if (!sql) return;
  // Solo una firma recibe Vendario: las dos pruebas de Vendario se turnan con un candado de la base (se suelta al cerrar).
  await sql`SELECT pg_advisory_lock(57057)`;
  v = await import("../lib/vendario.ts");
  r = await import("../lib/vendario-registro.ts");
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-vc-${marca}@x.do`}, 'Ana Contable', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma Vendario C ${marca}`}) RETURNING id`;
  await sql`SELECT crear_perfiles_firma(${firma})`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true)`;
  antes = (await sql`SELECT id FROM firmas WHERE recibe_vendario`)[0]?.id ?? null;
  await v.marcarFirmaReceptora(firma, true);
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM vendario_mensajes WHERE org_id IN (${ORG}, ${ORG2})`;
    await sql`DELETE FROM vendario_clientes WHERE org_id IN (${ORG}, ${ORG2})`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`UPDATE firmas SET recibe_vendario = false WHERE id = ${firma}`;
    if (antes) await sql`UPDATE firmas SET recibe_vendario = true WHERE id = ${antes}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await globalThis._sql?.end();
  }
});

let empresa, cliente;
test("cliente no aceptado: el evento queda pendiente; al aceptar y mapear se contabiliza", conBase, async () => {
  await recibir(alta(ORG, RNC, ["registro_contable", "itbis_606_607_608"]));
  const temprana = venta(ORG, RNC, "B0100000045", [{ kind: "cash", amount: "1180.00", reference: null }]);
  assert.equal((await recibir(temprana)).motivo, "Servicio no aceptado todavía");
  const c = await empresaDe(ORG);
  empresa = await v.aceptar({ firmaId: firma, clienteId: c.id, usuarioId: ana, responsableId: ana, empresaId: null });
  // A un cliente ya no se le hacen asientos (Prioridad 1.3; lo cubre la prueba «solo el servicio de ITBIS»). Los asientos del «entry» quedan
  // para una de las empresas de la dueña que use Vendario: esta se pasa a Contabilidad.
  await sql`UPDATE empresas SET contabilidad_propia = true WHERE id = ${empresa}`;
  cliente = c.id;
  // Sin mapeo: pendiente con las cuentas que faltan.
  assert.match((await r.contabilizarEvento(temprana.id)).motivo, /Cuenta sin mapear/);
  // El contable confirma las sugeridas (y elige el gasto y el faltante de caja).
  const { cuentas } = await r.mapeoDe(empresa);
  const id = (codigo) => cuentas.find((x) => x.codigo === codigo).id;
  await r.guardarMapeo(empresa, ana, [["CAJA", id("110101")], ["BANCO", id("110103")], ["CXC_CLIENTES", id("110201")], ["VENTAS", id("410102")],
    ["DEVOLUCIONES_VENTAS", id("410103")], ["ITBIS_POR_PAGAR", id("210201")], ["ITBIS_ADELANTADO", id("110401")], ["COSTO_VENTAS", id("510101")],
    ["INVENTARIO", id("110301")], ["CXP_SUPLIDORES", id("210101")], ["GASTO:Luz", id("610202")], ["FALTANTE_CAJA", id("610214")]]);
  assert.equal(await r.contabilizarPendientes({ clienteId: cliente }), 1);
  const x = await evento(temprana.id);
  assert.equal(x.estado, "contabilizado");
  assert.equal(await cuadra(empresa, x.asiento_id), "1820.00");
  const [f] = await ver(empresa, (tx) => tx`SELECT estado, ncf, total::text, asiento_id, vendario_evento_id FROM facturas WHERE id = ${x.factura_id}`);
  assert.deepEqual([f.estado, f.ncf, f.total, f.asiento_id, f.vendario_evento_id], ["emitida", "B0100000045", "1180.00", x.asiento_id, temprana.id]);
  const [co] = await ver(empresa, (tx) => tx`SELECT forma_pago, recibido::text FROM cobros WHERE id = ${x.cobro_id}`);
  assert.deepEqual([co.forma_pago, co.recibido], ["efectivo", "1180.00"]);
});

test("venta sin comprobante: va a ventas sin comprobante (IT-1), con su asiento", conBase, async () => {
  const s = venta(ORG, RNC, null, [{ kind: "card", amount: "1180.00", reference: "1234" }]);
  s.data.entry[0].account = "BANCO";
  await recibir(s);
  const x = await evento(s.id);
  assert.equal(x.estado, "contabilizado");
  const [vs] = await ver(empresa, (tx) => tx`SELECT subtotal::text, gravado, formas FROM ventas_sin_comprobante WHERE id = ${x.venta_sin_comprobante_id}`);
  assert.deepEqual([vs.subtotal, vs.gravado, vs.formas], ["1000.00", { 18: "1000.00" }, { tarjeta: "1180.00" }]);
  await cuadra(empresa, x.asiento_id);
});

test("anulación con reverses: factura anulada y asiento inverso enlazado al original", conBase, async () => {
  const s = venta(ORG, RNC, "B0100000046", [{ kind: "credit", amount: "1180.00", reference: null }]);
  await recibir(s);
  const o = await evento(s.id);
  const inverso = ENTRY_VENTA.map((l) => ({ account: l.account === "CAJA" ? "CXC_CLIENTES" : l.account, debit: l.credit, credit: l.debit }));
  const an = sobre(ORG, RNC, "accounting.event", { ...s.data, event_type: "sale.voided", reverses: s.id, entry: inverso, void_reason: "Error" });
  await recibir(an);
  const x = await evento(an.id);
  assert.equal(x.estado, "contabilizado");
  const [f] = await ver(empresa, (tx) => tx`SELECT anulada FROM facturas WHERE id = ${o.factura_id}`);
  assert.equal(f.anulada, true);
  const [a] = await ver(empresa, (tx) => tx`SELECT revierte_a FROM asientos WHERE id = ${x.asiento_id}`);
  assert.equal(a.revierte_a, o.asiento_id);
  await cuadra(empresa, x.asiento_id);
});

test("devolución con nota de crédito B04 sobre la factura que modifica", conBase, async () => {
  const s = sobre(ORG, RNC, "accounting.event", {
    event_type: "sale.returned", date: "2026-11-11", occurred_at: "2026-11-11T10:00:00Z",
    fiscal: { ncf: "B0400000003", ncf_type: "04", modified_ncf: "B0100000045" },
    party: { kind: "customer", doc_type: "RNC", doc: "101234567", name: "Constructora X" },
    amounts: { subtotal: "100.00", discount: "0.00", taxes: [{ code: "ITBIS18", rate: "18.00", base: "100.00", tax: "18.00" }], total: "118.00" },
    entry: [{ account: "DEVOLUCIONES_VENTAS", debit: "100.00", credit: "0" }, { account: "ITBIS_POR_PAGAR", debit: "18.00", credit: "0" },
      { account: "CAJA", debit: "0", credit: "118.00" }, { account: "INVENTARIO", debit: "64.00", credit: "0" }, { account: "COSTO_VENTAS", debit: "0", credit: "64.00" }],
  });
  await recibir(s);
  const x = await evento(s.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  const [n] = await ver(empresa, (tx) => tx`SELECT n.tipo_ncf, n.ncf, o.ncf AS modifica FROM facturas n JOIN facturas o ON o.id = n.factura_origen_id WHERE n.id = ${x.factura_id}`);
  assert.deepEqual([n.tipo_ncf, n.ncf, n.modifica], ["B04", "B0400000003", "B0100000045"]);
});

test("gasto con NCF: compra para el 606 con su tipo de gasto y su pago", conBase, async () => {
  const s = sobre(ORG, RNC, "accounting.event", {
    event_type: "expense.posted", source: { kind: "expense", id: randomUUID(), number: "G-1" }, date: "2026-11-12", description: "Luz de octubre",
    category: { name: "Luz", dgii_606_type: "02" }, fiscal: { ncf: "B0100000099", ncf_type: "01", modified_ncf: null },
    party: { kind: "supplier", doc_type: "RNC", doc: "101820217", name: "EDESUR" },
    amounts: { subtotal: "500.00", discount: "0.00", taxes: [{ code: "ITBIS", rate: null, base: "500.00", tax: "90.00" }], total: "590.00" },
    payments: [{ kind: "transfer", amount: "590.00" }],
    entry: [{ account: "GASTO:Luz", debit: "500.00", credit: "0" }, { account: "ITBIS_ADELANTADO", debit: "90.00", credit: "0" }, { account: "BANCO", debit: "0", credit: "590.00" }],
  });
  await recibir(s);
  const x = await evento(s.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  const [c] = await ver(empresa, (tx) => tx`SELECT estado, tipo_gasto, itbis::text, total::text FROM compras WHERE id = ${x.compra_id}`);
  assert.deepEqual([c.estado, c.tipo_gasto, c.itbis, c.total], ["registrada", "02", "90.00", "590.00"]);
  const [p] = await ver(empresa, (tx) => tx`SELECT forma_pago, pagado::text FROM pagos WHERE id = ${x.pago_id}`);
  assert.deepEqual([p.forma_pago, p.pagado], ["02", "590.00"]);
  await cuadra(empresa, x.asiento_id);
});

test("cierre de caja con faltante: solo asiento", conBase, async () => {
  const s = sobre(ORG, RNC, "accounting.event", { event_type: "cash.closed", date: "2026-11-12", amounts: { subtotal: "10.00", taxes: [], total: "10.00" },
    entry: [{ account: "FALTANTE_CAJA", debit: "10.00", credit: "0.00" }, { account: "CAJA", debit: "0.00", credit: "10.00" }] });
  await recibir(s);
  const x = await evento(s.id);
  assert.equal(x.estado, "contabilizado");
  assert.equal(await cuadra(empresa, x.asiento_id), "10.00");
  assert.equal(x.factura_id, null);
});

test("cuenta nueva sin mapear: queda pendiente con el motivo, sin descartarse", conBase, async () => {
  const s = sobre(ORG, RNC, "accounting.event", { event_type: "inventory.adjusted", date: "2026-11-12", amounts: { subtotal: "50.00", taxes: [], total: "50.00" },
    entry: [{ account: "AJUSTE_INVENTARIO", debit: "50.00", credit: "0" }, { account: "INVENTARIO", debit: "0", credit: "50.00" }] });
  const res = await recibir(s);
  assert.deepEqual(res, { estado: "pendiente", motivo: "Cuenta sin mapear: AJUSTE_INVENTARIO" });
  assert.equal((await evento(s.id)).estado, "pendiente");
});

test("cliente con solo el servicio de ITBIS: factura y cobro para el 607, sin asiento", conBase, async () => {
  await recibir(alta(ORG2, RNC2, ["itbis_606_607_608"]));
  const c = await empresaDe(ORG2);
  const e2 = await v.aceptar({ firmaId: firma, clienteId: c.id, usuarioId: ana, responsableId: ana, empresaId: null });
  const s = venta(ORG2, RNC2, "B0200000001", [{ kind: "cash", amount: "1180.00", reference: null }]);
  await recibir(s);
  const x = await evento(s.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  assert.equal(x.asiento_id, null);
  const [f] = await ver(e2, (tx) => tx`SELECT estado, ncf, asiento_id FROM facturas WHERE id = ${x.factura_id}`);
  assert.deepEqual([f.estado, f.ncf, f.asiento_id], ["emitida", "B0200000001", null]);
});

// ───── Anulación de compra (purchase.voided) ─────
const ENTRY_COMPRA = [{ account: "INVENTARIO", debit: "200.00", credit: "0" }, { account: "ITBIS_ADELANTADO", debit: "36.00", credit: "0" },
  { account: "CXP_SUPLIDORES", debit: "0", credit: "236.00" }];
const compraV = (ncf, numero) => sobre(ORG, RNC, "accounting.event", {
  event_type: "purchase.received", source: { kind: "purchase", id: randomUUID(), number: numero }, date: "2026-11-15",
  fiscal: { ncf, ncf_type: ncf?.slice(1, 3) ?? null, modified_ncf: null }, party: { kind: "supplier", doc_type: "RNC", doc: "101820217", name: "Suplidor X" },
  amounts: { subtotal: "200.00", discount: "0.00", taxes: [{ code: "ITBIS18", rate: "18.00", base: "200.00", tax: "36.00" }], total: "236.00" },
  entry: ENTRY_COMPRA,
});
const anulaDe = (s) => sobre(ORG, RNC, "accounting.event", { ...s.data, event_type: "purchase.voided", reverses: s.id, date: "2026-11-16",
  void_reason: "Se recibió dos veces", entry: ENTRY_COMPRA.map((l) => ({ account: l.account, debit: l.credit, credit: l.debit })) });
const compraDe = async (id) => (await ver(empresa, (tx) => tx`SELECT anulada, anulada_por, anulada_en, motivo_anulacion, motivo_608 FROM compras WHERE id = ${id}`))[0];
const asientosDe = async () => (await ver(empresa, (tx) => tx`SELECT count(*)::int AS n FROM asientos`))[0].n;

test("anular compra con NCF: sale del 606, asiento inverso enlazado y el evento repetido no hace nada", conBase, async () => {
  const s = compraV("B0100000501", "C-1");
  await recibir(s);
  const o = await evento(s.id);
  const an = anulaDe(s);
  await recibir(an);
  const x = await evento(an.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  assert.equal(x.compra_id, o.compra_id);
  const c = await compraDe(o.compra_id);
  assert.deepEqual([c.anulada, c.motivo_anulacion, c.motivo_608, c.anulada_por, c.anulada_en !== null], [true, "Se recibió dos veces", null, ana, true]);
  const [a] = await ver(empresa, (tx) => tx`SELECT revierte_a FROM asientos WHERE id = ${x.asiento_id}`);
  assert.equal(a.revierte_a, o.asiento_id);
  // El mismo mensaje otra vez, y otra anulación con distinto id: ningún asiento nuevo.
  const n = await asientosDe();
  await recibir(an);
  const otra = anulaDe(s);
  assert.match((await recibir(otra)).motivo, /ya se anuló/);
  assert.equal(await asientosDe(), n);
});

test("anular compra sin NCF: solo asiento, con nota", conBase, async () => {
  const s = compraV(null, "C-2");
  await recibir(s);
  const an = anulaDe(s);
  await recibir(an);
  const x = await evento(an.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  assert.match(x.motivo, /no tenía NCF/);
  assert.equal(x.compra_id, null);
  await cuadra(empresa, x.asiento_id);
});

test("anular compra con pagos o con el período cerrado: no se toca nada y queda pendiente", conBase, async () => {
  const s = compraV("B0100000502", "C-3");
  await recibir(s);
  const o = await evento(s.id);
  const pagoEv = sobre(ORG, RNC, "accounting.event", { event_type: "payable.paid", source: { kind: "purchase", number: "C-3" }, date: "2026-11-15",
    payments: [{ kind: "cash", amount: "236.00" }], entry: [{ account: "CXP_SUPLIDORES", debit: "236.00", credit: "0" }, { account: "CAJA", debit: "0", credit: "236.00" }] });
  await recibir(pagoEv);
  const n = await asientosDe();
  const an = anulaDe(s);
  assert.match((await recibir(an)).motivo, /tiene pagos/);
  assert.equal((await compraDe(o.compra_id)).anulada, false);
  assert.equal(await asientosDe(), n);

  const s2 = compraV("B0100000503", "C-4");
  await recibir(s2);
  await sql`UPDATE empresas SET fecha_bloqueo = '2026-11-15' WHERE id = ${empresa}`;
  try {
    const an2 = anulaDe(s2);
    assert.match((await recibir(an2)).motivo, /período está cerrado/);
    assert.equal((await compraDe((await evento(s2.id)).compra_id)).anulada, false);
  } finally {
    await sql`UPDATE empresas SET fecha_bloqueo = NULL WHERE id = ${empresa}`;
  }
});

test("la anulación llega antes de contabilizar la compra: espera y después se aplica", conBase, async () => {
  const s = compraV("B0100000504", "C-5");
  const an = anulaDe(s);
  assert.match((await recibir(an)).motivo, /Falta el evento original/);
  await recibir(s);
  assert.equal((await r.contabilizarEvento(an.id)).estado, "contabilizado");
  assert.equal((await compraDe((await evento(s.id)).compra_id)).anulada, true);
});

test("comprobante propio: se pide el tipo de anulación del 608, como en la anulación manual", conBase, async () => {
  const s = compraV("B1100000001", "C-6");
  s.data.party = { kind: "supplier", doc_type: "CEDULA", doc: "00112345678", name: "Informal" };
  await recibir(s);
  const o = await evento(s.id);
  assert.equal(o.estado, "contabilizado", o.motivo);
  const an = anulaDe(s);
  assert.match((await recibir(an)).motivo, /608/);
  assert.equal((await r.contabilizarEvento(an.id, { motivo608: "04" })).estado, "contabilizado");
  const c = await compraDe(o.compra_id);
  assert.deepEqual([c.anulada, c.motivo_608], [true, "04"]);
});

test("anulación que antes quedó solo como asiento: la migración la reabre y anula la compra sin repetir el asiento", conBase, async () => {
  const s = compraV("B0100000505", "C-7");
  await recibir(s);
  const an = anulaDe(s);
  await recibir(an);
  const previo = await evento(an.id);
  // Como lo dejaba la versión anterior: evento registrado, con su asiento, pero sin tocar la compra.
  const viejo = compraV("B0100000506", "C-8");
  await recibir(viejo);
  const anVieja = anulaDe(viejo);
  await recibir({ ...anVieja, data: { ...anVieja.data, event_type: "inventory.adjusted" } });
  await sql`UPDATE vendario_eventos SET tipo = 'purchase.voided' WHERE id = ${anVieja.id}`;
  const antesDe = await evento(anVieja.id);
  assert.deepEqual([antesDe.estado, antesDe.compra_id, antesDe.asiento_id !== null], ["contabilizado", null, true]);
  const n = await asientosDe();
  await sql.unsafe(readFileSync(new URL("../migraciones/133_vendario_compras_anuladas.sql", import.meta.url), "utf8"));
  assert.equal((await evento(anVieja.id)).estado, "pendiente");
  assert.equal((await evento(previo.id)).estado, "contabilizado", "las ya anuladas no se tocan");
  assert.equal((await r.contabilizarEvento(anVieja.id)).estado, "contabilizado");
  const x = await evento(anVieja.id);
  assert.equal(x.asiento_id, antesDe.asiento_id);
  assert.equal(await asientosDe(), n);
  assert.equal((await compraDe((await evento(viejo.id)).compra_id)).anulada, true);
});

// ───── Corrección de compra (purchase.corrected) ─────
// Cada corrección trae los importes completos nuevos y, en «entry», solo el ajuste respecto a lo anterior.
const corrige = (s, sub, entry, razon = "Costo mal digitado") => {
  const base = Number(sub), itbis = Math.round(base * 18) / 100;
  return sobre(ORG, RNC, "accounting.event", { ...s.data, event_type: "purchase.corrected", reverses: s.id, date: "2026-11-17", correction_reason: razon,
    amounts: { subtotal: base.toFixed(2), discount: "0.00", taxes: [{ code: "ITBIS18", rate: "18.00", base: base.toFixed(2), tax: itbis.toFixed(2) }], total: (base + itbis).toFixed(2) },
    previous_amounts: { subtotal: "200.00", tax_total: "36.00", total: "236.00" }, cost_correction: { old_cost: "200.00", new_cost: base.toFixed(2) }, returns: [], entry });
};
const SUBE = [{ account: "INVENTARIO", debit: "100.00", credit: "0" }, { account: "ITBIS_ADELANTADO", debit: "18.00", credit: "0" }, { account: "CXP_SUPLIDORES", debit: "0", credit: "118.00" }];
const BAJA = [{ account: "INVENTARIO", debit: "0", credit: "50.00" }, { account: "ITBIS_ADELANTADO", debit: "0", credit: "9.00" }, { account: "CXP_SUPLIDORES", debit: "59.00", credit: "0" }];
const importesDe = async (id) => {
  const [c] = await ver(empresa, (tx) => tx`SELECT subtotal::text, itbis::text, total::text FROM compras WHERE id = ${id}`);
  const [l] = await ver(empresa, (tx) => tx`SELECT count(*)::int AS n, sum(subtotal)::text AS sub, sum(itbis)::text AS itbis FROM lineas_compra WHERE compra_id = ${id}`);
  const [t] = await ver(empresa, (tx) => tx`SELECT count(*)::int AS n, sum(monto)::text AS monto FROM impuestos_linea_compra WHERE compra_id = ${id}`);
  return { compra: [c.subtotal, c.itbis, c.total], lineas: [l.n, l.sub, l.itbis], impuestos: [t.n, t.monto] };
};

test("corregir compra con NCF: la compra toma los importes nuevos, el ajuste se registra tal cual y el evento repetido no hace nada", conBase, async () => {
  const s = compraV("B0100000601", "K-1");
  await recibir(s);
  const o = await evento(s.id);
  const co = corrige(s, "300.00", SUBE);
  await recibir(co);
  const x = await evento(co.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  assert.equal(x.compra_id, o.compra_id);
  assert.deepEqual(await importesDe(o.compra_id), { compra: ["300.00", "54.00", "354.00"], lineas: [1, "300.00", "54.00"], impuestos: [1, "54.00"] });
  assert.equal((await compraDe(o.compra_id)).anulada, false);
  // El asiento es el ajuste (100 + 18 = 118 al debe), no el inverso, y no se enlaza como reversión.
  assert.equal(await cuadra(empresa, x.asiento_id), "118.00");
  const [a] = await ver(empresa, (tx) => tx`SELECT revierte_a, concepto FROM asientos WHERE id = ${x.asiento_id}`);
  assert.equal(a.revierte_a, null);
  assert.match(a.concepto, /Corrección de compra/);
  const n = await asientosDe();
  await recibir(co);
  assert.equal(await asientosDe(), n);
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["300.00", "54.00", "354.00"]);
  // La protección de la base sigue: fuera de una corrección, una compra registrada no se modifica.
  await assert.rejects(ver(empresa, (tx) => tx`UPDATE compras SET total = 1, subtotal = 1, itbis = 0 WHERE id = ${o.compra_id}`), /no se modifica/);
  await assert.rejects(ver(empresa, (tx) => tx`DELETE FROM lineas_compra WHERE compra_id = ${o.compra_id}`), /no se modifican/);
});

test("corregir compra sin NCF: solo asiento, con nota", conBase, async () => {
  const s = compraV(null, "K-2");
  await recibir(s);
  const co = corrige(s, "300.00", SUBE);
  await recibir(co);
  const x = await evento(co.id);
  assert.equal(x.estado, "contabilizado", x.motivo);
  assert.match(x.motivo, /no tenía NCF/);
  assert.equal(x.compra_id, null);
  assert.equal(await cuadra(empresa, x.asiento_id), "118.00");
});

test("corregir compra con pagos o con el período cerrado: no se toca nada y queda pendiente", conBase, async () => {
  const s = compraV("B0100000602", "K-3");
  await recibir(s);
  const o = await evento(s.id);
  await recibir(sobre(ORG, RNC, "accounting.event", { event_type: "payable.paid", source: { kind: "purchase", number: "K-3" }, date: "2026-11-15",
    payments: [{ kind: "cash", amount: "236.00" }], entry: [{ account: "CXP_SUPLIDORES", debit: "236.00", credit: "0" }, { account: "CAJA", debit: "0", credit: "236.00" }] }));
  const n = await asientosDe();
  const co = corrige(s, "300.00", SUBE);
  const res = await recibir(co);
  assert.equal(res.estado, "pendiente");
  assert.match(res.motivo, /tiene pagos/);
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["200.00", "36.00", "236.00"]);
  assert.equal(await asientosDe(), n);

  const s2 = compraV("B0100000603", "K-4");
  await recibir(s2);
  await sql`UPDATE empresas SET fecha_bloqueo = '2026-11-15' WHERE id = ${empresa}`;
  try {
    const res2 = await recibir(corrige(s2, "300.00", SUBE));
    assert.match(res2.motivo, /período está cerrado/);
    assert.deepEqual((await importesDe((await evento(s2.id)).compra_id)).compra, ["200.00", "36.00", "236.00"]);
  } finally {
    await sql`UPDATE empresas SET fecha_bloqueo = NULL WHERE id = ${empresa}`;
  }
});

test("dos correcciones seguidas: cada una deja sus importes y la compra termina con los de la última", conBase, async () => {
  const s = compraV("B0100000604", "K-5");
  await recibir(s);
  const o = await evento(s.id);
  const c1 = corrige(s, "300.00", SUBE);
  const c2 = corrige(s, "250.00", BAJA, "Se bajó el costo");
  c2.data.previous_amounts = { subtotal: "300.00", tax_total: "54.00", total: "354.00" };
  assert.equal((await recibir(c1)).estado, "contabilizado");
  assert.equal((await recibir(c2)).estado, "contabilizado");
  assert.deepEqual(await importesDe(o.compra_id), { compra: ["250.00", "45.00", "295.00"], lineas: [1, "250.00", "45.00"], impuestos: [1, "45.00"] });
  assert.equal(await cuadra(empresa, (await evento(c2.id)).asiento_id), "59.00");
  assert.equal((await evento(c2.id)).motivo, null, "los importes anteriores coinciden: sin nota");
});

test("las correcciones se aplican en orden: la segunda espera a la primera", conBase, async () => {
  const s = compraV("B0100000605", "K-6");
  await recibir(s);
  const o = await evento(s.id);
  const c1 = corrige(s, "300.00", SUBE);
  const c2 = corrige(s, "250.00", BAJA);
  // Las dos llegan antes de que se registre nada de la primera: se guardan sin aplicar.
  await recibir({ ...c1, data: { ...c1.data, event_type: "inventory.adjusted" } }).catch(() => null);
  await sql`UPDATE vendario_eventos SET tipo = 'purchase.corrected', estado = 'pendiente', asiento_id = NULL, motivo = NULL WHERE id = ${c1.id}`;
  const res = await recibir(c2);
  assert.match(res.motivo, /corrección anterior/);
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["200.00", "36.00", "236.00"]);
  assert.equal(await r.contabilizarPendientes({ clienteId: cliente }) >= 2, true);
  assert.equal((await evento(c1.id)).estado, "contabilizado");
  assert.equal((await evento(c2.id)).estado, "contabilizado");
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["250.00", "45.00", "295.00"]);
});

test("una corrección vieja que llega tarde deja solo su asiento y no devuelve la compra a importes anteriores", conBase, async () => {
  const s = compraV("B0100000606", "K-7");
  await recibir(s);
  const o = await evento(s.id);
  const c1 = corrige(s, "300.00", SUBE);
  const c2 = corrige(s, "250.00", BAJA);
  assert.equal((await recibir(c2)).estado, "contabilizado");
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["250.00", "45.00", "295.00"]);
  assert.equal((await recibir(c1)).estado, "contabilizado");
  assert.match((await evento(c1.id)).motivo, /corrección más nueva/);
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["250.00", "45.00", "295.00"]);
});

test("la corrección llega antes de contabilizar la compra: espera y después se aplica", conBase, async () => {
  const s = compraV("B0100000607", "K-8");
  const co = corrige(s, "300.00", SUBE);
  assert.match((await recibir(co)).motivo, /Falta el evento de la compra que se corrige/);
  await recibir(s);
  assert.equal((await r.contabilizarEvento(co.id)).estado, "contabilizado");
  assert.deepEqual((await importesDe((await evento(s.id)).compra_id)).compra, ["300.00", "54.00", "354.00"]);
});

test("corrección que antes quedó solo como asiento: la migración la reabre y corrige la compra sin repetir el asiento", conBase, async () => {
  const s = compraV("B0100000608", "K-9");
  await recibir(s);
  const o = await evento(s.id);
  const co = corrige(s, "300.00", SUBE);
  // Como lo dejaba la versión anterior: evento registrado, con su asiento, pero sin tocar la compra.
  await recibir({ ...co, data: { ...co.data, event_type: "inventory.adjusted" } });
  await sql`UPDATE vendario_eventos SET tipo = 'purchase.corrected' WHERE id = ${co.id}`;
  const antes = await evento(co.id);
  assert.deepEqual([antes.estado, antes.compra_id, antes.asiento_id !== null], ["contabilizado", null, true]);
  const n = await asientosDe();
  await sql.unsafe(readFileSync(new URL("../migraciones/134_vendario_compras_corregidas.sql", import.meta.url), "utf8"));
  assert.equal((await evento(co.id)).estado, "pendiente");
  assert.equal((await r.contabilizarEvento(co.id)).estado, "contabilizado");
  assert.equal((await evento(co.id)).asiento_id, antes.asiento_id);
  assert.equal(await asientosDe(), n);
  assert.deepEqual((await importesDe(o.compra_id)).compra, ["300.00", "54.00", "354.00"]);
});

// ───── Parte 3: cuadre con Vendario (acuerdo, sección 10) ─────
test("cuadre: por tipo, por cuenta y evento por evento; lo que falta y lo que sobra", async () => {
  const { comparar, leerLedger } = await import("../lib/vendario-cuadre.ts");
  const a = { id: "11111111-1111-1111-1111-111111111111", tipo: "sale.posted", total: "1180.00", entry: ENTRY_VENTA };
  const l = leerLedger({ org_rnc: "1", from: "2026-11-01", to: "2026-11-30", by_event: { "sale.posted": { count: 1, total: "1180.00" } },
    by_account: { CAJA: { debit: "1180.00", credit: "0.00" }, VENTAS: { debit: "0.00", credit: "1000.00" }, ITBIS_POR_PAGAR: { debit: "0.00", credit: "180.00" },
      COSTO_VENTAS: { debit: "640.00", credit: "0.00" }, INVENTARIO: { debit: "0.00", credit: "640.00" } }, ids: [a.id.toUpperCase()] });
  assert.equal(comparar(l, [a]).cuadra, true);
  // Vendario tiene uno más que no llegó.
  const l2 = { ...l, by_event: { "sale.posted": { count: 2, total: "2360.00" } }, ids: [a.id, "22222222-2222-2222-2222-222222222222"] };
  const q = comparar(l2, [a]);
  assert.equal(q.cuadra, false);
  assert.deepEqual(q.faltan, ["22222222-2222-2222-2222-222222222222"]);
  assert.deepEqual(q.eventos[0], { clave: "sale.posted", vendario: ["2", "2360.00"], empire: ["1", "1180.00"], igual: false });
  // Empire tiene uno que Vendario no cuenta.
  assert.deepEqual(comparar({ ...l, ids: [] }, [a]).sobran, [a.id]);
  assert.throws(() => leerLedger({ ok: true }), /no es el cuadre/);
});

test("cuadre: la consulta va firmada a empire-ledger y se guarda con la comparación", conBase, async () => {
  const { cuadrar } = await import("../lib/vendario-cuadre.ts");
  const c = await empresaDe(ORG);
  const eventos = await sql`SELECT id::text, tipo, total::text, datos->'entry' AS entry FROM vendario_eventos WHERE vendario_cliente_id = ${c.id} AND fecha BETWEEN '2026-11-01' AND '2026-11-30'`;
  let pedido;
  const pedir = async (u, init) => {
    pedido = { u, cuerpo: JSON.parse(init.body), firmaValida: verificar(init.headers["X-Signature"], init.body, [process.env.E2V_SECRET]).ok };
    const by_event = {};
    for (const e of eventos) { const x = (by_event[e.tipo] ??= { count: 0, total: 0 }); x.count++; x.total += Math.round(Number(e.total ?? 0) * 100); }
    return Response.json({ org_rnc: RNC, from: "2026-11-01", to: "2026-11-30", by_account: {},
      by_event: Object.fromEntries(Object.entries(by_event).map(([k, v]) => [k, { count: v.count, total: (v.total / 100).toFixed(2) }])), ids: eventos.map((e) => e.id) });
  };
  const id = await cuadrar({ clienteId: c.id, desde: "2026-11-01", hasta: "2026-11-30", usuarioId: ana, pedir });
  assert.equal(pedido.u, "https://vendario.prueba/functions/v1/empire-ledger");
  assert.deepEqual(pedido.cuerpo, { org_rnc: RNC, from: "2026-11-01", to: "2026-11-30" });
  assert.ok(pedido.firmaValida, "firmado con E2V_SECRET");
  const [q] = await sql`SELECT cuadra, error, comparacion FROM vendario_cuadres WHERE id = ${id}`;
  assert.equal(q.error, null);
  assert.deepEqual(q.comparacion.faltan, []);
  assert.ok(q.comparacion.eventos.every((f) => f.igual), "por tipo cuadra");
  assert.equal(q.cuadra, false, "las cuentas no cuadran porque este Vendario simulado no mandó by_account");
  // Vendario no responde: se guarda el motivo.
  const id2 = await cuadrar({ clienteId: c.id, desde: "2026-11-01", hasta: "2026-11-30", usuarioId: ana, pedir: async () => new Response('{"error":"UNKNOWN_ORG"}', { status: 422 }) });
  const [q2] = await sql`SELECT error FROM vendario_cuadres WHERE id = ${id2}`;
  assert.match(q2.error, /422/);
});
