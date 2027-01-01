// Fase 2, entrega 6: cargar un gasto con su foto. Desde la empresa queda como salida o como compra del 606; lo personal queda aparte.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { cuentasDePago, disponibles, guardarGasto, tiposDeGasto, tipoSugerido } from "../lib/cargar-gasto.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { leerFactura } from "../lib/lectura-ia.ts";
import { crearCuentaPersonal, movimientosPersonales } from "../lib/personal.ts";
import { realDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";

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
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-foto-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma cargar gasto ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Foto SRL', ${firma}) RETURNING id`;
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

const foto = (n) => ({ nombre: `foto${n}.jpg`, bytes: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, n, 1, 2, 3]) });
const gasto = (d) => leer((tx) => guardarGasto(tx, empresa, ana, {
  que: "recibo", concepto: "Compra", proveedor: "", rnc: "", fecha: "2026-06-15", monto: 100000n, itbis: 0n, ncf: "", tipo: "", tipoPersonal: "",
  cuenta: `e:${c["110102"]}`, tipoGasto606: "02", referencia: null, archivo: foto(1), ...d,
}));
const uno = async () => (await leer((tx) => tiposDeGasto(tx)))[0];
const delMes = async (nombre) => [...(await leer((tx) => realDelAnio(tx, 2026)))[5].oficina].filter(([k]) => k === nombre).reduce((s, [, v]) => s + v, 0n);

test("sin NCF queda como salida con su asiento, su foto y contra el presupuesto", conBase, async () => {
  const t = await uno();
  assert.match(await gasto({ tipo: t.nombre, proveedor: "Ferretería La Unión", concepto: "Pintura" }), /asiento n/);
  assert.equal(await delMes(t.nombre), 100000n);
  const [d] = await leer((tx) => tx`SELECT entidad FROM documentos WHERE empresa_id = ${empresa}`);
  assert.equal(d.entidad, "asiento");
  assert.deepEqual((await leer((tx) => disponibles(tx, [2026], [t])))[`${t.nombre.toUpperCase()}|2026-06`], { presupuestado: 0n, gastado: 100000n });
  assert.equal(await leer((tx) => tipoSugerido(tx, null, "Ferretería La Unión")), t.nombre, "la próxima vez lo sugiere");
});

test("el mismo archivo no se carga dos veces", conBase, async () => {
  const t = await uno();
  await assert.rejects(gasto({ tipo: t.nombre }), /ya se cargó/);
});

test("con NCF es una compra pagada, que va al 606", conBase, async () => {
  const t = await uno();
  assert.match(await gasto({ que: "factura", tipo: t.nombre, proveedor: "Suplidor Foto SRL", rnc: "131234567", ncf: "b01-00000099", monto: 118000n, itbis: 18000n, archivo: foto(2) }), /606/);
  const [x] = await leer((tx) => tx`SELECT ncf, estado, total::text FROM compras WHERE empresa_id = ${empresa}`);
  assert.deepEqual([x.ncf, x.estado, x.total], ["B0100000099", "registrada", "1180.00"]);
  assert.equal(await delMes(t.nombre), 218000n);
  assert.equal(await leer((tx) => tipoSugerido(tx, "131234567", null)), t.nombre);
});

test("lo pagado desde una cuenta personal no toca la contabilidad ni el presupuesto", conBase, async () => {
  mia = await leer((tx) => crearCuentaPersonal(tx, empresa, ana, { nombre: "Mi nómina", banco: "BHD", numero: "", paraQue: "", saldo: 500000n, fecha: "2026-06-01" }));
  const antes = (await leer((tx) => tx`SELECT count(*)::int AS n FROM asientos WHERE empresa_id = ${empresa}`))[0].n;
  await gasto({ cuenta: `p:${mia}`, concepto: "Supermercado", tipoPersonal: "Alimentación", monto: 215000n, archivo: foto(3) });
  assert.equal((await leer((tx) => tx`SELECT count(*)::int AS n FROM asientos WHERE empresa_id = ${empresa}`))[0].n, antes);
  const [m] = await leer((tx) => movimientosPersonales(tx));
  assert.equal(m.foto, true);
  assert.equal(m.concepto, "Alimentación · Supermercado");
  assert.equal((await leer((tx) => cuentasDePago(tx, "2026-12-31"))).find((x) => x.valor === `p:${mia}`).saldo, 285000n);
  const [a] = await leer((tx) => tx`SELECT count(*)::int AS n FROM auditoria WHERE empresa_id = ${empresa} AND despues::text LIKE '%contenido%' AND tabla = 'fotos_personales'`);
  assert.equal(a.n, 0, "la foto personal no queda copiada en el historial");
});

test("sin concepto, sin foto o sin tipo no se guarda", conBase, async () => {
  const t = await uno();
  await assert.rejects(gasto({ tipo: t.nombre, concepto: " " }), /concepto/);
  await assert.rejects(gasto({ tipo: t.nombre, archivo: null }), /foto/);
  await assert.rejects(gasto({ archivo: foto(4) }), /tipo de gasto/);
});

test("la IA solo puede sugerir un tipo de la lista", async () => {
  const responde = (tipo_gasto) => async (_u, o) => {
    assert.match(o.body, /"enum":\["Alquiler","Luz"\]/);
    const json = { es_factura: false, legibilidad: "clara", nombre_emisor: "Edesur", total: "2500.00", dudosos: [], tipo_gasto };
    return new Response(JSON.stringify({ status: "completed", steps: [{ type: "model_output", content: [{ type: "text", text: JSON.stringify(json) }] }] }));
  };
  const leerCon = (v) => leerFactura({ tipo: "image/jpeg", bytes: new Uint8Array([1]) }, { llave: "x", pedir: responde(v), tipos: ["Alquiler", "Luz"] });
  assert.equal((await leerCon("Luz")).tipoGasto, "Luz");
  assert.equal((await leerCon("Otra cosa")).tipoGasto, null);
});
