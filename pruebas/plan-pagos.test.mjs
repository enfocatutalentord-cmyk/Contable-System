// Rediseño de la firma, entrega 12: el plan de pagos (lo fijo entra solo al presupuesto y a «Por pagar»), «+ Registrar» con factura, «Ajustar
// saldo» y «Movimientos».
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { ajustarSaldo } from "../lib/ajuste-saldo.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { movimientosDeBancos } from "../lib/movimientos-firma.ts";
import { guardarPlan, listarPlan, prepararPlan, quitarPlan } from "../lib/plan-pagos.ts";
import { claveMonto, montosDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";
import { listarPendientes, marcarPagado } from "../lib/presupuesto-pendientes.ts";
import { registrarFacturaRapida } from "../lib/registrar-factura.ts";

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
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-plan-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma plan ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Plan SRL', ${firma}) RETURNING id`;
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

const alquiler = (d = {}) => ({
  nombre: "Alquiler de la oficina", proveedorId: null, categoria: "Alquiler local", cuentaId: null, bancoId: null, monto: 2500000n,
  frecuencia: "mensual", primera: "2026-05-15", hasta: null, ...d,
});
const pendientes = () => leer((tx) => listarPendientes(tx));
let linea, cuenta;

test("un pago del plan entra al presupuesto de cada mes y cae en «Por pagar» una sola vez", conBase, async () => {
  [{ cuenta_id: cuenta }] = await leer((tx) => tx`SELECT cuenta_id FROM presupuesto_categorias WHERE nombre = 'Alquiler local'`);
  linea = await leer((tx) => guardarPlan(tx, empresa, ana, "2026-05-03", null, alquiler({ cuentaId: cuenta, hasta: "2026-08-31" })));
  let p = await pendientes();
  assert.deepEqual(p.map((x) => [x.fecha, x.monto, x.plan]), [["2026-05-15", 2500000n, linea]]);
  assert.equal(await leer((tx) => prepararPlan(tx, empresa, ana, "2026-05-20")), 0, "no se repite");
  assert.equal(await leer((tx) => prepararPlan(tx, empresa, ana, "2026-07-01")), 2, "junio y julio");
  const m = await leer((tx) => montosDelAnio(tx, 2026));
  assert.equal(m.get(claveMonto("oficina", "Alquiler local", 6)), 2500000n);
  assert.equal(m.get(claveMonto("oficina", "Alquiler local", 4)), undefined, "antes de empezar no");
  assert.equal(m.get(claveMonto("oficina", "Alquiler local", 9)), undefined, "después de «hasta» tampoco");
});

test("cambiar el monto vale de ese mes en adelante sin tocar lo pagado; quitar deja lo atrasado", conBase, async () => {
  const [mayo] = await pendientes();
  await leer((tx) => marcarPagado(tx, empresa, ana, mayo.id, { origenId: c["110102"], fecha: "2026-05-15" }));
  await leer((tx) => guardarPlan(tx, empresa, ana, "2026-07-05", linea, alquiler({ cuentaId: cuenta, hasta: "2026-08-31", monto: 3000000n })));
  let p = await pendientes();
  assert.deepEqual(p.map((x) => [x.fecha, x.monto]), [["2026-06-15", 2500000n], ["2026-07-15", 3000000n]], "junio atrasado queda como estaba");
  await leer((tx) => quitarPlan(tx, linea, "2026-07-05"));
  p = await pendientes();
  assert.deepEqual(p.map((x) => x.fecha), ["2026-06-15"]);
  assert.equal((await leer((tx) => listarPlan(tx))).length, 0);
});

test("la factura con NCF se registra con su pago y reemplaza lo que estaba previsto", conBase, async () => {
  const [junio] = await pendientes();
  const r = await leer((tx) => registrarFacturaRapida(tx, empresa, ana, {
    proveedorId: "", nombre: "Inmobiliaria Prueba SRL", rnc: "131234567", ncf: "B0100000077", fecha: "2026-06-15", concepto: "Alquiler de junio",
    cuentaId: cuenta, total: 2950000n, itbis: 450000n, tipoGasto: "03", vence: "2026-06-15", archivo: null, pendienteId: junio.id,
    pago: { origenId: c["110102"], fecha: "2026-06-15", formaPago: "02", referencia: null },
  }));
  assert.equal(r.pago > 0, true);
  assert.equal((await pendientes()).length, 0, "ya no está pendiente");
  const [compra] = await leer((tx) => tx`SELECT subtotal::text, itbis::text, estado FROM compras WHERE id = ${r.compraId}`);
  assert.deepEqual([compra.subtotal, compra.itbis, compra.estado], ["25000.00", "4500.00", "registrada"]);
  const mov = await leer((tx) => movimientosDeBancos(tx, { desde: "2026-06-01", hasta: "2026-06-30", tipo: null, bancoId: null, categoria: null }));
  assert.deepEqual(mov.map((x) => [x.tipo, x.monto, x.ncf]), [["pago", -2950000n, "B0100000077"]]);
});

test("un ITBIS que no es el 18 % ni el 16 % no se registra", conBase, async () => {
  await assert.rejects(leer((tx) => registrarFacturaRapida(tx, empresa, ana, {
    proveedorId: "", nombre: "Otro SRL", rnc: "131234568", ncf: "B0100000078", fecha: "2026-06-15", concepto: "Algo", cuentaId: cuenta,
    total: 100000n, itbis: 1000n, tipoGasto: "02", vence: "2026-06-15", archivo: null, pendienteId: null, pago: null,
  })), /ITBIS/);
});

test("«Ajustar saldo» hace el asiento por la diferencia y deja el saldo que dice el banco", conBase, async () => {
  const ajusta = (saldoBanco) => leer((tx) => ajustarSaldo(tx, empresa, ana, { cuentaId: c["110102"], contraId: c["620101"], fecha: "2026-06-30", saldoBanco }));
  const saldo = async () => (await leer((tx) => tx`SELECT COALESCE(sum(debe - haber), 0)::text AS s FROM lineas_asiento WHERE cuenta_id = ${c["110102"]}`))[0].s;
  const antes = await saldo();
  const r = await ajusta(-6000000n);
  assert.equal(await saldo(), "-60000.00");
  assert.equal(r.diferencia < 0n, antes > -60000);
  await assert.rejects(ajusta(-6000000n), /nada que ajustar/);
});

test("quincenal: 15 y 30 de cada mes; lo creado con la fecha corrida se alinea sin repetir lo pagado", conBase, async () => {
  const id = await leer((tx) => guardarPlan(tx, empresa, ana, "2027-03-01", null,
    alquiler({ nombre: "Cuota quincenal", cuentaId: cuenta, frecuencia: "quincenal", primera: "2027-03-15", hasta: "2027-04-30" })));
  const mias = async () => (await pendientes()).filter((x) => x.plan === id).map((x) => x.fecha);
  assert.deepEqual(await mias(), ["2027-03-15", "2027-03-30"]);
  // Como quedaban antes (cada quince días): el 14 de abril ya pagado y el 29 pendiente.
  await leer((tx) => tx`INSERT INTO gastos_pendientes (empresa_id, tipo, fecha, categoria, descripcion, monto, cuenta_destino_id, creado_por, plan_id, vence, estado)
    SELECT empresa_id, tipo, d.f::date, categoria, descripcion, monto, cuenta_destino_id, creado_por, plan_id, d.f::date, d.e
      FROM gastos_pendientes, (VALUES ('2027-04-14', 'descartado'), ('2027-04-29', 'pendiente')) d(f, e) WHERE plan_id = ${id} AND vence = '2027-03-15'`);
  await leer((tx) => prepararPlan(tx, empresa, ana, "2027-04-01"));
  assert.deepEqual((await mias()).filter((f) => f >= "2027-04-01"), ["2027-04-30"], "el 29 se corrige al 30 y el 15 no se repite");
  await leer((tx) => quitarPlan(tx, id, "2027-03-01"));
});
