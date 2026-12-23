import { deudaPorCliente } from "./cxc.ts";
import { comprasPendientesAl } from "./cxp.ts";
import type { Tx } from "./db.ts";
import type { Celda, Tabla } from "./exportar.ts";
import { aCentavos, deCentavos, verFecha, verMonto } from "./montos.ts";
import { cuentasFiscales, montosDelAnio, realDelAnio } from "./presupuesto.ts";
import { comprasPorPagar } from "./presupuesto-centro.ts";
import { ingresosPorCliente, listarDeudas, saldosDeBancos, type SaldoBanco } from "./presupuesto-metas.ts";
import { listarPendientes } from "./presupuesto-pendientes.ts";
import { saldosPorCuenta } from "./reportes.ts";

// Reconstrucción, entrega 4c: la reportería de Empire junta en un solo lugar quiénes deben, qué hay que pagar, los gastos del período y
// los estados financieros, y revisa que todo lo registrado haya llegado a la contabilidad. Solo lee.

export type PorPagar = { clase: "Suplidor" | "Gasto anotado" | "Cuota de deuda" | "Impuestos y TSS"; quien: string; detalle: string; fecha: string | null; monto: bigint };

export type ReporteEmpire = {
  deben: { cliente: string; facturas: number; saldo: bigint; diasAtraso: number }[];
  adelantado: bigint; // impuestos que Empire pagó por clientes y no le han devuelto
  totalDeben: bigint;
  porPagar: PorPagar[];
  totalPorPagar: bigint;
  gastos: { codigo: string; cuenta: string; monto: bigint }[];
  presupuesto: { concepto: string; presupuestado: bigint; real: bigint }[]; // del período, mes a mes sumado
  compras: { proveedor: string; facturas: number; monto: bigint }[]; // compras registradas en el período
  ingresosClientes: { cliente: string; cobrado: bigint }[];
  bancos: SaldoBanco[]; // lo que entró y salió de cada banco o caja en el período y con cuánto quedó
  resultado: { ingresos: bigint; costos: bigint; gastos: bigint; utilidad: bigint };
  situacion: { activos: bigint; pasivos: bigint; patrimonio: bigint };
};

const suma = <T>(l: T[], v: (x: T) => bigint) => l.reduce((s, x) => s + v(x), 0n);

// Lo que deben y hay que pagar es a «corte»; los gastos y el resultado son del período; la situación, al final del período.
export async function reporteEmpire(tx: Tx, d: { desde: string; hasta: string; corte: string }): Promise<ReporteEmpire> {
  const deben = (await deudaPorCliente(tx, d.corte)).map((x) => ({ cliente: x.cliente, facturas: x.facturas, saldo: x.saldo, diasAtraso: x.diasAtraso }));
  const [{ adelantado }] = await tx<{ adelantado: string }[]>`
    SELECT COALESCE(sum(monto), 0)::text AS adelantado FROM cargos_cliente WHERE estado = 'pendiente' AND fecha <= ${d.corte}`;

  const porPagar: PorPagar[] = [];
  for (const c of await comprasPorPagar(tx)) {
    porPagar.push({ clase: "Suplidor", quien: c.proveedor, detalle: `${c.ncf} · ${c.categoria}`, fecha: c.vence, monto: c.saldoPesos });
  }
  for (const g of await listarPendientes(tx)) {
    if (g.tipo === "oficina") porPagar.push({ clase: "Gasto anotado", quien: g.categoria ?? g.cuenta, detalle: g.descripcion ?? "", fecha: g.fecha, monto: g.monto });
  }
  for (const x of await listarDeudas(tx, d.corte)) {
    if (x.deNegocio && x.cuota) porPagar.push({ clase: "Cuota de deuda", quien: x.acreedor, detalle: x.cuota.atrasadas > 0 ? "con atraso" : "", fecha: x.cuota.fecha, monto: x.cuota.debe });
  }
  const fiscales = await cuentasFiscales(tx);
  const alCorte = await saldosPorCuenta(tx, d.corte, d.corte);
  for (const c of alCorte) {
    if (fiscales.has(c.id) && c.tipo === "pasivo" && -c.final > 0n) {
      porPagar.push({ clase: "Impuestos y TSS", quien: c.nombre, detalle: "según la contabilidad", fecha: null, monto: -c.final });
    }
  }
  porPagar.sort((a, b) => (a.fecha ?? "9999").localeCompare(b.fecha ?? "9999"));

  // Sin los asientos de cierre, para que un año cerrado siga mostrando en qué se gastó.
  const periodo = await saldosPorCuenta(tx, d.desde, d.hasta, true);
  const movido = (codigo: string) => { const c = periodo.find((x) => x.codigo === codigo); return c ? c.haber - c.debe : 0n; };
  const gastos = periodo
    .filter((c) => c.de_detalle && (c.tipo === "gasto" || c.tipo === "costo") && c.debe - c.haber !== 0n)
    .map((c) => ({ codigo: c.codigo, cuenta: c.nombre, monto: c.debe - c.haber }))
    .sort((a, b) => (a.monto > b.monto ? -1 : a.monto < b.monto ? 1 : a.codigo.localeCompare(b.codigo)));
  const ingresos = movido("4"), costos = -movido("5"), totalGastos = -movido("6");

  const alFinal = await saldosPorCuenta(tx, d.desde, d.hasta);
  const final = (codigo: string) => alFinal.find((x) => x.codigo === codigo)?.final ?? 0n;
  const activos = final("1"), pasivos = -final("2");
  const patrimonio = -(final("3") + final("4") + final("5") + final("6"));

  // Presupuestado contra real de los meses del período.
  const anio = Number(d.hasta.slice(0, 4)), meses = Array.from({ length: Number(d.hasta.slice(5, 7)) - Number(d.desde.slice(5, 7)) + 1 }, (_, i) => Number(d.desde.slice(5, 7)) + i);
  const montos = await montosDelAnio(tx, anio), real = await realDelAnio(tx, anio);
  const partidas = new Map<string, { concepto: string; presupuestado: bigint; real: bigint }>();
  const partida = (concepto: string) => {
    const k = concepto.trim().toUpperCase();
    const p = partidas.get(k) ?? { concepto, presupuestado: 0n, real: 0n };
    partidas.set(k, p);
    return p;
  };
  for (const [clave, monto] of montos) {
    const [lista, categoria, mes] = clave.split("|");
    if (lista !== "personal" && meses.includes(Number(mes))) partida(lista === "ahorro" ? "Ahorro" : lista === "deuda" ? "Pago de deudas" : categoria).presupuestado += monto;
  }
  for (const m of meses) {
    for (const [categoria, monto] of real[m - 1].oficina) partida(categoria).real += monto;
    if (real[m - 1].ahorro) partida("Ahorro").real += real[m - 1].ahorro;
    if (real[m - 1].deuda) partida("Pago de deudas").real += real[m - 1].deuda;
  }
  const presupuesto = [...partidas.values()].filter((p) => p.presupuestado || p.real).sort((a, b) => a.concepto.localeCompare(b.concepto, "es"));

  const compras = await tx<{ proveedor: string; facturas: number; monto: string }[]>`
    SELECT p.nombre AS proveedor, count(*)::int AS facturas,
           sum(round(c.total * c.tasa, 2) * CASE WHEN c.compra_origen_id IS NULL THEN 1 ELSE -1 END)::text AS monto
      FROM compras c JOIN proveedores p ON p.id = c.proveedor_id
     WHERE c.estado = 'registrada' AND NOT c.anulada AND c.fecha BETWEEN ${d.desde} AND ${d.hasta}
     GROUP BY p.id, p.nombre ORDER BY sum(c.total * c.tasa) DESC, p.nombre`;
  const porCliente = new Map<string, bigint>();
  for (const x of await ingresosPorCliente(tx, d.desde, d.hasta)) porCliente.set(x.cliente, (porCliente.get(x.cliente) ?? 0n) + x.cobrado);

  return {
    compras: compras.map((c) => ({ ...c, monto: aCentavos(c.monto) })),
    ingresosClientes: [...porCliente].map(([cliente, cobrado]) => ({ cliente, cobrado })).sort((a, b) => (a.cobrado > b.cobrado ? -1 : a.cobrado < b.cobrado ? 1 : 0)),
    bancos: await saldosDeBancos(tx, d.desde, d.hasta),
    presupuesto,
    deben, adelantado: aCentavos(adelantado), totalDeben: suma(deben, (x) => x.saldo) + aCentavos(adelantado),
    porPagar, totalPorPagar: suma(porPagar, (x) => x.monto),
    gastos, resultado: { ingresos, costos, gastos: totalGastos, utilidad: ingresos - costos - totalGastos },
    situacion: { activos, pasivos, patrimonio },
  };
}

export type Cuadre = { nombre: string; registro: bigint; contabilidad: bigint; ruta: string };
export type Revision = {
  sinAsiento: { texto: string; cuantos: number; ruta: string }[]; // documentos que no llegaron a la contabilidad
  porTerminar: { texto: string; cuantos: number; ruta: string }[]; // borradores y movimientos sin conciliar
  cuadres: Cuadre[]; // lo que dicen los documentos contra su cuenta contable
  deudasSinAsiento: { id: string; acreedor: string; monto: bigint; cuentaPrestamoId: string; prestamo: string }[];
};

export async function revisionContable(tx: Tx, corte: string): Promise<Revision> {
  const [n] = await tx<Record<string, number>[]>`
    SELECT
      (SELECT count(*) FROM facturas WHERE estado = 'emitida' AND NOT anulada AND asiento_id IS NULL)::int AS facturas,
      (SELECT count(*) FROM compras WHERE estado = 'registrada' AND NOT anulada AND asiento_id IS NULL)::int AS compras,
      (SELECT count(*) FROM cobros WHERE NOT anulado AND asiento_id IS NULL)::int AS cobros,
      (SELECT count(*) FROM pagos WHERE NOT anulado AND asiento_id IS NULL)::int AS pagos,
      (SELECT count(*) FROM anticipos WHERE NOT anulado AND asiento_id IS NULL)::int AS anticipos,
      (SELECT count(*) FROM facturas WHERE estado = 'borrador')::int AS b_facturas,
      (SELECT count(*) FROM compras WHERE estado = 'borrador')::int AS b_compras,
      (SELECT count(*) FROM asientos WHERE estado = 'borrador')::int AS b_asientos,
      (SELECT count(*) FROM movimientos_banco WHERE estado = 'pendiente' AND fecha <= ${corte})::int AS banco`;
  const lista = (filas: [string, number, string][]) => filas.filter(([, c]) => c > 0).map(([texto, cuantos, ruta]) => ({ texto, cuantos, ruta }));
  const sinAsiento = lista([
    ["Facturas emitidas sin asiento", n.facturas, "/facturas"], ["Compras registradas sin asiento", n.compras, "/compras"],
    ["Cobros sin asiento", n.cobros, "/cobros"], ["Pagos sin asiento", n.pagos, "/pagos"], ["Anticipos sin asiento", n.anticipos, "/anticipos"],
  ]);
  const porTerminar = lista([
    ["Facturas en borrador", n.b_facturas, "/facturas"], ["Compras en borrador", n.b_compras, "/compras"],
    ["Asientos en borrador", n.b_asientos, "/asientos?estado=borrador"], ["Movimientos del banco por conciliar", n.banco, "/bancos"],
  ]);

  const saldos = await saldosPorCuenta(tx, corte, corte);
  const configuradas = new Map((await tx<{ clave: string; cuenta_id: string }[]>`SELECT clave, cuenta_id FROM cuentas_empresa`).map((c) => [c.clave, c.cuenta_id]));
  const saldoDe = (ids: (string | undefined)[]) => saldos.filter((c) => ids.includes(c.id)).reduce((s, c) => s + c.final, 0n);
  const cuadres: Cuadre[] = [];
  const cuadre = (nombre: string, registro: bigint, contabilidad: bigint, ruta: string) => {
    if (registro !== 0n || contabilidad !== 0n) cuadres.push({ nombre, registro, contabilidad, ruta });
  };
  cuadre("Lo que deben los clientes", suma(await deudaPorCliente(tx, corte), (x) => x.saldo), saldoDe([configuradas.get("cxc")]), "/cxc");
  cuadre("Lo que se les debe a los suplidores", suma(await comprasPendientesAl(tx, corte), (x) => x.saldoPesos),
    -saldoDe([configuradas.get("cxp"), configuradas.get("cxp_exterior")]), "/cxp");
  const [{ anticipos }] = await tx<{ anticipos: string }[]>`
    SELECT COALESCE(sum(a.monto - COALESCE((SELECT sum(c.recibido) FROM cobros c WHERE c.anticipo_id = a.id AND NOT c.anulado AND c.fecha <= ${corte}), 0)), 0)::text AS anticipos
      FROM anticipos a WHERE NOT a.anulado AND a.fecha <= ${corte}`;
  cuadre("Anticipos de clientes sin aplicar", aCentavos(anticipos), -(saldos.find((c) => c.codigo === "210501")?.final ?? 0n), "/anticipos");
  const cargos = await tx<{ cuenta: string; total: string }[]>`
    SELECT cuenta_cargo_id AS cuenta, sum(monto)::text AS total FROM cargos_cliente WHERE estado = 'pendiente' AND fecha <= ${corte} GROUP BY 1`;
  cuadre("Impuestos adelantados por clientes", suma(cargos, (c) => aCentavos(c.total)), saldoDe(cargos.map((c) => c.cuenta)), "/cxc");

  // Las deudas del negocio, juntas por la cuenta del préstamo.
  const deudas = (await listarDeudas(tx, corte)).filter((x) => x.deNegocio && x.activa);
  const datos = await tx<{ id: string; cuenta: string; prestamo: string; asiento: boolean }[]>`
    SELECT d.id, d.cuenta_prestamo_id AS cuenta, c.codigo || ' · ' || c.nombre AS prestamo,
           (d.registrada OR (d.asiento_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM asientos r WHERE r.revierte_a = d.asiento_id AND r.estado = 'contabilizado'))) AS asiento
      FROM deudas_presupuesto d JOIN cuentas c ON c.id = d.cuenta_prestamo_id WHERE d.de_negocio AND d.activa`;
  const deCuenta = new Map(datos.map((x) => [x.id, x]));
  for (const cuenta of new Set(datos.map((x) => x.cuenta))) {
    const registro = suma(deudas.filter((x) => deCuenta.get(x.id)?.cuenta === cuenta), (x) => x.saldo);
    cuadre(`Deudas del negocio en ${datos.find((x) => x.cuenta === cuenta)!.prestamo}`, registro, -saldoDe([cuenta]), `/mayor?cuenta=${cuenta}`);
  }
  const deudasSinAsiento = deudas
    .filter((x) => deCuenta.get(x.id) && !deCuenta.get(x.id)!.asiento && x.inicial > 0n)
    .map((x) => ({ id: x.id, acreedor: x.acreedor, monto: x.inicial, cuentaPrestamoId: deCuenta.get(x.id)!.cuenta, prestamo: deCuenta.get(x.id)!.prestamo }));

  return { sinAsiento, porTerminar, cuadres, deudasSinAsiento };
}

// La misma información en una tabla, para bajarla en Excel o PDF.
export function tablaReporteEmpire(r: ReporteEmpire, d: { empresa: string; detalle: string; generado: string }): Tabla {
  const filas: Celda[][] = [];
  const negritas: number[] = [];
  const titulo = (texto: string) => { negritas.push(filas.length); filas.push([texto, "", "", ""]); };
  const total = (texto: string, monto: bigint) => { negritas.push(filas.length); filas.push([texto, "", "", deCentavos(monto)]); };
  const fila = (concepto: string, detalle: string, fecha: string | null, monto: bigint) => filas.push([concepto, detalle, fecha ? verFecha(fecha) : "", deCentavos(monto)]);

  titulo("Resultado del período");
  fila("Ingresos", "", null, r.resultado.ingresos);
  fila("(-) Costos", "", null, r.resultado.costos);
  fila("(-) Gastos", "", null, r.resultado.gastos);
  total(r.resultado.utilidad < 0n ? "Pérdida del período" : "Ganancia del período", r.resultado.utilidad);
  titulo("Situación al final del período");
  fila("Activos", "", null, r.situacion.activos);
  fila("Pasivos", "", null, r.situacion.pasivos);
  fila("Patrimonio", "", null, r.situacion.patrimonio);
  titulo("Presupuestado contra real");
  for (const p of r.presupuesto) fila(p.concepto, `presupuestado ${verMonto(p.presupuestado)}`, null, p.real);
  titulo("En qué se gastó");
  for (const g of r.gastos) fila(g.cuenta, g.codigo, null, g.monto);
  total("Total gastado", r.resultado.costos + r.resultado.gastos);
  titulo("Ingresos cobrados por cliente");
  for (const c of r.ingresosClientes) fila(c.cliente, "", null, c.cobrado);
  titulo("Compras por suplidor");
  for (const c of r.compras) fila(c.proveedor, `${c.facturas} ${c.facturas === 1 ? "factura" : "facturas"}`, null, c.monto);
  titulo("Flujo de caja por banco");
  for (const b of r.bancos) fila(b.nombre, `entró ${verMonto(b.entradas)} · salió ${verMonto(b.salidas)} · saldo`, null, b.saldo);
  titulo("Quiénes deben");
  for (const c of r.deben) fila(c.cliente, `${c.facturas} ${c.facturas === 1 ? "factura" : "facturas"}${c.diasAtraso > 0 ? ` · ${c.diasAtraso} días de atraso` : ""}`, null, c.saldo);
  if (r.adelantado > 0n) fila("Impuestos adelantados por clientes", "sin devolver", null, r.adelantado);
  total("Total por cobrar", r.totalDeben);
  titulo("Qué hay que pagar");
  for (const p of r.porPagar) fila(p.quien, [p.clase, p.detalle].filter(Boolean).join(" · "), p.fecha, p.monto);
  total("Total por pagar", r.totalPorPagar);

  return {
    titulo: "Reporte de la contabilidad", empresa: d.empresa, detalle: d.detalle, generado: d.generado, filas, negritas,
    columnas: [{ titulo: "Concepto", ancho: 44 }, { titulo: "Detalle", ancho: 40 }, { titulo: "Fecha", ancho: 14 }, { titulo: "Monto (RD$)", num: true, ancho: 18 }],
  };
}

// El período que se pide: un mes o el año hasta ese mes.
export function periodoReporte(mes: string | undefined, periodo: string | undefined, hoy: string) {
  const m = /^\d{4}-(0[1-9]|1[0-2])$/.test(mes ?? "") ? mes! : hoy.slice(0, 7);
  const anio = periodo === "anio";
  const hasta = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).toISOString().slice(0, 10);
  return { mes: m, anio, desde: anio ? `${m.slice(0, 4)}-01-01` : `${m}-01`, hasta };
}
