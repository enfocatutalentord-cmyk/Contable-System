// Rediseño por menú, entrega A: la fecha de arranque de la firma («todo se maneja desde diciembre») y el cliente inactivo sin iguala.
// Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { alertasDeEmpresa } from "../lib/alertas.ts";
import { antesDelArranque } from "../lib/arranque.ts";
import { cambiarActivo } from "../lib/ficha.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { avisosDe, listarAcuerdos, listarRecurrentes, prepararIgualas, prepararRecurrenteAhora, prepararRecurrentes } from "../lib/igualas-db.ts";
import { estadoDelMes } from "../lib/impuestos-mes.ts";
import { generarTareas, tareasDelMes } from "../lib/tareas.ts";

test("lo que vence antes del arranque se corta; el mismo día y después, no; sin fecha no se corta nada", () => {
  assert.equal(antesDelArranque("2026-11-30", "2026-12-01"), true);
  assert.equal(antesDelArranque("2026-12-01", "2026-12-01"), false);
  assert.equal(antesDelArranque("2026-12-15", "2026-12-01"), false);
  assert.equal(antesDelArranque("2020-01-01", null), false);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let cal, ana, firma, otraFirma, propia, cliente, saliente, ajena, servicio, facturado, plantilla;

const padre = (c) => (c.length === 1 ? null : c.length === 2 ? c[0] : c.slice(0, -2));
const comoFirma = (fn) => sql.begin(async (tx) => { await tx`SELECT set_config('app.usuario_id', ${ana}, true)`; return fn(tx); });
const leer = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const arrancar = (fecha) => sql`UPDATE firmas SET fecha_arranque = ${fecha} WHERE id = ${firma}`;

before(async () => {
  if (!sql) return;
  cal = await import("../lib/calendario-fiscal.ts");
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-arranque-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma arranque ${marca}`}) RETURNING id`;
  await sql`SELECT crear_plantillas_tarea(${firma})`;
  await sql`SELECT crear_calendario_fiscal(${firma})`;
  propia = await sql.begin(async (tx) => {
    const [{ id }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Arranque SRL', ${firma}) RETURNING id`;
    await tx`SELECT set_config('app.empresa_id', ${id}, true)`;
    const ids = new Map();
    for (const [codigo, n] of CATALOGO_RD) {
      const [c] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${id}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6}) RETURNING id`;
      ids.set(codigo, c.id);
    }
    await tx`SELECT configurar_cuentas_empresa(${id})`;
    await tx`SELECT configurar_tributaria(${id})`;
    return id;
  });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  [{ id: cliente }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id, creada) VALUES ('Cliente Arranque SRL', '130000041', ${firma}, '2026-01-01') RETURNING id`;
  [{ id: saliente }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Cliente Saliente SRL', ${firma}) RETURNING id`;
  [{ id: otraFirma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Otra firma arranque ${marca}`}) RETURNING id`;
  [{ id: ajena }] = await sql`INSERT INTO empresas (nombre, firma_id) VALUES ('Ajena Arranque SRL', ${otraFirma}) RETURNING id`;
  await leer(cliente, (tx) => tx`INSERT INTO obligaciones_empresa (empresa_id, clave, activa) VALUES (${cliente}, 'f606', true), (${cliente}, 'ir2', true)`);
  await leer(propia, async (tx) => {
    const [i] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Iguala contable mensual', 5000, ${i.id}) RETURNING id`;
    [{ id: facturado }] = await tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${saliente}`;
    await tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion)
      VALUES (${propia}, ${facturado}, 'normal', ${servicio}, 5000, '2025-12-10', 30)`;
    [{ id: plantilla }] = await tx`INSERT INTO facturas_recurrentes (empresa_id, cliente_id, nombre, frecuencia, proxima, lineas)
      VALUES (${propia}, ${facturado}, 'Mensualidad', 'mensual', '2026-10-05',
              ${tx.json([{ servicioId: servicio, descripcion: "Mensualidad", cantidad: "1.0000", precio: "100.00", impuestoIds: [i.id], unidadId: null }])}) RETURNING id`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${propia}`;
    await sql`DELETE FROM empresas WHERE firma_id IN (${firma}, ${otraFirma})`;
    await sql`DELETE FROM firmas WHERE id IN (${firma}, ${otraFirma})`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

const alertas = async (hoy) => (await leer(cliente, (tx) => alertasDeEmpresa(tx, { empresaId: cliente, hoy, propia: false }))).map((a) => a.texto);

test("alertas: sin arranque avisa lo viejo; con arranque no salen el IR-2 de 2025 ni lo que vencía antes, y sí lo de noviembre", conBase, async () => {
  await arrancar(null);
  const sin = await alertas("2026-11-14");
  assert.ok(sin.some((t) => /^IR-2 del ejercicio 2025 sin presentar/.test(t)), sin.join(" | "));
  assert.ok(sin.some((t) => /^606 de octubre sin presentar/.test(t)));
  assert.ok(sin.some((t) => /No ha enviado documentos/.test(t)));
  await arrancar("2026-12-01");
  const nov = await alertas("2026-11-14");
  assert.ok(!nov.some((t) => /IR-2|606 de octubre|No ha enviado documentos|Reporte mensual/.test(t)), nov.join(" | "));
  assert.ok(nov.some((t) => /Factura electrónica obligatoria/.test(t)), "lo que sigue pendiente hoy sí se avisa");
  const dic = await alertas("2026-12-14");
  assert.ok(dic.some((t) => /^606 de noviembre sin presentar: vence el 15\/12\/2026/.test(t)), dic.join(" | "));
  assert.ok(dic.some((t) => /No ha enviado documentos/.test(t)));
  assert.ok(!dic.some((t) => /IR-2 del ejercicio 2025/.test(t)));
});

test("calendario: no arrastra como atrasado lo que vencía antes del arranque", conBase, async () => {
  const ver = () => cal.calendarioDeFirma(firma, [{ id: cliente, nombre: "Cliente Arranque SRL", creada: "2026-01-01" }], "2026-12", "2026-12-02");
  await arrancar(null);
  assert.ok((await ver()).some((e) => e.titulo === "606 de octubre 2026" && e.estado === "vencido"));
  await arrancar("2026-12-01");
  const ev = await ver();
  assert.ok(ev.some((e) => e.titulo === "606 de noviembre 2026" && e.fecha === "2026-12-15"));
  assert.ok(!ev.some((e) => e.fecha < "2026-12-01"), ev.map((e) => `${e.titulo} ${e.fecha}`).join(" | "));
});

test("Impuestos del mes: octubre queda fuera, noviembre se trabaja y lo ya presentado se conserva", conBase, async () => {
  await arrancar("2026-12-01");
  const mes = (periodo) => leer(cliente, (tx) => estadoDelMes(tx, periodo, "2026-12-02"));
  const octubre = await mes("202610");
  assert.deepEqual(octubre.declaraciones, []);
  assert.deepEqual(octubre.anteriores, ["606"]);
  assert.equal(octubre.listo, true, "no queda nada por hacer en ese mes");
  const noviembre = await mes("202611");
  assert.deepEqual(noviembre.declaraciones.map((d) => [d.formato, d.estado]), [["606", "pendiente"]]);
  assert.equal(noviembre.listo, false);
  await leer(cliente, (tx) => tx`INSERT INTO envios_dgii (empresa_id, formato, periodo, en_cero, huella, registros, enviado_por) VALUES (${cliente}, '606', '202610', true, 'h', 0, ${ana})`);
  assert.deepEqual((await mes("202610")).declaraciones.map((d) => [d.formato, d.estado]), [["606", "en_cero"]]);
});

test("tareas del mes: no se crean ni se listan las que terminaban antes del arranque", conBase, async () => {
  await arrancar(null);
  assert.ok((await comoFirma((tx) => generarTareas(tx, firma, "2026-10"))) > 0);
  await arrancar("2026-12-01");
  assert.equal(await comoFirma((tx) => generarTareas(tx, firma, "2026-11")), 0);
  assert.equal((await comoFirma((tx) => tareasDelMes(tx, firma, "2026-10", "firma"))).length, 0, "las de octubre ya creadas no se muestran");
  assert.ok((await comoFirma((tx) => generarTareas(tx, firma, "2026-12"))) > 0);
});

const preparar = (periodo, hoy) => leer(propia, (tx) => prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo, hoy, soloHastaHoy: false }));

test("un cliente inactivo o retirado no genera iguala ni avisos del acuerdo; al reactivarlo vuelve", conBase, async () => {
  for (const cambio of [() => sql`UPDATE empresas SET activa = false WHERE id = ${saliente}`, () => sql`UPDATE empresas SET activa = true, estado_cliente = 'retirado' WHERE id = ${saliente}`]) {
    await cambio();
    assert.deepEqual(await preparar("202611", "2026-11-30"), { creadas: 0, yaEstaban: 0, gratis: [], errores: [], inactivos: ["Cliente Saliente SRL"], noFijos: [] });
    const acuerdos = await leer(propia, (tx) => listarAcuerdos(tx));
    assert.equal(acuerdos[0].cliente_inactivo, true);
    assert.deepEqual(avisosDe(acuerdos, "2026-11-30"), [], "tampoco avisa del aniversario");
  }
  await sql`UPDATE empresas SET estado_cliente = 'en_cero' WHERE id = ${saliente}`;
  assert.equal((await preparar("202611", "2026-11-30")).creadas, 1, "«en cero» sigue siendo cliente");
});

test("recurrentes: al inactivo no se le prepara y la fecha avanza, para no cobrar de golpe al reactivarlo", conBase, async () => {
  await sql`UPDATE empresas SET activa = false, estado_cliente = 'activo' WHERE id = ${saliente}`;
  await assert.rejects(leer(propia, (tx) => prepararRecurrenteAhora(tx, { empresaId: propia, usuarioId: ana, recurrenteId: plantilla, hoy: "2026-11-30" })), /inactivo en la firma/);
  const r = await leer(propia, (tx) => prepararRecurrentes(tx, { empresaId: propia, usuarioId: ana, hoy: "2026-11-30" }));
  assert.deepEqual([r.creadas, r.inactivos], [0, ["Mensualidad"]]);
  const [p] = await leer(propia, (tx) => listarRecurrentes(tx));
  assert.deepEqual([p.proxima, p.cliente_inactivo], ["2026-12-05", true]);
  await sql`UPDATE empresas SET activa = true WHERE id = ${saliente}`;
  assert.equal((await leer(propia, (tx) => prepararRecurrentes(tx, { empresaId: propia, usuarioId: ana, hoy: "2026-12-05" }))).creadas, 1);
});

test("aislamiento: una empresa de otra firma no puede preguntar por los clientes de Empire ni toma su fecha", conBase, async () => {
  await sql`UPDATE empresas SET activa = false WHERE id = ${saliente}`;
  const [{ x }] = await leer(ajena, (tx) => tx`SELECT cliente_inactivo_en_firma(${facturado}) AS x`);
  assert.equal(x, false);
  const [{ a }] = await leer(ajena, (tx) => tx`SELECT arranque_firma()::text AS a`);
  assert.equal(a, null, "cada firma tiene la suya");
});

test("desde la lista se inactiva y se activa un cliente; las empresas de la dueña no se tocan", conBase, async () => {
  const inactivo = () => leer(propia, async (tx) => (await tx`SELECT cliente_inactivo_en_firma(${facturado}) AS x`)[0].x);
  const estado = async () => (await sql`SELECT activa, estado_cliente FROM empresas WHERE id = ${saliente}`)[0];
  assert.equal(await leer(saliente, (tx) => cambiarActivo(tx, saliente, false)), true);
  assert.equal((await estado()).activa, false);
  assert.equal(await inactivo(), true, "inactivo: sin iguala ni avisos");
  assert.equal(await leer(saliente, (tx) => cambiarActivo(tx, saliente, true)), true);
  assert.equal((await estado()).activa, true);
  assert.equal(await inactivo(), false);
  await sql`UPDATE empresas SET estado_cliente = 'retirado' WHERE id = ${saliente}`;
  await leer(saliente, (tx) => cambiarActivo(tx, saliente, true));
  assert.deepEqual({ ...(await estado()) }, { activa: true, estado_cliente: "activo" }, "al activarlo deja de estar retirado");
  assert.equal(await leer(propia, (tx) => cambiarActivo(tx, propia, false)), false);
  assert.equal((await sql`SELECT activa FROM empresas WHERE id = ${propia}`)[0].activa, true);
});
