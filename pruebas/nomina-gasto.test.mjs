// Fase 2, entrega 10: el catálogo completo se agrega una sola vez y la nómina de Empire entra como gasto con un asiento cuadrado.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { completarCatalogo, CUENTAS_AMPLIADAS } from "../lib/catalogo-ampliado.ts";
import { calcularNomina, SMN_2026 } from "../lib/nomina.ts";
import { nominaRegistrada, registrarNomina } from "../lib/nomina-gasto.ts";
import { realDelAnio, sumar } from "../lib/presupuesto.ts";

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
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-nomina-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma nómina ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Nómina SRL', ${firma}) RETURNING id`;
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
    return Object.fromEntries(ids);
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

test("completar el catálogo agrega una sola vez y sin repetir códigos", conBase, async () => {
  assert.equal(await leer((tx) => completarCatalogo(tx, empresa)), CUENTAS_AMPLIADAS.length);
  assert.equal(await leer((tx) => completarCatalogo(tx, empresa)), 0);
});

test("la nómina queda como gasto, una vez por mes, y el presupuesto cuenta lo que salió", conBase, async () => {
  const entrada = {
    periodo: "2026-12", proceso: "AM", smn: SMN_2026, srlVariable: 10n, rncEmpleador: "",
    filas: [{ nombre: "Luz", cedula: "00100000001", salario: 5000000n, comisiones: 0n, vacaciones: 0n, otras: 0n, regalia: 5000000n,
      indemnizacion: 100000n, pension: 200000n, isrManual: null, tipoIngreso: "0001" }],
  };
  const r = calcularNomina(entrada);
  const pedido = { empresaId: empresa, usuarioId: ana, fecha: "2026-12-30", cuentaId: c["110103"], entrada, r };
  const numero = await leer((tx) => registrarNomina(tx, pedido));
  assert.equal(await leer((tx) => nominaRegistrada(tx, "2026-12")), numero);
  await assert.rejects(() => leer((tx) => registrarNomina(tx, pedido)), /ya está registrada/);
  const [t] = await leer((tx) => tx`SELECT sum(debe)::text AS debe, sum(haber)::text AS haber FROM lineas_asiento`);
  assert.equal(t.debe, t.haber);
  const diciembre = (await leer((tx) => realDelAnio(tx, 2026)))[11];
  assert.equal(sumar(diciembre.oficina), r.totales.neto + 200000n); // neto más la pensión retenida; la TSS y el ISR cuentan al pagarlos
});
