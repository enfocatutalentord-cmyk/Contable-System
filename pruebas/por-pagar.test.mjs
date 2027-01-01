// Fase 2, entrega 4: «Por pagar» junta facturas, gastos y cuotas; se pagan varios a la vez (también por partes) y una cuenta se registra en cuotas.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { lineasPorPagar, pagadoEnElMes, pagarVarios, registrarDeuda } from "../lib/por-pagar.ts";
import { categoriasDe, montosDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c, alquiler;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const HOY = "2026-03-10";
const lineas = () => leer((tx) => lineasPorPagar(tx, { hoy: HOY, anio: 2026, mes: 3, deudas: [], metas: [] }));
const pagar = (items, extra = {}) => leer((tx) => pagarVarios(tx, empresa, ana, {
  origenId: c["110103"], fecha: HOY, formaPago: "02", referencia: "TRF-1", archivo: null, hoy: HOY, deudas: [], metas: [],
  lineas: items.map(([clave, monto]) => ({ clave, monto, interes: 0n })), ...extra,
}));
const cuenta = (total, cuotas, extra = {}) => leer((tx) => registrarDeuda(tx, empresa, ana, {
  proveedorId: "", nombre: "Muebles Pérez", rnc: "", ncf: "", fecha: HOY, concepto: "Escritorios", categoria: "Alquiler local", cuentaId: alquiler,
  total, itbis: 0n, tipoGasto: "02", archivo: null, cuotas: cuotas.map(([fecha, monto]) => ({ fecha, monto })), ...extra,
}));

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-porpagar-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma por pagar ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Por Pagar SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of CATALOGO_RD) {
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
  alquiler = (await leer((tx) => categoriasDe(tx, "oficina"))).find((k) => k.nombre === "Alquiler local").cuentaId;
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

test("una cuenta en cuotas: las cuotas deben sumar el total y cada una sale en su fecha", conBase, async () => {
  await assert.rejects(cuenta(300000n, [["2026-03-15", 100000n], ["2026-04-15", 100000n]]), /suman 2,000\.00 y el total es 3,000\.00/);
  await cuenta(300000n, [["2026-03-15", 100000n], ["2026-04-15", 100000n], ["2026-05-15", 100000n]]);
  const l = await lineas();
  assert.deepEqual(l.map((x) => [x.fecha, x.monto, x.detalle]), [
    ["2026-03-15", 100000n, "Cuota 1 de 3"], ["2026-04-15", 100000n, "Cuota 2 de 3"], ["2026-05-15", 100000n, "Cuota 3 de 3"],
  ]);
  const m = await leer((tx) => montosDelAnio(tx, 2026));
  assert.equal(m.get("oficina|Alquiler local|4"), 100000n, "la cuota compromete su tipo de gasto");
});

test("pagar varios a la vez, uno por partes: lo que falta queda en Por pagar", conBase, async () => {
  const [a, b] = await lineas();
  await assert.rejects(pagar([[a.clave, 100001n]]), /no se puede pagar más/);
  const r = await pagar([[a.clave, 100000n], [b.clave, 40000n]]);
  assert.deepEqual(r, { pagos: 2, total: 140000n });
  assert.deepEqual((await lineas()).map((x) => [x.fecha, x.monto]), [["2026-04-15", 60000n], ["2026-05-15", 100000n]]);
  assert.deepEqual(await leer((tx) => pagadoEnElMes(tx, "2026-03-01", "2026-03-31")), { total: 140000n, pagos: 2 });
  const m = await leer((tx) => montosDelAnio(tx, 2026));
  assert.equal(m.get("oficina|Alquiler local|4"), 100000n, "partir un pago no cambia lo comprometido");
  await assert.rejects(pagar([[a.clave, 100000n]]), /ya no está por pagar/);
});

test("una factura con NCF en cuotas sigue siendo una compra y se paga cuota por cuota", conBase, async () => {
  await cuenta(118000n, [["2026-03-20", 59000n], ["2026-04-20", 59000n]], { nombre: "Suplidora Norte", rnc: "101000001", ncf: "B0100000009", itbis: 18000n });
  const deCompra = async () => (await lineas()).filter((x) => x.tipo === "compra");
  let l = await deCompra();
  assert.deepEqual(l.map((x) => [x.fecha, x.monto]), [["2026-03-20", 59000n], ["2026-04-20", 59000n]]);
  await pagar([[l[0].clave, 59000n]]);
  l = await deCompra();
  assert.deepEqual(l.map((x) => [x.fecha, x.monto, x.detalle]), [["2026-04-20", 59000n, "Factura B0100000009 · cuota 2 de 2"]]);
  await pagar([[l[0].clave, 20000n]]);
  assert.deepEqual((await deCompra()).map((x) => x.monto), [39000n]);
});

test("si un pago de la tanda falla, no se guarda ninguno", conBase, async () => {
  const antes = await lineas();
  await assert.rejects(pagar([[antes[0].clave, antes[0].monto], ["gasto:00000000-0000-0000-0000-000000000000", 100n]]), /ya no está por pagar/);
  assert.deepEqual((await lineas()).map((x) => x.monto), antes.map((x) => x.monto));
});
