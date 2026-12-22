// Reconstrucción, entrega 9a: «Reportes del negocio». Los ingresos son lo cobrado y los gastos lo pagado, y las cifras tienen que ser las
// mismas del presupuesto. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { conEmpresas, db } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { aXlsx } from "../lib/exportar.ts";
import { generarYCobrar } from "../lib/facturar-trabajo.ts";
import { reporteClientes, reporteCobros, reporteOrigen, tablaClientes, tablaCobros, tablaOrigen } from "../lib/negocio-clientes.ts";
import { REPORTES_EQUIPO, reporteEquipo, tablaEquipo } from "../lib/negocio-equipo.ts";
import { aConsulta, cambio, comparaciones, lasPrimeras, leerConsulta, moverPeriodo, periodoDe, ultimosDoce } from "../lib/negocio.ts";
import {
  ingresosConRentabilidad, reporteDescuentos, reporteGastos, reporteResumen, tablaDescuentos, tablaGastos, tablaIngresos, tablaResumen,
} from "../lib/negocio-reportes.ts";
import { guardarMonto, ingresosDelAnio, realDelAnio, sembrarCategorias, sumar, totalIngresos } from "../lib/presupuesto.ts";
import { anotarIngreso, crearPartida } from "../lib/presupuesto-partidas.ts";
import { agregarPendiente } from "../lib/presupuesto-pendientes.ts";
import { registrarSalida } from "../lib/salidas.ts";

const hoy = "2026-12-07";
const diciembre = periodoDe("mes", "2026-12");

test("el período: un mes, su trimestre o su año, sin perder el mes elegido", () => {
  assert.deepEqual([diciembre.desde, diciembre.hasta, diciembre.nombre], ["2026-12-01", "2026-12-31", "diciembre 2026"]);
  const t = periodoDe("trimestre", "2027-02");
  assert.deepEqual([t.desde, t.hasta, t.meses, t.nombre], ["2027-01-01", "2027-03-31", ["2027-01", "2027-02", "2027-03"], "enero a marzo 2027"]);
  assert.equal(periodoDe("mes", t.ancla).desde, "2027-02-01");
  assert.equal(periodoDe("anio", "2027-02").hasta, "2027-12-31");
  assert.equal(moverPeriodo(periodoDe("mes", "2027-01"), -1).desde, "2026-12-01");
  assert.equal(moverPeriodo(t, 1).desde, "2027-04-01");
});

test("se compara contra el período anterior y contra el mismo del año pasado (en un año, una sola vez)", () => {
  assert.deepEqual(comparaciones(diciembre).map((c) => c.periodo.desde), ["2026-11-01", "2025-12-01"]);
  assert.deepEqual(comparaciones(periodoDe("trimestre", "2027-01")).map((c) => c.periodo.desde), ["2026-10-01", "2026-01-01"]);
  assert.deepEqual(comparaciones(periodoDe("anio", "2027-05")).map((c) => c.periodo.desde), ["2026-01-01"]);
  assert.deepEqual(cambio(11250n, 10000n), { texto: "+12.5 %", sube: true });
  assert.deepEqual(cambio(5000n, 10000n), { texto: "-50.0 %", sube: false });
  assert.deepEqual(cambio(5000n, -10000n), { texto: "+150.0 %", sube: true });
  assert.equal(cambio(5000n, 0n), null);
  assert.deepEqual([ultimosDoce(diciembre)[0], ultimosDoce(diciembre)[11]], ["2026-01", "2026-12"]);
});

test("lo que viene en la dirección se lee con cuidado", () => {
  const cliente = "11111111-2222-3333-4444-555555555555";
  const { periodo, filtro } = leerConsulta({ p: "trimestre", m: "2027-02", cliente, tipo: "por_trabajo" }, hoy);
  assert.deepEqual([periodo.tipo, periodo.desde, filtro.clienteId, filtro.tipoCliente], ["trimestre", "2027-01-01", cliente, "por_trabajo"]);
  assert.equal(aConsulta(periodo, filtro), `p=trimestre&m=2027-02&cliente=${cliente}&tipo=por_trabajo`);
  const malo = leerConsulta({ p: "siglo", m: "2027-13", cliente: "'; DROP", tipo: "constructor" }, hoy);
  assert.deepEqual([malo.periodo.tipo, malo.periodo.desde, malo.filtro], ["mes", "2026-12-01", { clienteId: null, tipoCliente: null }]);
});

test("en la gráfica van las primeras y las demás juntas, sin perder ni un centavo", () => {
  const partes = Array.from({ length: 12 }, (_, i) => ({ clave: String(i), nombre: `C${i}`, monto: BigInt(1200 - i * 100) }));
  const g = lasPrimeras(partes, 8);
  assert.equal(g.length, 8);
  assert.equal(g[7].nombre, "Los demás (5)");
  assert.equal(g.reduce((s, p) => s + p.monto, 0n), partes.reduce((s, p) => s + p.monto, 0n));
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
const foto = { nombre: "voucher.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3]) };
let ana, firma, propia, servicio, caja, banco, pagaMedio, pagaTodo, noPaga;

const en = (id, fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${id}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const cliente = (nombre) => crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha((() => { const f = new FormData(); f.append("nombre", nombre); return f; })()) });
const facturarYCobrar = async (empresaId, venta, monto) => {
  const [{ id: solicitud }] = await en(empresaId, (tx) => tx`
    INSERT INTO solicitudes (empresa_id, origen, tipo, servicio_id, descripcion, creado_por) VALUES (${empresaId}, 'llamada', 'servicio', ${servicio}, 'Acta de asamblea', ${ana}) RETURNING id`);
  await conEmpresas((tx, cambia) => generarYCobrar(tx, cambia, {
    empresaId, propiaId: propia, solicitudId: solicitud, usuarioId: ana, hoy, autoriza: true, puedeEmitir: true, pideAprobacion: false,
    venta: { servicioId: servicio, precio: "", descuento: "", motivo: "", sinItbis: false, ...venta },
    abono: { monto, forma: "transferencia", cuentaId: caja, referencia: null, voucher: foto },
  }));
};
const deFacturacion = async (empresaId) => (await en(propia, (tx) => tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${empresaId}`))[0].id;
const ingresos = async (filtro = { clienteId: null, tipoCliente: null }) => ingresosConRentabilidad({
  firmaId: firma, propiaId: propia, periodo: diciembre, filtro,
  empresas: await sql`SELECT id, nombre, activa, estado_cliente, id = ${propia} AS propia FROM empresas WHERE firma_id = ${firma}`,
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-negocio-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma negocio ${marca}`, rnc: null, usuarioId: ana }));
  propia = await cliente("Empire Negocio SRL");
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(propia, async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    [{ id: banco }] = await tx`SELECT id FROM cuentas WHERE codigo = '110103'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id, grupo) VALUES (${propia}, 'Acta de asamblea', 1000, ${itbis}, 'otros') RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
    await sembrarCategorias(tx, propia);
  });
  pagaMedio = await cliente("Cliente Medio SRL");
  pagaTodo = await cliente("Cliente Todo SRL");
  noPaga = await cliente("Cliente Cero SRL");
  await sql`UPDATE empresas SET tipo_cliente = 'por_trabajo' WHERE id = ${pagaMedio}`;

  // Cobrado en diciembre: 500 de una factura de 1,180; 1,062 de una con 10 % de descuento; y 300 de un ingreso sin factura.
  await facturarYCobrar(pagaMedio, {}, 50000n);
  await facturarYCobrar(pagaTodo, { descuento: "10%", motivo: "Cliente de muchos años" }, 106200n);
  await en(propia, async (tx) => {
    await crearPartida(tx, propia, "ingreso", "Talleres");
    const [{ id }] = await tx`SELECT id FROM presupuesto_categorias WHERE lista = 'ingreso' AND nombre = 'Talleres'`;
    await anotarIngreso(tx, propia, ana, { partidaId: id, monto: 30000n, fecha: "2026-12-05", bancoId: banco });
    // Gastado: 800 de alquiler con 1,000 presupuestados. Anotado sin pagar: 250.
    await guardarMonto(tx, propia, 2026, 12, "oficina", "Alquiler local", 100000n);
    await registrarSalida(tx, propia, ana, { tipo: "oficina", fecha: "2026-12-03", origenId: banco, destinoId: "", monto: 80000n, categoria: "Alquiler local" });
    await agregarPendiente(tx, propia, ana, { tipo: "oficina", fecha: "2026-12-20", categoria: "Alquiler local", descripcion: "Mantenimiento", monto: 25000n, cuentaId: "" });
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
    await db().end();
  }
});

test("el resumen dice lo mismo que el presupuesto", conBase, async () => {
  const r = await en(propia, (tx) => reporteResumen(tx, diciembre));
  const presupuesto = await en(propia, async (tx) => ({ ingresos: totalIngresos((await ingresosDelAnio(tx, 2026))[11]), gastos: sumar((await realDelAnio(tx, 2026))[11].oficina) }));
  assert.deepEqual([r.totales.ingresos, r.totales.gastos], [presupuesto.ingresos, presupuesto.gastos]);
  assert.deepEqual([r.totales.ingresos, r.totales.gastos, r.totales.utilidad], [186200n, 80000n, 106200n]);
  assert.equal(r.porServicio.reduce((s, x) => s + x.monto, 0n), r.totales.ingresos, "por servicio suma todo");
  assert.deepEqual(r.porCliente.map((c) => [c.nombre, c.monto]), [["Cliente Todo SRL", 106200n], ["Cliente Medio SRL", 50000n]]);
  assert.equal(r.descontado, 10000n);
  assert.equal(r.meses.length, 12);
  assert.equal(r.antes[0].totales.ingresos, 0n);
});

test("ingresos y gastos: presupuesto contra lo real, lo que quedó sin pagar y los bancos", conBase, async () => {
  const r = await en(propia, (tx) => reporteGastos(tx, diciembre, hoy));
  const alquiler = r.categorias.find((c) => c.categoria === "Alquiler local");
  assert.deepEqual([alquiler.presupuesto, alquiler.real], [100000n, 80000n]);
  assert.deepEqual(r.sinPagar.map((x) => [x.monto, x.fecha]), [[25000n, "2026-12-20"]]);
  assert.equal(r.totalSinPagar, 25000n);
  assert.equal(r.bancos.find((b) => b.id === banco).saldo, 30000n - 80000n);
  // Lo que vence después del período no sale en un período anterior.
  assert.equal((await en(propia, (tx) => reporteGastos(tx, periodoDe("mes", "2026-11"), hoy))).sinPagar.length, 0);
});

test("ingresos: por cliente, tipo y servicio; el cliente que no pagó sale en cero", conBase, async () => {
  const r = await ingresos();
  assert.equal(r.total, 186200n);
  assert.deepEqual(r.clientes.map((c) => [c.cliente, c.cobrado]), [["Cliente Todo SRL", 106200n], ["Cliente Medio SRL", 50000n], ["Cliente Cero SRL", 0n]]);
  assert.equal(r.sinCliente, 30000n);
  assert.deepEqual(r.porTipoServicio.map((s) => [s.nombre, s.monto]), [["Otros", 156200n], ["Otros ingresos (banco y asientos)", 30000n]]);
  assert.ok(r.servicios.some((s) => s.nombre === "Talleres" && s.monto === 30000n));
  assert.equal(r.hayCostoHora, false);
  assert.equal(r.rentabilidad.get(pagaTodo).costo, null);
});

test("los filtros por cliente y por tipo de cliente", conBase, async () => {
  const uno = await ingresos({ clienteId: await deFacturacion(pagaTodo), tipoCliente: null });
  assert.deepEqual([uno.total, uno.sinCliente, uno.clientes.length], [106200n, 0n, 1]);
  const tipo = await ingresos({ clienteId: null, tipoCliente: "por_trabajo" });
  assert.deepEqual([tipo.total, tipo.clientes.map((c) => c.cliente)], [50000n, ["Cliente Medio SRL"]]);
  const cero = await ingresos({ clienteId: await deFacturacion(noPaga), tipoCliente: null });
  assert.deepEqual([cero.total, cero.clientes.map((c) => c.cobrado)], [0n, [0n]]);
});

test("descuentos: cuánto, a quién y quién lo autorizó", conBase, async () => {
  const r = await en(propia, (tx) => reporteDescuentos(tx, diciembre, { clienteId: null, tipoCliente: null }));
  assert.equal(r.descuentos.length, 1);
  const [d] = r.descuentos;
  assert.deepEqual([d.cliente, d.descuento, d.antes, d.autorizo, d.motivo], ["Cliente Todo SRL", 10000n, 100000n, "Ana", "Cliente de muchos años"]);
  const medio = await deFacturacion(pagaMedio); // antes de abrir la transacción: la prueba usa una sola conexión
  const otro = await en(propia, (tx) => reporteDescuentos(tx, diciembre, { clienteId: medio, tipoCliente: null }));
  assert.equal(otro.descuentos.length, 0);
});

test("los cuatro reportes se bajan en Excel", conBase, async () => {
  const enc = { empresa: "Empire", detalle: "diciembre", generado: "Ana" };
  const r = await ingresos();
  const tablas = [
    await en(propia, async (tx) => tablaResumen(await reporteResumen(tx, diciembre), enc)),
    await en(propia, async (tx) => tablaGastos(await reporteGastos(tx, diciembre, hoy), enc)),
    tablaIngresos(r, enc, r.rentabilidad),
    await en(propia, async (tx) => tablaDescuentos(await reporteDescuentos(tx, diciembre, { clienteId: null, tipoCliente: null }), enc)),
  ];
  for (const t of tablas) {
    assert.ok(t.filas.every((f) => f.length === t.columnas.length), `${t.titulo}: cada fila con todas sus columnas`);
    assert.ok((await aXlsx(t)).length > 1000);
  }
});

// ---------- Entrega 9b: cobros, clientes y cómo llegan ----------

const sinFiltro = { clienteId: null, tipoCliente: null };
const empresasDeLaFirma = () => sql`
  SELECT id, nombre, activa, estado_cliente, tipo_cliente, como_llego, referido_por, id = ${propia} AS propia,
         to_char(creada AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS creada, to_char(fecha_inicio_contrato, 'YYYY-MM-DD') AS fecha_inicio_contrato
    FROM empresas WHERE firma_id = ${firma}`;

test("cobros: facturado, cobrado, pendiente y cuánto tarda cada uno", conBase, async () => {
  const activas = new Set([pagaMedio, pagaTodo, noPaga]);
  const r = await en(propia, (tx) => reporteCobros(tx, diciembre, sinFiltro, hoy, activas));
  assert.deepEqual([r.facturado, r.cobrado, r.pendiente], [224200n, 156200n, 68000n]);
  assert.deepEqual(r.filas.map((f) => [f.cliente, f.facturado, f.cobrado, f.pendiente, f.promedio]), [
    ["Cliente Medio SRL", 118000n, 50000n, 68000n, null],
    ["Cliente Todo SRL", 106200n, 106200n, 0n, 0],
    ["Cliente Cero SRL", 0n, 0n, 0n, null],
  ]);
  assert.deepEqual([r.facturas.length, r.promesas.length, r.suspensiones.length, r.promedio], [2, 0, 0, 0]);
  assert.equal(r.meses.at(-1).facturado, r.facturado);
  const medio = await deFacturacion(pagaMedio);
  const uno = await en(propia, (tx) => reporteCobros(tx, diciembre, { clienteId: medio, tipoCliente: null }, hoy, activas));
  assert.deepEqual([uno.facturado, uno.filas.length], [118000n, 1]);
});

test("cobros: una promesa que no se cumplió sale con las veces que se cobró", conBase, async () => {
  const medio = await deFacturacion(pagaMedio);
  await en(propia, (tx) => tx`INSERT INTO notas_cobro (empresa_id, cliente_id, fecha, nota, seguimiento, promesa, creado_por)
    VALUES (${propia}, ${medio}, '2026-12-08', 'Paga el viernes', '2026-12-11', true, ${ana})`);
  const r = await en(propia, (tx) => reporteCobros(tx, diciembre, sinFiltro, "2026-12-20", new Set()));
  assert.deepEqual(r.promesas, [{ cliente: "Cliente Medio SRL", fecha: "2026-12-11", nota: "Paga el viernes" }]);
  assert.equal(r.filas.find((f) => f.clienteId === medio).incumplidas, 1);
  assert.equal(r.facturas[0].veces, 1);
});

test("clientes: por tipo, nuevos, los que pasaron a fijo y los que se fueron", conBase, async () => {
  await sql`UPDATE empresas SET tipo_cliente = 'iguala' WHERE id = ${pagaTodo}`;
  await sql`UPDATE empresas SET activa = false WHERE id = ${noPaga}`;
  await sql`UPDATE empresas SET fecha_inicio_contrato = '2026-12-02' WHERE id = ${pagaMedio}`;
  const [{ mes }] = await sql`SELECT to_char(now() AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM') AS mes`;
  const pedir = async (periodo) => reporteClientes({
    periodo, filtro: sinFiltro, empresas: await empresasDeLaFirma(), suspendidas: new Map(), facturacion: await en(propia, (tx) => tx`SELECT id, nombre, empresa_vinculada_id AS empresa_id FROM clientes`),
  });
  // Los cambios quedan en el historial con la fecha de hoy de la computadora.
  const r = await pedir(periodoDe("mes", mes));
  assert.equal(r.activos, 2);
  assert.deepEqual(r.porTipo.filter((t) => t.cuantos).map((t) => [t.clave, t.cuantos]), [["iguala", 1], ["por_trabajo", 1]]);
  assert.deepEqual(r.pasaronAFijo.map((c) => c.id), [pagaTodo]);
  assert.deepEqual(r.salieron.map((c) => c.id), [noPaga]);
  assert.deepEqual(r.inactivos.map((c) => c.id), [noPaga]);
  assert.ok((await pedir(diciembre)).nuevos.some((c) => c.id === pagaMedio && c.fecha === "2026-12-02"));
  assert.equal((await pedir(periodoDe("mes", "2020-01"))).pasaronAFijo.length, 0);
});

test("cómo llegan: por vía, quién refirió y cuánto factura cada una", conBase, async () => {
  await sql`UPDATE empresas SET como_llego = 'referido', referido_por = 'Juan  Pérez' WHERE id = ${pagaTodo}`;
  await sql`UPDATE empresas SET como_llego = 'referido', referido_por = 'juan pérez' WHERE id = ${pagaMedio}`;
  const empresas = await empresasDeLaFirma();
  const r = await en(propia, (tx) => reporteOrigen(tx, diciembre, sinFiltro, empresas));
  assert.deepEqual(r.vias.map((v) => [v.clave, v.clientes, v.facturado]), [["referido", 2, 224200n], ["sin", 1, 0n]]);
  assert.deepEqual([r.referidores.length, r.referidores[0].clientes.length, r.referidores[0].facturado], [1, 2, 224200n]);
});

test("cobros, clientes y cómo llegan se bajan en Excel", conBase, async () => {
  const enc = { empresa: "Empire", detalle: "diciembre", generado: "Ana" };
  const empresas = await empresasDeLaFirma();
  const tablas = [
    tablaCobros(await en(propia, (tx) => reporteCobros(tx, diciembre, sinFiltro, hoy, new Set())), enc),
    tablaClientes(await reporteClientes({ periodo: diciembre, filtro: sinFiltro, empresas, suspendidas: new Map(), facturacion: [] }), enc),
    tablaOrigen(await en(propia, (tx) => reporteOrigen(tx, diciembre, sinFiltro, empresas)), enc),
  ];
  for (const t of tablas) {
    assert.ok(t.filas.every((f) => f.length === t.columnas.length), t.titulo);
    assert.ok((await aXlsx(t)).length > 1000);
  }
});

// ---------- Entrega 9c: el trabajo del equipo ----------

const hoyReal = async () => (await sql`SELECT to_char(now() AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS d`)[0].d;
const equipo = async (reporte, filtro = sinFiltro) => {
  const h = await hoyReal();
  return reporteEquipo(reporte, {
    firmaId: firma, propiaId: propia, periodo: periodoDe("mes", h.slice(0, 7)), filtro, hoy: h, empresas: await empresasDeLaFirma(),
    facturacion: await en(propia, (tx) => tx`SELECT id, nombre, empresa_vinculada_id AS empresa_id FROM clientes`),
  });
};
const cifra = (v, etiqueta) => v.cifras.find((c) => c.etiqueta === etiqueta).valor;
const tabla = (v, titulo) => v.tablas.find((x) => x.titulo === titulo);

test("solicitudes y trámites: cuántos, cuáles se atrasaron y en qué paso", conBase, async () => {
  await en(pagaMedio, async (tx) => {
    const [{ id }] = await tx`INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por)
      VALUES (${pagaMedio}, 'dgii', 'Cambio de domicilio', '2020-01-01', '2020-02-01', ${ana}) RETURNING id`;
    await tx`INSERT INTO pendientes_tramite (empresa_id, tramite_id, orden, texto, creado_por) VALUES (${pagaMedio}, ${id}, 1, 'Depositar en la DGII', ${ana})`;
  });
  const v = await equipo("solicitudes");
  assert.equal(cifra(v, "Solicitudes"), 2);
  assert.equal(cifra(v, "Solicitudes atrasadas"), 0, "sin fecha pedida no hay atraso");
  assert.equal(cifra(v, "Trámites atrasados"), 1);
  assert.deepEqual(tabla(v, "Trámites atrasados").filas, [["Cliente Medio SRL", "Cambio de domicilio", "01/02/2020", "Depositar en la DGII"]]);
});

test("agenda: lo realizado, lo pendiente y lo que está en espera", conBase, async () => {
  const h = await hoyReal();
  const poner = (titulo, estado, extra = false) => sql`INSERT INTO tareas (firma_id, titulo, desde, hasta, periodo, tipo, estado, responsable_id, hecha_por, hecha_en, creado_por)
    VALUES (${firma}, ${titulo}, ${h}, ${h}, ${h.slice(0, 7)}, 'asignada', ${estado}, ${ana}, ${extra ? ana : null}, ${extra ? new Date() : null}, ${ana})`;
  await poner("Llamar", "hecha", true);
  await poner("Enviar acta", "pendiente");
  await poner("Esperar firma", "en_espera");
  const v = await equipo("agenda");
  assert.deepEqual([cifra(v, "Realizado"), cifra(v, "Pendiente"), cifra(v, "En espera")], [1, 1, 1]);
  assert.deepEqual(tabla(v, "Por persona").filas, [["Ana", 1, 1, 1]]);
});

test("mensajes e impuestos: por cliente, y presentada a tiempo o tarde", conBase, async () => {
  const [{ id: factura }] = await en(propia, async (tx) => tx`SELECT f.id FROM facturas f JOIN clientes c ON c.id = f.cliente_id WHERE c.empresa_vinculada_id = ${pagaTodo}`);
  await en(propia, (tx) => tx`INSERT INTO mensajes_enviados (empresa_id, clave, nombre, texto, destino, enviado_por, ref_tipo, ref_id)
    VALUES (${propia}, 'envio_factura', 'Envío de factura', 'Hola', 'elegir', ${ana}, 'factura', ${factura})`);
  const m = await equipo("mensajes");
  assert.equal(cifra(m, "Mensajes enviados"), 1);
  assert.deepEqual(tabla(m, "Por cliente").filas[0], ["Cliente Todo SRL", 1]);

  await en(pagaTodo, (tx) => tx`INSERT INTO envios_dgii (empresa_id, formato, periodo, en_cero, huella, registros, enviado_por)
    VALUES (${pagaTodo}, '606', '202001', true, 'x', 0, ${ana})`);
  const i = await equipo("impuestos");
  assert.deepEqual([cifra(i, "Declaraciones presentadas"), cifra(i, "Tarde")], [1, 1]);
});

test("por cliente: todo lo que se le hizo, y el detalle al elegirlo", conBase, async () => {
  const v = await equipo("trabajo");
  const fila = tabla(v, "Cliente por cliente").filas.find((f) => f[0] === "Cliente Todo SRL");
  assert.deepEqual(fila.slice(4, 6), [1, 1], "una declaración y un mensaje");
  const uno = await equipo("trabajo", { clienteId: await deFacturacion(pagaTodo), tipoCliente: null });
  assert.equal(tabla(uno, "Cliente por cliente").filas.length, 1);
  assert.ok(tabla(uno, "Lo que se le hizo a Cliente Todo SRL"));
});

test("los cinco reportes del equipo se bajan en Excel", conBase, async () => {
  for (const r of Object.keys(REPORTES_EQUIPO)) {
    const t = tablaEquipo(r, await equipo(r), { empresa: "Empire", detalle: "mes", generado: "Ana" });
    assert.ok(t.filas.every((f) => f.length === t.columnas.length), r);
    assert.ok((await aXlsx(t)).length > 1000);
  }
});
