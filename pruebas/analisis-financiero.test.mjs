// Prioridad 3 · P3f y rediseño por menú, entrega G: análisis financiero con los datos escritos a mano. Sin un dato o con divisor en cero la
// razón no se calcula y se dice por qué. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import {
  armarAnalisis, calcularRazones, CAMPOS, cifrasGuardadas, cifrasVacias, columnaDe, DEFINICIONES, GRUPOS, guardarCifras, guardarObservaciones, hayTextos,
  leerCifras, leerFiltrosAnalisis, leerTextos, MAX_TEXTO, normalizarTextos, observacionesDe, revisarCifras, textosVacios, verCambio, verRazon,
} from "../lib/analisis-financiero.ts";
import { docAnalisis } from "../lib/pdf-analisis.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const porNombre = (razones, clave) => razones.find((r) => r.clave === clave);
const texto = (r, i = 0) => ("num" in r.valores[i] ? verRazon(r.kind, r.valores[i].num) : null);

// ───── Formato y textos (sin base) ─────

test("los números salen sin floats y con su unidad", () => {
  assert.equal(verRazon("veces", 517n), "5.17");
  assert.equal(verRazon("veces", -5n), "-0.05");
  assert.equal(verRazon("pct", 194n), "19.4 %");
  assert.equal(verRazon("pct", -35n), "-3.5 %");
  assert.equal(verRazon("dias", 360n), "36.0 días");
  assert.equal(verRazon("monto", 12500000n), "125,000.00");
  assert.equal(verCambio("pct", 600n, 450n), "+15.0 pts");
  assert.equal(verCambio("veces", 150n, 200n), "-0.50");
  assert.equal(verCambio("dias", 360n, 360n), "0");
  assert.equal(verCambio("monto", 200000n, 100000n), "+1,000.00");
});

test("las observaciones se leen del formulario con su límite", () => {
  const t = leerTextos(fd({ liquidez_observaciones: "  Buena liquidez  ", actividad_sugerencias: "Cobrar más rápido", general: "Todo bien" }));
  assert.equal(t.liquidez.observaciones, "Buena liquidez");
  assert.equal(t.actividad.sugerencias, "Cobrar más rápido");
  assert.equal(t.endeudamiento.observaciones, "");
  assert.equal(t.general, "Todo bien");
  assert.equal(hayTextos(t), true);
  assert.equal(hayTextos(textosVacios()), false);
  assert.match(leerTextos(fd({ general: "x".repeat(MAX_TEXTO + 1) })), /pasa de 2000/);
  assert.deepEqual(normalizarTextos({ liquidez: { observaciones: 5 }, general: "ok", raro: 1 }).liquidez, { observaciones: "", sugerencias: "" });
  assert.equal(normalizarTextos(null).general, "");
  assert.equal(GRUPOS.length, 4);
});

test("los filtros: por defecto el año en curso y sin comparar; fechas malas se corrigen", () => {
  const f = leerFiltrosAnalisis({});
  assert.equal(f.comparar, "ninguno");
  assert.match(f.desde, /^\d{4}-01-01$/);
  assert.equal(leerFiltrosAnalisis({ comparar: "anio" }).comparar, "anio");
  assert.equal(leerFiltrosAnalisis({ comparar: "meses" }).comparar, "ninguno");
  const g = leerFiltrosAnalisis({ desde: "2026-05-10", hasta: "2026-03-31" });
  assert.ok(g.desde <= g.hasta);
});

// ───── Los datos y las razones (puras) ─────

// Un trimestre: ingresos 50,000; costo 20,000; utilidad 25,000; activos corrientes 155,000…
const CIFRAS = { ingresos: 5000000n, costo: 2000000n, utilidadNeta: 2500000n, activoCorriente: 15500000n, inventarios: 1000000n, cxc: 2000000n,
  activos: 15500000n, pasivoCorriente: 3000000n, pasivos: 3000000n, patrimonio: 12500000n };

test("son diez datos y cada razón dice cuáles usa", () => {
  assert.equal(CAMPOS.length, 10);
  const usados = new Set(DEFINICIONES.flatMap((r) => r.usa));
  assert.deepEqual(CAMPOS.map((c) => c.clave).filter((c) => !usados.has(c)), [], "ningún dato se pide de más");
});

test("lo escrito se lee con comas; el signo menos solo donde tiene sentido; vacío es sin dato", () => {
  const r = leerCifras(fd({ d0_ingresos: "1,500.50", d0_utilidadNeta: "-200", d0_inventarios: "0", d1_ingresos: "7" }), 0);
  assert.equal(r.ingresos, 150050n);
  assert.equal(r.utilidadNeta, -20000n);
  assert.equal(r.inventarios, 0n);
  assert.equal(r.costo, null);
  assert.equal(leerCifras(fd({ d1_ingresos: "7" }), 1).ingresos, 700n);
  assert.match(leerCifras(fd({ d0_activos: "-5" }), 0), /no puede ser negativo/);
  assert.match(leerCifras(fd({ d0_costo: "abc" }), 0), /no es válido/);
});

test("las razones con los datos completos, a mano", () => {
  const r = calcularRazones([columnaDe("T", "2026-01-01", "2026-03-31", CIFRAS)]);
  const v = (c) => texto(porNombre(r, c));
  assert.equal(v("corriente"), "5.17");           // 155,000 ÷ 30,000
  assert.equal(v("acida"), "4.83");               // (155,000 − 10,000) ÷ 30,000
  assert.equal(v("capital"), "125,000.00");
  assert.equal(v("deuda_total"), "30,000.00");
  assert.equal(v("endeudamiento"), "19.4 %");     // 30,000 ÷ 155,000
  assert.equal(v("deuda_patrimonio"), "0.24");    // 30,000 ÷ 125,000
  assert.equal(v("margen_bruto"), "60.0 %");      // 30,000 ÷ 50,000
  assert.equal(v("margen_neto"), "50.0 %");       // 25,000 ÷ 50,000
  assert.equal(v("roa"), "16.1 %");               // 25,000 ÷ 155,000
  assert.equal(v("roe"), "20.0 %");               // 25,000 ÷ 125,000
  assert.equal(v("dias_cobro"), "36.0 días");     // 20,000 × 90 ÷ 50,000
  assert.equal(v("rotacion_inventario"), "2.00"); // 20,000 ÷ 10,000
  assert.equal(v("rotacion_activos"), "0.32");    // 50,000 ÷ 155,000
});

test("si falta un dato no se calcula y dice cuál; los divisores en cero se explican", () => {
  const solo = calcularRazones([columnaDe("T", "2026-01-01", "2026-03-31", { ...cifrasVacias(), ingresos: 5000000n, costo: 2000000n })]);
  assert.equal(texto(porNombre(solo, "margen_bruto")), "60.0 %");
  assert.equal(porNombre(solo, "corriente").valores[0].motivo, "Falta: activos corrientes, pasivos corrientes");
  assert.equal(porNombre(solo, "margen_neto").valores[0].motivo, "Falta: utilidad neta");
  const r = calcularRazones([columnaDe("T", "2026-01-01", "2026-03-31", { ...CIFRAS, ingresos: 0n, utilidadNeta: -100000n, inventarios: 0n, activos: 1000000n,
    activoCorriente: 1000000n, pasivoCorriente: 0n, pasivos: 1500000n, patrimonio: -500000n })]);
  const motivo = (c) => porNombre(r, c).valores[0].motivo;
  assert.match(motivo("corriente"), /No hay pasivos corrientes/);
  assert.match(motivo("deuda_patrimonio"), /patrimonio es cero o negativo/);
  assert.match(motivo("roe"), /patrimonio es cero o negativo/);
  assert.match(motivo("margen_bruto"), /No hay ingresos/);
  assert.match(motivo("dias_cobro"), /No hay ingresos/);
  assert.match(motivo("rotacion_inventario"), /No tiene inventario/);
  assert.equal(texto(porNombre(r, "endeudamiento")), "150.0 %");
  assert.equal(texto(porNombre(r, "roa")), "-10.0 %", "una pérdida da rendimiento negativo");
});

test("avisa lo que no cuadra entre los datos", () => {
  assert.deepEqual(revisarCifras(columnaDe("T", "2026-01-01", "2026-03-31", CIFRAS)), []);
  assert.deepEqual(revisarCifras(columnaDe("T", "2026-01-01", "2026-03-31", cifrasVacias())), [], "sin datos no hay avisos");
  const a = revisarCifras(columnaDe("T", "2026-01-01", "2026-03-31", { ...CIFRAS, activoCorriente: 20000000n, pasivoCorriente: 4000000n, inventarios: 19000000n, cxc: 2000000n, patrimonio: 1n })).join(" ");
  for (const parte of [/no es igual/, /activos corrientes pasan/, /pasivos corrientes pasan/, /inventario más las cuentas/]) assert.match(a, parte);
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, empresa, firma;
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const guardar = (desde, hasta, cifras) => leer((tx) => guardarCifras(tx, { empresaId: empresa, usuarioId: ana, desde, hasta, cifras }));

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-af-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma análisis ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Análisis SRL', '130000077', ${firma}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
  }
});

test("los datos se guardan por período, se reemplazan y vaciarlos los quita", conBase, async () => {
  const vacio = await leer((tx) => armarAnalisis(tx, "2026-01-01", "2026-03-31", "ninguno"));
  assert.equal(vacio.sinDatos.length, 1);
  await guardar("2026-01-01", "2026-03-31", { ...CIFRAS, ingresos: 1n });
  await guardar("2026-01-01", "2026-03-31", CIFRAS);
  const g = await leer((tx) => cifrasGuardadas(tx, "2026-01-01", "2026-03-31"));
  assert.deepEqual(g.cifras, CIFRAS);
  assert.equal(g.por, "Ana");
  await guardar("2025-01-01", "2025-03-31", { ...cifrasVacias(), ingresos: 4000000n });
  await guardar("2025-01-01", "2025-03-31", cifrasVacias());
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM analisis_datos WHERE empresa_id = ${empresa}`;
  assert.equal(n, 1);
});

test("el comparativo usa lo escrito para el otro período y no inventa lo que falta", conBase, async () => {
  const sin = await leer((tx) => armarAnalisis(tx, "2026-01-01", "2026-03-31", "anio"));
  assert.equal(sin.columnas[1].hasta, "2025-03-31");
  assert.deepEqual(sin.sinDatos, [sin.columnas[1].titulo]);
  assert.match(porNombre(sin.razones, "margen_bruto").valores[1].motivo, /Falta/);
  await guardar("2025-01-01", "2025-03-31", { ...cifrasVacias(), ingresos: 4000000n, costo: 2000000n });
  const con = await leer((tx) => armarAnalisis(tx, "2026-01-01", "2026-03-31", "anio"));
  assert.deepEqual(con.sinDatos, []);
  assert.equal(texto(porNombre(con.razones, "margen_bruto"), 0), "60.0 %");
  assert.equal(texto(porNombre(con.razones, "margen_bruto"), 1), "50.0 %");
  assert.deepEqual(con.avisos, []);
});

test("los datos y las observaciones respetan el aislamiento por empresa", conBase, async () => {
  await sql.begin(async (tx) => {
    await tx`SET LOCAL ROLE contable_app`;
    await tx`SELECT set_config('app.empresa_id', '00000000-0000-0000-0000-000000000001', true)`;
    assert.equal((await tx`SELECT id FROM analisis_datos`).length, 0);
    assert.equal((await tx`SELECT id FROM analisis_observaciones`).length, 0);
  });
});

test("las observaciones se guardan por período y se reemplazan; el informe sale en PDF", conBase, async () => {
  assert.equal(hayTextos((await leer((tx) => observacionesDe(tx, "2026-01-01", "2026-03-31"))).textos), false);
  const t = textosVacios();
  t.liquidez = { observaciones: "Liquidez cómoda.", sugerencias: "Invertir el excedente." };
  t.general = "Buena posición.";
  await leer((tx) => guardarObservaciones(tx, { empresaId: empresa, usuarioId: ana, desde: "2026-01-01", hasta: "2026-03-31", textos: t }));
  t.general = "Buena posición, con atención a cobros.";
  await leer((tx) => guardarObservaciones(tx, { empresaId: empresa, usuarioId: ana, desde: "2026-01-01", hasta: "2026-03-31", textos: t }));
  const o = await leer((tx) => observacionesDe(tx, "2026-01-01", "2026-03-31"));
  assert.equal(o.textos.general, "Buena posición, con atención a cobros.");
  assert.equal(o.textos.liquidez.sugerencias, "Invertir el excedente.");
  assert.equal(o.por, "Ana");
  const otro = await leer((tx) => observacionesDe(tx, "2026-01-01", "2026-06-30"));
  assert.equal(hayTextos(otro.textos), false, "es por período");
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM analisis_observaciones WHERE empresa_id = ${empresa}`;
  assert.equal(n, 1);

  const { nombre, doc } = await leer((tx) => docAnalisis(tx, { empresaId: empresa, empresa: "Análisis SRL", rnc: "130000077", desde: "2026-01-01", hasta: "2026-03-31", comparar: "anio", preparadoPor: "Ana" }));
  assert.match(nombre, /^analisis-financiero-130000077-2026-03-31\.pdf$/);
  const todo = JSON.stringify(doc.content);
  for (const parte of ["Análisis financiero", "Datos usados", "155,000.00", "Razón corriente", "5.17", "Liquidez cómoda.", "Invertir el excedente.", "Buena posición, con atención a cobros.", "Los datos los escribió la firma"]) {
    assert.ok(todo.includes(parte), parte);
  }
  assert.ok(!todo.includes('"image"'), "sin logo en la ficha, el informe sale sin él");
});

test("el informe lleva el logo de la ficha del cliente", conBase, async () => {
  // PNG de 1×1 píxel.
  const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==", "base64");
  await leer((tx) => tx`INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, descripcion, subido_por)
    VALUES (${empresa}, 'empresa', ${empresa}, 'logo.png', 'image/png', ${png.length}, ${`af${marca}`}, ${png}, 'logo', ${ana})`);
  const { doc } = await leer((tx) => docAnalisis(tx, { empresaId: empresa, empresa: "Análisis SRL", rnc: null, desde: "2026-01-01", hasta: "2026-03-31", comparar: "ninguno", preparadoPor: "Ana" }));
  const imagen = JSON.stringify(doc.content).match(/"image":"(data:image\/png;base64,[^"]+)"/);
  assert.ok(imagen, "la imagen va en el informe");
  assert.equal(Buffer.from(imagen[1].split(",")[1], "base64").length, png.length);
});

test("el informe no deja pasar letras que el PDF no dibuja", conBase, async () => {
  const t = textosVacios();
  t.general = "Todo bien 😀 − listo";
  await leer((tx) => guardarObservaciones(tx, { empresaId: empresa, usuarioId: ana, desde: "2026-04-01", hasta: "2026-04-30", textos: t }));
  const { doc } = await leer((tx) => docAnalisis(tx, { empresaId: empresa, empresa: "Análisis ’SRL’", rnc: null, desde: "2026-04-01", hasta: "2026-04-30", comparar: "ninguno", preparadoPor: "Ana" }));
  const todo = JSON.stringify(doc.content);
  assert.ok(!todo.includes("😀") && !todo.includes("−"), "sin emojis ni signo menos de Unicode");
  assert.ok(todo.includes("Todo bien ?? - listo"), "cambiados por un signo que sí se dibuja");
  assert.ok(todo.includes("Análisis ’SRL’"), "las comillas y tildes normales se respetan");
});
