// Rediseño por menú, entrega B: igualas del 25 al 30 con pago del 1 al 5, verificación antes de enviar, cobro con estado de cuenta,
// pago con voucher, condiciones del cliente nuevo, lo esperado en el presupuesto y los avisos del ciclo. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { PDFDocument } from "pdf-lib";
import postgres from "postgres";
import { alertasDeEmpresa } from "../lib/alertas.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarCondiciones, leerCondiciones } from "../lib/condiciones.ts";
import { igualasPorCorreo } from "../lib/correo-facturas.ts";
import { tablaEstadoCuenta } from "../lib/estado-cuenta-cliente.ts";
import { fechaPago } from "../lib/igualas.ts";
import { igualasDelPeriodo, prepararIgualas, puedeEnviarse, verificarIguala } from "../lib/igualas-db.ts";
import { datosDe, deshacerEnvio, registrarEnvio } from "../lib/mensajes-db.ts";
import { registrarPagoConVoucher, repartirPago } from "../lib/pago-voucher.ts";
import { unirPdfs } from "../lib/pdf-unir.ts";
import { igualasEsperadas } from "../lib/presupuesto.ts";
import { emitir } from "../lib/ventas.ts";

test("el pago de una iguala vence el 5 del mes siguiente", () => {
  assert.equal(fechaPago("202611"), "2026-12-05");
  assert.equal(fechaPago("202612"), "2027-01-05");
});

test("el pago se reparte empezando por la factura más vieja y no pasa de lo marcado", () => {
  const f = [{ id: "b", vence: "2027-01-05", ncf: "B2", saldo: 100000n }, { id: "a", vence: "2026-12-05", ncf: "B1", saldo: 50000n }];
  assert.deepEqual(repartirPago(f, 70000n), [{ facturaId: "a", monto: 50000n }, { facturaId: "b", monto: 20000n }]);
  assert.deepEqual(repartirPago(f, 30000n), [{ facturaId: "a", monto: 30000n }]);
  assert.throws(() => repartirPago(f, 150001n), /pasa de lo pendiente/);
  assert.throws(() => repartirPago(f, 0n), /cuánto pagó/);
});

test("condiciones del cliente: sin monto no hay iguala; con monto pide servicio y día del 25 al 30", () => {
  const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
  const servicio = "11111111-1111-4111-8111-111111111111";
  assert.deepEqual(leerCondiciones(fd({}), "2026-12-01"), { iguala: null, usaAplicacion: false });
  assert.deepEqual(leerCondiciones(fd({ cond_usa_aplicacion: "on" }), "2026-12-01"), { iguala: null, usaAplicacion: true });
  assert.match(leerCondiciones(fd({ cond_monto: "5000" }), "2026-12-01"), /Elige el servicio/);
  assert.match(leerCondiciones(fd({ cond_monto: "5000", cond_servicio: servicio, cond_dia: "5" }), "2026-12-01"), /del 25 al 30/);
  assert.match(leerCondiciones(fd({ cond_monto: "abc", cond_servicio: servicio }), "2026-12-01"), /no es un monto/);
  assert.deepEqual(leerCondiciones(fd({ cond_monto: "5,000", cond_servicio: servicio, cond_incluidos: ["it1", "inventado"] }), "2026-12-01"),
    { iguala: { monto: "5000.00", servicioId: servicio, dia: 25, inicio: "2026-12-01", incluidos: ["it1"], diaPago: 5, cambio: null }, usaAplicacion: false });
});

test("juntar dos PDF conserva todas sus páginas en orden", async () => {
  const uno = async (n) => { const d = await PDFDocument.create(); for (let i = 0; i < n; i++) d.addPage([100 + n, 100]); return d.save(); };
  const junto = await PDFDocument.load(await unirPdfs([await uno(1), await uno(2)]));
  assert.deepEqual(junto.getPages().map((p) => p.getWidth()), [101, 102, 102]);
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, servicio, banco, nuevo, facturado, factura;

const padre = (c) => (c.length === 1 ? null : c.length === 2 ? c[0] : c.slice(0, -2));
const leer = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-cobros-${marca}@x.do`}, 'Ana Cobros', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma cobros ${marca}`}) RETURNING id`;
  await sql`SELECT crear_plantillas_tarea(${firma})`;
  await sql`SELECT crear_plantillas_mensaje(${firma})`;
  propia = await sql.begin(async (tx) => {
    const [{ id }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Cobros SRL', ${firma}) RETURNING id`;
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
  [{ id: nuevo }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Cliente Cobros SRL', '130000041', ${firma}) RETURNING id`;
  await leer(propia, async (tx) => {
    const [i] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Registros contables mensuales', 0, ${i.id}) RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B01', 1, 100, 1, '2028-12-31')`;
    [{ id: banco }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${propia}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("cronograma de cobros: facturar del 25 al 30, verificar, enviar el 30 y registrar el voucher del 1 al 5", conBase, async () => {
  const t = await sql`SELECT titulo, dia_desde, dia_hasta, seccion FROM plantillas_tarea WHERE firma_id = ${firma} AND seccion = 'empire' ORDER BY orden, dia_desde, dia_hasta, titulo`;
  assert.deepEqual(t.map((x) => [x.titulo, x.dia_desde, x.dia_hasta]), [
    ["Revisar igualas del mes, acuerdos especiales y vencimientos", 25, 27],
    ["Facturar las igualas y recurrentes (del 25 al 30)", 25, 30],
    ["Verificar las igualas antes de enviarlas", 25, 30],
    ["Enviar el cobro de la iguala con el estado de cuenta (WhatsApp)", 30, 30],
    ["Registrar el pago de la iguala con su voucher", 1, 5],
  ]);
});

test("al crear el cliente con sus condiciones queda su ficha y su iguala; fuera del 25 al 30 la base no la admite", conBase, async () => {
  const condiciones = { iguala: { monto: "10000.00", servicioId: servicio, dia: 28, inicio: "2026-12-01", incluidos: ["it1"], diaPago: 5, cambio: null }, usaAplicacion: false };
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    await tx`SET LOCAL ROLE contable_app`;
    await guardarCondiciones(tx, (e) => tx`SELECT set_config('app.empresa_id', ${e}, true)`, { clienteEmpresaId: nuevo, propiaId: propia, condiciones });
  });
  const [e] = await sql`SELECT tipo_cliente, dia_facturacion, to_char(fecha_inicio_contrato, 'YYYY-MM-DD') AS inicio FROM empresas WHERE id = ${nuevo}`;
  assert.deepEqual({ ...e }, { tipo_cliente: "iguala", dia_facturacion: 28, inicio: "2026-12-01" });
  const [a] = await leer(propia, (tx) => tx`SELECT a.cliente_id, a.monto::text, a.dia_facturacion, a.servicios_incluidos, c.empresa_vinculada_id AS vinculada
    FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id`);
  facturado = a.cliente_id;
  assert.deepEqual([a.monto, a.dia_facturacion, a.servicios_incluidos, a.vinculada], ["10000.00", 28, ["it1"], nuevo]);
  await assert.rejects(leer(propia, (tx) => tx`UPDATE acuerdos_cliente SET dia_facturacion = 5`), /dia_facturacion/);
});

test("la iguala vence el 5, no se envía sin verificar y al verificarla sale con la factura y el estado de cuenta", conBase, async () => {
  await leer(propia, (tx) => prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo: "202612", hoy: "2026-12-28", soloHastaHoy: true }));
  [{ id: factura }] = await leer(propia, (tx) => tx`SELECT id FROM facturas WHERE periodo = '202612'`);
  await leer(propia, (tx) => emitir(tx, { empresaId: propia, usuarioId: ana, facturaId: factura }));
  const [f] = await leer(propia, (tx) => tx`SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(vence, 'YYYY-MM-DD') AS vence, total::text FROM facturas WHERE id = ${factura}`);
  assert.deepEqual({ ...f }, { fecha: "2026-12-28", vence: "2027-01-05", total: "11800.00" });
  const pedir = () => leer(propia, (tx) => datosDe(tx, propia, { tipo: "factura", id: factura }));
  await assert.rejects(pedir(), /no está verificada/);
  assert.equal((await leer(propia, (tx) => igualasPorCorreo(tx, "202612"))).length, 0, "por correo tampoco sale");
  await leer(propia, (tx) => verificarIguala(tx, { empresaId: propia, usuarioId: ana, facturaId: factura }));
  assert.equal(await leer(propia, (tx) => puedeEnviarse(tx, factura)), true);
  assert.equal((await leer(propia, (tx) => igualasPorCorreo(tx, "202612"))).length, 1);
  const p = await pedir();
  assert.equal(p.enlace.tipo, "iguala");
  assert.match(p.enlace.titulo, /y estado de cuenta$/);
  assert.equal(p.datos.monto, "11,800.00");
  const [fila] = await leer(propia, (tx) => igualasDelPeriodo(tx, "202612"));
  assert.deepEqual([fila.verificada_por, fila.cobro_enviado, fila.saldo], ["Ana Cobros", null, "11800.00"]);
});

const avisos = async (hoy) => (await leer(propia, (tx) => alertasDeEmpresa(tx, { empresaId: propia, hoy, propia: true }))).map((a) => a.texto).filter((t) => /^Igualas de/.test(t));

test("avisos del ciclo: desde el 25 falta facturar o verificar; el 30, cobros por enviar; se van al enviarlos", conBase, async () => {
  assert.deepEqual(await avisos("2026-12-24"), [], "antes del 25 no avisa del mes en curso");
  assert.deepEqual(await avisos("2026-12-30"), ["Igualas de diciembre 2026: 1 cobro por enviar por WhatsApp"]);
  await leer(propia, async (tx) => {
    const p = await datosDe(tx, propia, { tipo: "factura", id: factura });
    await registrarEnvio(tx, { empresaId: propia, usuarioId: ana, clave: "cobro_iguala", nombre: "Cobro de iguala", texto: "Su factura: tokentokentokentokentoken", destino: "elegir",
      telefono: null, ref: { tipo: "factura", id: factura }, enlace: p.enlace, token: "tokentokentokentokentoken" });
  });
  assert.deepEqual(await avisos("2026-12-30"), []);
  const [enlace] = await leer(propia, (tx) => tx`SELECT tipo FROM enlaces_documento`);
  assert.equal(enlace.tipo, "iguala");
  assert.match((await avisos("2027-01-26")).join(" | "), /Igualas de enero 2027: falta 1 por facturar \(del 25 al 30\)/);
});

test("con el reporte del mes aprobado, el cobro lo lleva en el mismo enlace y queda enviado (5c); deshacer lo devuelve", conBase, async () => {
  await sql`INSERT INTO reportes_mensuales (empresa_id, periodo, estado, datos, aprobado_por) VALUES (${nuevo}, '202612', 'aprobado', ${sql.json({ mes: "diciembre 2026" })}, ${ana})`;
  const estado = async () => (await sql`SELECT estado FROM reportes_mensuales WHERE empresa_id = ${nuevo} AND periodo = '202612'`)[0].estado;
  await sql`DELETE FROM mensajes_enviados WHERE empresa_id = ${propia}`;
  const envio = await leer(propia, async (tx) => {
    const p = await datosDe(tx, propia, { tipo: "factura", id: factura });
    assert.match(p.enlace.titulo, /estado de cuenta y reporte de diciembre 2026$/);
    return registrarEnvio(tx, { empresaId: propia, usuarioId: ana, clave: "cobro_iguala", nombre: "Cobro de iguala", texto: "Su factura: otrotokenotrotokenotrotoken", destino: "elegir",
      telefono: null, ref: { tipo: "factura", id: factura }, enlace: p.enlace, token: "otrotokenotrotokenotrotoken" });
  });
  assert.equal(await estado(), "enviado");
  const [{ empresa }] = await leer(propia, async (tx) => {
    await deshacerEnvio(tx, { mensajeId: envio, usuarioId: ana, administrador: true });
    return tx`SELECT current_setting('app.empresa_id') AS empresa`;
  });
  assert.equal(empresa, propia, "después de tocar el reporte del cliente se vuelve a la empresa que factura");
  assert.equal(await estado(), "aprobado");
  // Se deja enviado otra vez, como lo dejó la prueba anterior.
  await leer(propia, async (tx) => {
    const p = await datosDe(tx, propia, { tipo: "factura", id: factura });
    await registrarEnvio(tx, { empresaId: propia, usuarioId: ana, clave: "cobro_iguala", nombre: "Cobro de iguala", texto: "Su factura: tercertokentercertoken1234", destino: "elegir",
      telefono: null, ref: { tipo: "factura", id: factura }, enlace: p.enlace, token: "tercertokentercertoken1234" });
  });
});

test("estado de cuenta y lo esperado en el presupuesto antes de que pague", conBase, async () => {
  const t = await leer(propia, (tx) => tablaEstadoCuenta(tx, facturado, "2027-01-08", { empresa: "Empire", generado: "hoy" }));
  assert.equal(t.titulo, "Estado de cuenta");
  assert.equal(t.filas[0][3], "Vencida hace 3 días");
  assert.deepEqual(t.filas.at(-1).filter(Boolean), ["Total pendiente RD$", "11800.00"]);
  assert.deepEqual(await leer(propia, (tx) => igualasEsperadas(tx, "202612")), { facturado: 1180000n, porCobrar: 1180000n });
});

test("el cliente pagó: sin voucher no; con voucher queda el recibo, baja la deuda y deja de esperarse", conBase, async () => {
  const pagar = (extra) => leer(propia, (tx) => registrarPagoConVoucher(tx, {
    empresaId: propia, usuarioId: ana, clienteId: facturado, facturaIds: [factura], fecha: "2027-01-04", forma: "transferencia", recibido: 500000n,
    retenciones: [], cuentaDestinoId: banco, referencia: "TRF-1", voucher: { nombre: "voucher.png", bytes: png }, ...extra,
  }));
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]);
  await assert.rejects(pagar({ voucher: null }), /Sube el voucher/);
  await assert.rejects(pagar({ voucher: { nombre: "nota.txt", bytes: new TextEncoder().encode("hola") } }), /foto \(JPG o PNG\) o un PDF/);
  await assert.rejects(pagar({ facturaIds: [] }), /Marca al menos una factura/);
  await assert.rejects(pagar({ recibido: 1180001n }), /pasa de lo pendiente/);
  const r = await pagar({});
  assert.equal(r.aplicado, 500000n);
  const [d] = await leer(propia, (tx) => tx`SELECT d.descripcion, d.nombre FROM documentos d JOIN cobros c ON c.id = d.entidad_id WHERE d.entidad = 'cobro' AND c.numero = ${r.numero}`);
  assert.deepEqual({ ...d }, { descripcion: "Voucher del pago", nombre: "voucher.png" });
  assert.deepEqual(await leer(propia, (tx) => igualasEsperadas(tx, "202612")), { facturado: 1180000n, porCobrar: 680000n });
  await pagar({ recibido: 680000n, voucher: { nombre: "voucher-2.png", bytes: new Uint8Array([...png, 4]) } });
  const [fila] = await leer(propia, (tx) => igualasDelPeriodo(tx, "202612"));
  assert.equal(fila.saldo, "0.00");
});
