import { deudaPorCliente } from "./cxc.ts";
import type { Tx } from "./db.ts";
import { cuentasPorConciliar } from "./conciliar.ts";
import { listarEmpleados } from "./empleados-gestion.ts";
import type { Celda, Tabla } from "./exportar.ts";
import { estadoDelMes, obligacionesActivas, vencimientos } from "./impuestos-mes.ts";
import { aCentavos, deCentavos, verFecha, verMonto } from "./montos.ts";
import { contraPresupuesto, dineroDe, moverMeses, nombreDeMes, sinPagarHasta, totalesDe, ultimosDoce, periodoDe, type MesDinero, type SinPagar } from "./negocio.ts";
import { calcularNomina, SMN_2026 } from "./nomina.ts";
import { bancosDelPresupuesto } from "./presupuesto-centro.ts";
import { revisionContable } from "./reportes-empire.ts";

// Fase 2, entrega 9: el Resumen de Contabilidad dice de un vistazo cómo va la firma. Solo lee: sale de la facturación, el presupuesto,
// los bancos, los impuestos y los empleados. Ingresos cobrados y gastos pagados, con las mismas reglas del presupuesto.

export type Impuesto = { concepto: string; fecha: string | null; monto: bigint | null; estado: string };
export type Resumen = {
  facturado: bigint; cobrado: bigint; gastos: bigint; presupuestado: bigint; ganancia: bigint; gananciaAnio: bigint;
  bancos: bigint; conciliadoHasta: string | null;
  categorias: { categoria: string; presupuesto: bigint; real: bigint }[];
  meses: MesDinero[];
  porCobrar: { total: bigint; vencido: bigint; porVencer: bigint; clientes: { cliente: string; saldo: bigint; diasAtraso: number }[] };
  porPagar: SinPagar[];
  impuestos: Impuesto[];
  nomina: { empleados: number; sinSueldo: number; sueldos: bigint; descuentos: bigint; neto: bigint };
  avisos: { texto: string; ruta: string }[];
};

export async function resumenContable(tx: Tx, d: { desde: string; hasta: string; hoy: string }): Promise<Resumen> {
  const mes = d.hasta.slice(0, 7);
  const meses: string[] = [];
  for (let m = d.desde.slice(0, 7); m <= mes; m = moverMeses(m, 1)) meses.push(m);
  const delAnio = Array.from({ length: Number(mes.slice(5, 7)) }, (_, i) => `${mes.slice(0, 4)}-${String(i + 1).padStart(2, "0")}`);
  const doce = ultimosDoce(periodoDe("mes", mes));
  const dinero = await dineroDe(tx, [...new Set([...meses, ...delAnio, ...doce])]);
  const t = totalesDe(dinero, meses);

  const [{ facturado }] = await tx<{ facturado: string }[]>`
    SELECT COALESCE(sum(round(total * tasa, 2) * CASE WHEN tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END), 0)::text AS facturado
      FROM facturas WHERE estado = 'emitida' AND NOT anulada AND fecha BETWEEN ${d.desde} AND ${d.hasta}`;

  const bancos = await bancosDelPresupuesto(tx, d.desde, d.hasta);
  const [{ hasta }] = await tx<{ hasta: string | null }[]>`
    SELECT to_char(GREATEST((SELECT max(hasta) FROM conciliaciones_hechas),
                            (SELECT max((to_date(periodo, 'YYYYMM') + interval '1 month - 1 day')::date) FROM cierres_conciliacion)), 'YYYY-MM-DD') AS hasta`;

  const deben = await deudaPorCliente(tx, d.hoy);
  const total = deben.reduce((a, x) => a + x.saldo, 0n);
  const vencido = deben.reduce((a, x) => a + x.tramos.slice(1).reduce((s, v) => s + v, 0n), 0n);

  const empleados = (await listarEmpleados(tx)).filter((e) => !e.salio);
  const conSueldo = empleados.filter((e) => e.sueldo && aCentavos(e.sueldo) > 0n);
  const nomina = calcularNomina({
    periodo: mes, proceso: "AM", smn: SMN_2026, srlVariable: 0n, rncEmpleador: "",
    filas: conSueldo.map((e) => ({
      nombre: e.nombre, cedula: e.cedula ?? "", salario: aCentavos(e.sueldo!), comisiones: 0n, vacaciones: 0n, otras: 0n, regalia: 0n,
      indemnizacion: 0n, pension: 0n, isrManual: null, tipoIngreso: "0001",
    })),
  }).totales;

  // Lo que se paga en ese mes son las declaraciones del mes anterior.
  const anterior = moverMeses(mes, -1).replace("-", "");
  const impuestos: Impuesto[] = (await estadoDelMes(tx, anterior, d.hoy)).declaraciones
    .filter((o) => o.formato === "IT-1" || o.formato === "IR-17")
    .map((o) => ({
      concepto: o.nombre, fecha: o.vence, monto: o.monto === null ? null : aCentavos(o.monto),
      estado: o.estado === "presentada" || o.estado === "en_cero" ? "Presentada" : o.estado === "vencida" ? "Vencida" : "Sin presentar",
    }));
  const tss = await tx<{ monto: string; fecha: string; estado: string }[]>`
    SELECT monto::text, to_char(fecha_limite, 'YYYY-MM-DD') AS fecha, estado FROM notificaciones_pago
     WHERE tipo = 'tss' AND to_char(fecha_limite, 'YYYY-MM') = ${mes} ORDER BY fecha_limite`;
  for (const n of tss) impuestos.push({ concepto: "TSS", fecha: n.fecha, monto: aCentavos(n.monto), estado: n.estado === "pagada" ? "Pagada" : "Sin pagar" });
  const { activas } = await obligacionesActivas(tx);
  const fechas = await vencimientos(tx, anterior, ["Anticipo", "TSS"]);
  if (!tss.length && empleados.length) impuestos.push({ concepto: "TSS", fecha: fechas.TSS ?? null, monto: null, estado: "Sin notificación cargada" });
  if (activas.has("anticipo")) impuestos.push({ concepto: "Anticipo de ISR", fecha: fechas.Anticipo ?? null, monto: null, estado: "Recordatorio" });

  const revision = await revisionContable(tx, d.hoy);
  const avisos = [
    ...(await cuentasPorConciliar(tx, d.hoy)).filter((c) => c.atrasada).map((c) => ({ texto: `Toca conciliar ${c.banco} · ${c.nombre}`, ruta: "conciliar" })),
    ...revision.porTerminar.filter((x) => x.ruta === "/bancos").map((x) => ({ texto: `${x.texto}: ${x.cuantos}`, ruta: x.ruta })),
    ...revision.sinAsiento.map((x) => ({ texto: `${x.texto}: ${x.cuantos}`, ruta: x.ruta })),
  ];

  return {
    facturado: aCentavos(facturado), cobrado: t.ingresos, gastos: t.gastos, presupuestado: t.presupuestado,
    ganancia: t.utilidad, gananciaAnio: totalesDe(dinero, delAnio).utilidad,
    bancos: bancos.reduce((a, b) => a + b.saldo, 0n), conciliadoHasta: hasta,
    categorias: contraPresupuesto(dinero, meses),
    meses: doce.map((m) => dinero.get(m)!),
    porCobrar: {
      total, vencido, porVencer: total - vencido,
      clientes: [...deben].sort((a, b) => (a.saldo > b.saldo ? -1 : 1)).slice(0, 5).map((x) => ({ cliente: x.cliente, saldo: x.saldo, diasAtraso: x.diasAtraso })),
    },
    porPagar: (await sinPagarHasta(tx, "9999-12-31", d.hoy)).slice(0, 8),
    impuestos,
    nomina: { empleados: empleados.length, sinSueldo: empleados.length - conSueldo.length, sueldos: nomina.bruto, descuentos: nomina.descuentos, neto: nomina.neto },
    avisos,
  };
}

export function tablaResumen(r: Resumen, d: { empresa: string; periodo: string; generado: string }): Tabla {
  const filas: Celda[][] = [];
  const negritas: number[] = [];
  const titulo = (t: string) => { negritas.push(filas.length); filas.push([t, "", ""]); };
  const fila = (concepto: string, detalle: string, monto: bigint | null) => filas.push([concepto, detalle, monto === null ? "" : deCentavos(monto)]);
  titulo("Cómo va");
  fila("Ingresos cobrados", `facturado ${verMonto(r.facturado)}`, r.cobrado);
  fila("Gastos pagados", `presupuestado ${verMonto(r.presupuestado)}`, r.gastos);
  fila("Ganancia del período", `en lo que va del año ${verMonto(r.gananciaAnio)}`, r.ganancia);
  fila("Dinero en bancos", r.conciliadoHasta ? `conciliado hasta ${verFecha(r.conciliadoHasta)}` : "sin conciliaciones", r.bancos);
  titulo("Presupuesto contra lo real");
  for (const c of r.categorias) fila(c.categoria, `presupuestado ${verMonto(c.presupuesto)}`, c.real);
  titulo("Últimos 12 meses");
  for (const m of r.meses) fila(nombreDeMes(m.mes), `gastos ${verMonto(m.gastos)}`, m.ingresos);
  titulo("Por cobrar (al día de hoy)");
  for (const c of r.porCobrar.clientes) fila(c.cliente, c.diasAtraso > 0 ? `${c.diasAtraso} días de atraso` : "", c.saldo);
  fila("Total por cobrar", `vencido ${verMonto(r.porCobrar.vencido)} · por vencer ${verMonto(r.porCobrar.porVencer)}`, r.porCobrar.total);
  titulo("Próximos pagos");
  for (const p of r.porPagar) fila(p.quien, `${verFecha(p.fecha)} · ${p.detalle}`, p.monto);
  titulo("Impuestos del mes");
  for (const i of r.impuestos) fila(i.concepto, [i.fecha ? verFecha(i.fecha) : "", i.estado].filter(Boolean).join(" · "), i.monto);
  titulo("Nómina del mes (estimada)");
  fila("Sueldos", `${r.nomina.empleados} empleados`, r.nomina.sueldos);
  fila("Descuentos", "", r.nomina.descuentos);
  fila("Neto", "", r.nomina.neto);
  return {
    titulo: "Resumen", empresa: d.empresa, detalle: d.periodo, generado: d.generado, filas, negritas,
    columnas: [{ titulo: "Concepto", ancho: 40 }, { titulo: "Detalle", ancho: 48 }, { titulo: "Monto (RD$)", num: true, ancho: 18 }],
  };
}
