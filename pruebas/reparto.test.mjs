// Fase 2, entrega 8: distribución de la ganancia. La meta sale del presupuesto, se reparte completa y cada destino queda transferido o apartado.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { insertarAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { crearCuentaPersonal, cuentasPersonales } from "../lib/personal.ts";
import { categoriasDe, guardarMonto, realDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";
import { guardarMeta, listarMetas } from "../lib/presupuesto-metas.ts";
import { deshacerReparto, metaDelMes, repartir, repartoDelMes } from "../lib/reparto.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c, mia, meta, socia;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const HOY = "2027-01-05";
const pedido = (destinos) => ({ anio: 2026, mes: 12, hoy: HOY, fecha: HOY, sociaId: null, destinos });
const banco = () => `e:${c["110102"]}`;
const ahorro = () => `e:${c["110104"]}`;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-reparto-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma reparto ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Reparto SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of CATALOGO_RD) {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, r.id);
    }
    [{ id: socia }] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
      VALUES (${empresa}, '110299', 'Cuenta corriente – Ana', 'activo', ${ids.get("1102")}, ${nivelDeCodigo("110299")}, true) RETURNING id`;
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    return Object.fromEntries(ids);
  });
  await leer(async (tx) => {
    await sembrarCategorias(tx, empresa);
    const [cat] = await categoriasDe(tx, "oficina");
    await guardarMonto(tx, empresa, 2026, 12, "oficina", cat.nombre, 10000000n);   // meta: 100,000.00
    await insertarAsiento(tx, {                                                      // cobrado en diciembre: 129,000.00
      empresaId: empresa, usuarioId: ana, fecha: "2026-12-10", concepto: "Ingreso", referencia: null, origen: "manual", juntar: false,
      lineas: [{ cuentaId: c["110102"], debe: 12900000n, haber: 0n, descripcion: "" }, { cuentaId: c["410101"], debe: 0n, haber: 12900000n, descripcion: "" }],
    });
    mia = await crearCuentaPersonal(tx, empresa, ana, { nombre: "Mi cuenta", banco: "", numero: "", paraQue: "", saldo: 0n, fecha: "2027-01-01" });
    meta = await guardarMeta(tx, empresa, { nombre: "Fondo", tipo: "Otro", meta: 5000000n, objetivo: null, cuentaId: c["110104"] });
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

test("meta del mes, por día y ganancia", conBase, async () => {
  const m = await leer((tx) => metaDelMes(tx, 2026, 12, HOY));
  assert.deepEqual([m.meta, m.producido, m.ganancia, m.porDia, m.cerrado], [10000000n, 12900000n, 2900000n, 322580n, true]);
  assert.equal((await leer((tx) => metaDelMes(tx, 2027, 1, HOY))).cerrado, false);
});

test("no se reparte a medias ni antes de cerrar el mes", conBase, async () => {
  const uno = { tipo: "negocio", monto: 100n, origen: banco(), destino: banco() };
  await assert.rejects(() => leer((tx) => repartir(tx, empresa, ana, pedido([uno]))), /Faltan por asignar/);
  await assert.rejects(() => leer((tx) => repartir(tx, empresa, ana, { ...pedido([uno]), anio: 2027, mes: 1 })), /cuando termina el mes/);
  await assert.rejects(() => leer((tx) => repartir(tx, empresa, ana, pedido([{ tipo: "mi", monto: 2900000n, origen: banco(), destino: ahorro() }]))), /cuenta personal/);
});

test("reparte en transferencias y apartados, y se puede deshacer", conBase, async () => {
  const texto = await leer((tx) => repartir(tx, empresa, ana, pedido([
    { tipo: "ahorro", monto: 1500000n, origen: banco(), destino: ahorro(), metaId: meta },
    { tipo: "mi", monto: 1000000n, origen: banco(), destino: `p:${mia}` },
    { tipo: "otro", nombre: "Equipos", monto: 400000n, origen: banco(), destino: banco() },
  ])));
  assert.match(texto, /2 transferencias y 1 apartado/);
  const h = await leer((tx) => repartoDelMes(tx, "202612"));
  assert.equal(h.ganancia, 2900000n);
  assert.deepEqual(h.destinos.map((x) => [x.nombre, x.monto, x.salida !== null]), [["Ahorro", 1500000n, true], ["Para mí", 1000000n, true], ["Equipos", 400000n, false]]);
  assert.equal((await leer((tx) => cuentasPersonales(tx)))[0].saldo, 1000000n);
  assert.equal((await leer((tx) => listarMetas(tx, HOY)))[0].acumulado, 1500000n);
  // Lo repartido no cuenta como el ahorro presupuestado de enero, ni como gasto.
  const enero = (await leer((tx) => realDelAnio(tx, 2027)))[0];
  assert.deepEqual([enero.ahorro, enero.socia, enero.oficina.size], [0n, 1000000n, 0]);
  const [s] = await leer((tx) => tx`SELECT cuenta_destino_id FROM salidas WHERE tipo = 'personal'`);
  assert.equal(s.cuenta_destino_id, socia);
  await assert.rejects(() => leer((tx) => repartir(tx, empresa, ana, pedido([{ tipo: "negocio", monto: 2900000n, origen: banco(), destino: banco() }]))), /ya está repartida/);

  await leer((tx) => deshacerReparto(tx, h.id, ana));
  assert.equal(await leer((tx) => repartoDelMes(tx, "202612")), null);
  assert.equal((await leer((tx) => cuentasPersonales(tx)))[0].saldo, 0n);
  assert.equal((await leer((tx) => listarMetas(tx, HOY)))[0].acumulado, 0n);
});

test("un apartado para una meta suma a la meta sin mover dinero", conBase, async () => {
  await leer((tx) => repartir(tx, empresa, ana, pedido([{ tipo: "ahorro", monto: 2900000n, origen: ahorro(), destino: "", metaId: meta }])));
  assert.equal((await leer((tx) => listarMetas(tx, HOY)))[0].acumulado, 2900000n);
  assert.equal((await leer((tx) => repartoDelMes(tx, "202612"))).destinos[0].salida, null);
});
