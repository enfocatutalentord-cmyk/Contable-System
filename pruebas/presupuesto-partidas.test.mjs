// La pestaña «Configuración» del presupuesto: la firma crea sus gastos e ingresos con sus palabras, cada uno queda con su cuenta, y al
// elegirlo para anotar algo el asiento sale solo.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { revertirAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { cambiarCategoria, categoriasDe, datosDeComprobante, eliminarCategoria, reanudarCategoria, agregarCategoria, guardarMonto, ingresosDelAnio, montosDelAnio, quitarCategoria, realDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";
import { anotarIngreso, crearCuentasQueFaltan, crearPartida, ingresosPorPartida } from "../lib/presupuesto-partidas.ts";
import { registrarSalida } from "../lib/salidas.ts";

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
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-partidas-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma partidas ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Partidas SRL', ${firma}) RETURNING id`;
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

const lista = async (tipo) => Object.fromEntries((await leer((tx) => categoriasDe(tx, tipo))).map((k) => [k.nombre, k]));
const cuentaDe = async (id) => (await leer((tx) => tx`SELECT c.codigo, c.nombre, c.tipo FROM cuentas c WHERE c.id = ${id}`))[0];

test("un gasto nuevo nace con su cuenta, y al elegirlo el asiento cae en ella", conBase, async () => {
  await leer((tx) => crearPartida(tx, empresa, "oficina", "  Agua y café  "));
  const nuevo = (await lista("oficina"))["Agua y café"];
  const cuenta = await cuentaDe(nuevo.cuentaId);
  assert.match(cuenta.codigo, /^6102\d\d$/);
  assert.deepEqual([cuenta.nombre, cuenta.tipo], ["Agua y café", "gasto"]);
  await leer((tx) => registrarSalida(tx, empresa, ana, { tipo: "oficina", fecha: "2026-03-02", origenId: c["110103"], destinoId: "", monto: 80000n, categoria: "Agua y café" }));
  assert.equal((await leer((tx) => realDelAnio(tx, 2026)))[2].oficina.get("Agua y café"), 80000n);
  await assert.rejects(leer((tx) => crearPartida(tx, empresa, "oficina", "agua y café")), /Ya existe/);
  await assert.rejects(leer((tx) => crearPartida(tx, empresa, "oficina", "   ")), /Escribe el nombre/);
});

test("un nombre igual al de una cuenta ya usada recibe una cuenta aparte", conBase, async () => {
  // «Alquiler local» ya usa la cuenta «Alquiler» (610201).
  await leer((tx) => crearPartida(tx, empresa, "oficina", "Alquiler"));
  const nuevo = (await lista("oficina"))["Alquiler"];
  assert.notEqual(nuevo.cuentaId, c["610201"]);
  assert.equal((await cuentaDe(nuevo.cuentaId)).nombre, "Alquiler (presupuesto)");
});

test("quitar un gasto y volver a crearlo lo devuelve con su misma cuenta", conBase, async () => {
  await leer((tx) => crearPartida(tx, empresa, "oficina", "Mensajería"));
  const antes = (await lista("oficina"))["Mensajería"];
  await leer((tx) => quitarCategoria(tx, antes.id));
  assert.equal((await lista("oficina"))["Mensajería"], undefined);
  await leer((tx) => crearPartida(tx, empresa, "oficina", "Mensajería"));
  assert.equal((await lista("oficina"))["Mensajería"].cuentaId, antes.cuentaId);
});

test("los gastos que estaban sin cuenta reciben cada uno la suya", conBase, async () => {
  const sin = Object.values(await lista("oficina")).filter((k) => !k.cuentaId).map((k) => k.nombre);
  assert.ok(sin.includes("Comisiones") && sin.includes("Transporte laboral"));
  const hechas = await leer((tx) => crearCuentasQueFaltan(tx, empresa));
  assert.deepEqual([...hechas].sort(), [...sin].sort());
  const despues = Object.values(await lista("oficina"));
  assert.ok(despues.every((k) => k.cuentaId));
  assert.equal(new Set(despues.map((k) => k.cuentaId)).size, despues.length, "ninguna cuenta compartida");
  assert.deepEqual(await leer((tx) => crearCuentasQueFaltan(tx, empresa)), []);
});

test("un ingreso creado y anotado queda en la contabilidad y en el presupuesto con su nombre", conBase, async () => {
  await leer((tx) => crearPartida(tx, empresa, "ingreso", "Talleres"));
  const talleres = (await lista("ingreso"))["Talleres"];
  const cuenta = await cuentaDe(talleres.cuentaId);
  assert.match(cuenta.codigo, /^4101\d\d$/);
  assert.equal(cuenta.tipo, "ingreso");
  assert.equal((await lista("oficina"))["Talleres"], undefined, "no se mezcla con los gastos");

  const a = await leer((tx) => anotarIngreso(tx, empresa, ana, { partidaId: talleres.id, monto: 1500000n, fecha: "2026-04-05", bancoId: c["110103"], descripcion: "Taller de abril" }));
  const lineas = await leer((tx) => tx`SELECT cuenta_id, debe::text, haber::text FROM lineas_asiento WHERE asiento_id = ${a.id} ORDER BY orden`);
  assert.deepEqual(lineas.map((l) => [l.cuenta_id, l.debe, l.haber]), [[c["110103"], "15000.00", "0.00"], [talleres.cuentaId, "0.00", "15000.00"]]);
  assert.equal((await leer((tx) => ingresosDelAnio(tx, 2026)))[3].otros, 1500000n);
  assert.deepEqual(await leer((tx) => ingresosPorPartida(tx, "2026-04-01", "2026-04-30")), [{ nombre: "Talleres", monto: 1500000n }]);

  await leer((tx) => revertirAsiento(tx, { empresaId: empresa, usuarioId: ana, asientoId: a.id, fecha: "2026-04-06", motivo: "Se anotó dos veces" }));
  assert.deepEqual(await leer((tx) => ingresosPorPartida(tx, "2026-04-01", "2026-04-30")), []);
});

test("un ingreso no se anota sin su nombre, sin banco ni sin monto, y su cuenta es de ingreso", conBase, async () => {
  const talleres = (await lista("ingreso"))["Talleres"];
  const gasto = (await lista("oficina"))["Agua y café"];
  const base = { partidaId: talleres.id, monto: 100n, fecha: "2026-04-05", bancoId: c["110103"] };
  await assert.rejects(leer((tx) => anotarIngreso(tx, empresa, ana, { ...base, partidaId: gasto.id })), /de qué es el ingreso/);
  await assert.rejects(leer((tx) => anotarIngreso(tx, empresa, ana, { ...base, bancoId: c["610201"] })), /banco o la caja/);
  await assert.rejects(leer((tx) => anotarIngreso(tx, empresa, ana, { ...base, monto: 0n })), /cuánto entró/);
  await assert.rejects(leer((tx) => cambiarCategoria(tx, talleres.id, "Talleres", c["610201"])), /cuenta de ingreso/);
  await assert.rejects(leer((tx) => cambiarCategoria(tx, gasto.id, "Agua y café", c["410101"])), /gasto o de costo/);
});

test("al cambiarle el nombre, lo presupuestado se va con él", conBase, async () => {
  const gasto = (await lista("oficina"))["Agua y café"];
  await leer((tx) => guardarMonto(tx, empresa, 2026, 3, "oficina", "Agua y café", 100000n));
  await leer((tx) => cambiarCategoria(tx, gasto.id, "Agua, café y limpieza", gasto.cuentaId));
  const montos = await leer((tx) => montosDelAnio(tx, 2026));
  assert.equal(montos.get("oficina|Agua, café y limpieza|3"), 100000n);
  assert.equal(montos.get("oficina|Agua y café|3"), undefined);
});

test("los tipos de gasto y de meta: comprobante, pausar, reanudar y eliminar solo lo que no se usó", conBase, async () => {
  await leer((tx) => crearPartida(tx, empresa, "oficina", "Agua de botellón"));
  const agua = (await lista("oficina"))["Agua de botellón"];
  await leer((tx) => cambiarCategoria(tx, agua.id, agua.nombre, agua.cuentaId, "anual"));
  await leer((tx) => datosDeComprobante(tx, agua.id, "si", true, [crypto.randomUUID()]));
  const guardada = (await lista("oficina"))["Agua de botellón"];
  assert.deepEqual([guardada.clase, guardada.comprobante, guardada.va606, guardada.proveedores], ["anual", "si", true, []], "un proveedor que no existe no se guarda");
  await leer((tx) => datosDeComprobante(tx, agua.id, "no", true, []));
  assert.equal((await lista("oficina"))["Agua de botellón"].va606, false, "sin comprobante no va al 606");

  await leer((tx) => quitarCategoria(tx, agua.id));
  assert.equal((await lista("oficina"))["Agua de botellón"], undefined);
  await leer((tx) => reanudarCategoria(tx, agua.id));
  await leer((tx) => guardarMonto(tx, empresa, 2031, 1, "oficina", "Agua de botellón", 50000n));
  await assert.rejects(leer((tx) => eliminarCategoria(tx, agua.id)), /ya se usó/);
  await leer((tx) => guardarMonto(tx, empresa, 2031, 1, "oficina", "Agua de botellón", 0n));
  await leer((tx) => eliminarCategoria(tx, agua.id));
  assert.equal((await lista("oficina"))["Agua de botellón"], undefined);

  assert.ok((await lista("meta"))["Fondo de emergencia"], "los tipos de meta de siempre vienen cargados");
  await leer((tx) => agregarCategoria(tx, empresa, "meta", "Mudanza"));
  const mudanza = (await lista("meta")).Mudanza.id;
  await leer((tx) => eliminarCategoria(tx, mudanza));
  assert.equal((await lista("meta")).Mudanza, undefined);
  await leer((tx) => guardarMonto(tx, empresa, 2031, 1, "ingreso", "Igualas", 100000n));
  assert.equal((await leer((tx) => montosDelAnio(tx, 2031))).get("ingreso|Igualas|1"), 100000n);
});
