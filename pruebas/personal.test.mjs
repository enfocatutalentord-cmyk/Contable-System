// Fase 2, entrega 5: lo personal de la dueña va sin asientos; el sueldo sale de la empresa como gasto y entra a su cuenta.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { ajustarPersonal, anotarPersonal, crearCuentaPersonal, cuentasPersonales, fijarSueldo, movimientosPersonales, quitarMovimientoPersonal, sueldoDelMes, transferir } from "../lib/personal.ts";
import { realDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";
import { anularSalida } from "../lib/salidas.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c, mia;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-porpagar-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma por pagar ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Personal SRL', ${firma}) RETURNING id`;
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

const saldo = async () => (await leer((tx) => cuentasPersonales(tx))).find((x) => x.id === mia).saldo;
const asientos = async () => (await leer((tx) => tx`SELECT count(*)::int AS n FROM asientos WHERE empresa_id = ${empresa}`))[0].n;
const mover = (d) => leer((tx) => transferir(tx, empresa, ana, { fecha: "2026-03-10", referencia: null, ...d }));

test("una cuenta personal se lleva sin asientos", conBase, async () => {
  mia = await leer((tx) => crearCuentaPersonal(tx, empresa, ana, { nombre: "Mi nómina", banco: "Banreservas", numero: "99-8376", paraQue: "", saldo: 42300n, fecha: "2026-03-01" }));
  await leer((tx) => anotarPersonal(tx, empresa, ana, { cuentaId: mia, fecha: "2026-03-02", monto: 10000n, entra: false, concepto: "Supermercado" }));
  assert.equal(await saldo(), 32300n);
  await leer((tx) => ajustarPersonal(tx, empresa, ana, { cuentaId: mia, fecha: "2026-03-03", saldoBanco: 30000n }));
  assert.equal(await saldo(), 30000n);
  assert.equal((await leer((tx) => cuentasPersonales(tx)))[0].numero, "8376");
  assert.equal(await asientos(), 0);
});

test("el sueldo es gasto de la empresa e ingreso personal, y anularlo lo deshace en los dos lados", conBase, async () => {
  await leer((tx) => fijarSueldo(tx, empresa, 2026, 3, 3500000n));
  await mover({ tipo: "sueldo", origen: `e:${c["110103"]}`, destino: `p:${mia}`, monto: 3500000n });
  assert.equal(await saldo(), 3530000n);
  assert.deepEqual(await leer((tx) => sueldoDelMes(tx, 2026, 3)), { fijo: 3500000n, pagado: 3500000n });
  assert.equal((await leer((tx) => realDelAnio(tx, 2026)))[2].oficina.get("Sueldo de la dueña"), 3500000n);
  assert.equal(await asientos(), 1);
  const [m] = (await leer((tx) => movimientosPersonales(tx))).filter((x) => x.tipo === "sueldo");
  await assert.rejects(leer((tx) => quitarMovimientoPersonal(tx, m.id)), /no se puede quitar/);
  const [s] = await leer((tx) => tx`SELECT id FROM salidas WHERE empresa_id = ${empresa}`);
  await leer((tx) => anularSalida(tx, s.id, ana, "Error"));
  assert.equal(await saldo(), 30000n);
});

test("cada tipo de transferencia respeta de qué lado es el dinero", conBase, async () => {
  const otra = await leer((tx) => crearCuentaPersonal(tx, empresa, ana, { nombre: "Viajes", banco: "", numero: "", paraQue: "", saldo: 0n, fecha: "2026-03-01" }));
  await assert.rejects(mover({ tipo: "cuentas", origen: `e:${c["110103"]}`, destino: `p:${mia}`, monto: 100n }), /Pago de mi sueldo/);
  await assert.rejects(mover({ tipo: "sueldo", origen: `p:${mia}`, destino: `p:${otra}`, monto: 100n }), /sale de una cuenta de la empresa/);
  await assert.rejects(mover({ tipo: "ahorro", origen: `p:${mia}`, destino: `p:${otra}`, monto: 100n }), /entre cuentas de la empresa/);
  const antes = await asientos();
  await mover({ tipo: "cuentas", origen: `p:${mia}`, destino: `p:${otra}`, monto: 5000n });
  assert.equal(await saldo(), 25000n);
  assert.equal(await asientos(), antes, "entre cuentas personales no hay asiento");
  await mover({ tipo: "cuentas", origen: `e:${c["110103"]}`, destino: `e:${c["110101"]}`, monto: 100n });
  assert.equal(await asientos(), antes + 1);
});
