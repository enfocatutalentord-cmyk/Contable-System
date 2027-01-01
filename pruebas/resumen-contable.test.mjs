// Fase 2, entrega 9: el Resumen de Contabilidad junta las cifras del mes sin escribir nada.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { insertarAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { aXlsx } from "../lib/exportar.ts";
import { categoriasDe, guardarMonto, sembrarCategorias } from "../lib/presupuesto.ts";
import { resumenContable, tablaResumen } from "../lib/resumen-contable.ts";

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
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-resumen-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma resumen ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Resumen SRL', ${firma}) RETURNING id`;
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
  await leer(async (tx) => {
    await sembrarCategorias(tx, empresa);
    const [cat] = await categoriasDe(tx, "oficina");
    await guardarMonto(tx, empresa, 2026, 12, "oficina", cat.nombre, 10000000n);
    for (const [fecha, monto] of [["2026-11-10", 5000000n], ["2026-12-10", 12900000n]]) {
      await insertarAsiento(tx, {
        empresaId: empresa, usuarioId: ana, fecha, concepto: "Ingreso", referencia: null, origen: "manual", juntar: false,
        lineas: [{ cuentaId: c["110102"], debe: monto, haber: 0n, descripcion: "" }, { cuentaId: c["410101"], debe: 0n, haber: monto, descripcion: "" }],
      });
    }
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

test("resumen del mes y del año", conBase, async () => {
  const r = await leer((tx) => resumenContable(tx, { desde: "2026-12-01", hasta: "2026-12-31", hoy: "2027-01-05" }));
  assert.deepEqual([r.cobrado, r.gastos, r.presupuestado, r.ganancia, r.gananciaAnio], [12900000n, 0n, 10000000n, 12900000n, 17900000n]);
  assert.equal(r.bancos, 17900000n);
  assert.equal(r.conciliadoHasta, null);
  assert.equal(r.meses.length, 12);
  assert.equal(r.categorias.length, 1);
  assert.equal(r.nomina.empleados, 0);
  const anio = await leer((tx) => resumenContable(tx, { desde: "2026-01-01", hasta: "2026-12-31", hoy: "2027-01-05" }));
  assert.equal(anio.cobrado, 17900000n);
  const xlsx = await aXlsx(tablaResumen(r, { empresa: "Empire", periodo: "diciembre", generado: "prueba" }));
  assert.ok(xlsx.length > 1000);
});
