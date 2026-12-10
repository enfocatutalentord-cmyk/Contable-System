import { conEmpresa, db, type Tx } from "./db.ts";
import type { Celda, Tabla } from "./exportar.ts";
import { aCentavos, deCentavos, verFecha } from "./montos.ts";
import {
  agrupar, clientesDeLaFacturacion, comparaciones, contraPresupuesto, descuentosDe, dineroDe, ingresosDetalle, nombreDeMes, nombreTipoCliente,
  pasaFiltro, saldoDeCadaBanco, SIN_TIPO, sinPagarHasta, totalesDe, ultimosDoce, type Filtro, type Ingreso, type PeriodoNegocio,
} from "./negocio.ts";
import { estadoPartida } from "./presupuesto.ts";
import { costoDe, rentabilidadPorCliente } from "./rentabilidad.ts";

// Los cuatro reportes del negocio (entrega 9a). Cada uno arma sus datos una sola vez: la pantalla, el Excel y el PDF salen de lo mismo.

const suma = <T>(l: T[], v: (x: T) => bigint) => l.reduce((s, x) => s + v(x), 0n);
const mesesDe = (p: PeriodoNegocio) => [...new Set([...p.meses, ...ultimosDoce(p), ...comparaciones(p).flatMap((c) => c.periodo.meses)])];

export async function reporteResumen(tx: Tx, p: PeriodoNegocio) {
  const dinero = await dineroDe(tx, mesesDe(p));
  const ingresos = await ingresosDetalle(tx, p, dinero);
  const descuentos = (await descuentosDe(tx, p)).filter((d) => d.moneda === "DOP");
  const antes = [];
  for (const c of comparaciones(p)) {
    antes.push({ ...c, totales: totalesDe(dinero, c.periodo.meses), descontado: suma((await descuentosDe(tx, c.periodo)).filter((d) => d.moneda === "DOP"), (d) => d.descuento) });
  }
  return {
    totales: totalesDe(dinero, p.meses), antes,
    meses: ultimosDoce(p).map((m) => dinero.get(m)!),
    porServicio: agrupar(ingresos, (x) => x.tipoServicio, (x) => x.tipoServicio, (x) => x.monto),
    porCliente: agrupar(ingresos.filter((x) => x.clienteId), (x) => x.clienteId!, (x) => x.cliente, (x) => x.monto),
    porGasto: contraPresupuesto(dinero, p.meses).filter((g) => g.real !== 0n),
    descontado: suma(descuentos, (d) => d.descuento),
    bancos: await saldoDeCadaBanco(tx, p),
  };
}

export async function reporteGastos(tx: Tx, p: PeriodoNegocio, hoy: string) {
  const dinero = await dineroDe(tx, mesesDe(p));
  const sinPagar = await sinPagarHasta(tx, p.hasta, hoy);
  return {
    totales: totalesDe(dinero, p.meses),
    antes: comparaciones(p).map((c) => ({ ...c, totales: totalesDe(dinero, c.periodo.meses) })),
    meses: ultimosDoce(p).map((m) => dinero.get(m)!),
    categorias: contraPresupuesto(dinero, p.meses),
    sinPagar, totalSinPagar: suma(sinPagar, (x) => x.monto),
    bancos: await saldoDeCadaBanco(tx, p),
  };
}

export type FilaCliente = { clienteId: string; cliente: string; empresaId: string | null; tipoCliente: string | null; cobrado: bigint; antes: bigint };

// «activos»: las empresas cliente de la firma a las que hoy se les trabaja. Salen aunque no hayan pagado nada: un cliente en cero se tiene que ver.
export async function reporteIngresos(tx: Tx, p: PeriodoNegocio, filtro: Filtro, activos: Set<string>) {
  const dinero = await dineroDe(tx, mesesDe(p));
  const todos = await ingresosDetalle(tx, p, dinero);
  const ingresos = todos.filter((x) => pasaFiltro(x, filtro));
  const comparar = comparaciones(p);
  const antes: { texto: string; periodo: PeriodoNegocio; ingresos: Ingreso[]; total: bigint }[] = [];
  for (const c of comparar) {
    const l = (await ingresosDetalle(tx, c.periodo, dinero)).filter((x) => pasaFiltro(x, filtro));
    antes.push({ ...c, ingresos: l, total: suma(l, (x) => x.monto) });
  }
  const facturacion = await clientesDeLaFacturacion(tx);
  const filas = new Map<string, FilaCliente>();
  for (const c of facturacion) {
    const x = { clienteId: c.id, tipoCliente: c.tipo_cliente };
    if (c.empresa_id && activos.has(c.empresa_id) && pasaFiltro(x, filtro)) {
      filas.set(c.id, { ...x, cliente: c.nombre, empresaId: c.empresa_id, cobrado: 0n, antes: 0n });
    }
  }
  const fila = (x: Ingreso) => {
    const f = filas.get(x.clienteId!) ?? { clienteId: x.clienteId!, cliente: x.cliente, empresaId: x.empresaId, tipoCliente: x.tipoCliente, cobrado: 0n, antes: 0n };
    filas.set(x.clienteId!, f);
    return f;
  };
  for (const x of ingresos) if (x.clienteId) fila(x).cobrado += x.monto;
  for (const x of antes[0].ingresos) if (x.clienteId && (filas.has(x.clienteId) || x.monto !== 0n)) fila(x).antes += x.monto;
  const clientes = [...filas.values()].sort((a, b) => (a.cobrado === b.cobrado ? a.cliente.localeCompare(b.cliente) : a.cobrado > b.cobrado ? -1 : 1));
  const servicios = agrupar(ingresos, (x) => `${x.tipoServicio}|${x.servicio}`, (x) => x.servicio, (x) => x.monto)
    .map((s) => ({ ...s, tipo: s.clave.split("|")[0] }));
  return {
    total: suma(ingresos, (x) => x.monto), sinCliente: suma(ingresos.filter((x) => !x.clienteId), (x) => x.monto), antes, clientes, servicios,
    porCliente: agrupar(ingresos.filter((x) => x.clienteId), (x) => x.clienteId!, (x) => x.cliente, (x) => x.monto),
    porTipoCliente: agrupar(ingresos.filter((x) => x.clienteId), (x) => x.tipoCliente ?? SIN_TIPO, (x) => nombreTipoCliente(x.tipoCliente), (x) => x.monto),
    porTipoServicio: agrupar(ingresos, (x) => x.tipoServicio, (x) => x.tipoServicio, (x) => x.monto),
    opciones: facturacion,
  };
}

// El reporte de ingresos con lo que deja cada cliente: lo cobrado menos el tiempo anotado en su bitácora por el costo de la hora.
// «empresas»: las de la firma que ve la persona (clientesDeFirma).
export async function ingresosConRentabilidad(d: {
  firmaId: string; propiaId: string; periodo: PeriodoNegocio; filtro: Filtro;
  empresas: { id: string; nombre: string; activa: boolean; estado_cliente: string; propia: boolean }[];
}) {
  const clientes = d.empresas.filter((c) => !c.propia);
  const activos = new Set(clientes.filter((c) => c.activa && c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto").map((c) => c.id));
  const r = await conEmpresa(d.propiaId, (tx) => reporteIngresos(tx, d.periodo, d.filtro, activos));
  const [{ costo_hora }] = await db()<{ costo_hora: string | null }[]>`SELECT costo_hora::text FROM firmas WHERE id = ${d.firmaId}`;
  const costoHora = costo_hora === null ? null : aCentavos(costo_hora);
  const enElReporte = new Set(r.clientes.map((c) => c.empresaId));
  const filas = await rentabilidadPorCliente(d.propiaId, clientes.filter((c) => enElReporte.has(c.id)),
    { desde: d.periodo.desde, hasta: d.periodo.hasta, etiqueta: d.periodo.nombre }, costoHora);
  // El costo de un cliente sin tiempo anotado es cero, no «sin dato»; sin costo de la hora no hay ninguno.
  const tiempo = new Map(filas.map((f) => [f.empresaId, f.minutos]));
  const rentabilidad = new Map<string, { minutos: number; costo: bigint | null }>();
  for (const id of enElReporte) {
    if (id) rentabilidad.set(id, { minutos: tiempo.get(id) ?? 0, costo: costoHora === null ? null : costoDe(tiempo.get(id) ?? 0, costoHora) });
  }
  return { ...r, rentabilidad, hayCostoHora: costoHora !== null };
}

export async function reporteDescuentos(tx: Tx, p: PeriodoNegocio, filtro: Filtro) {
  const lista = async (periodo: PeriodoNegocio) => (await descuentosDe(tx, periodo)).filter((d) => pasaFiltro(d, filtro));
  const descuentos = await lista(p);
  const enPesos = descuentos.filter((d) => d.moneda === "DOP");
  const antes = [];
  for (const c of comparaciones(p)) antes.push({ ...c, total: suma((await lista(c.periodo)).filter((d) => d.moneda === "DOP"), (d) => d.descuento) });
  return {
    descuentos, antes,
    total: suma(enPesos, (d) => d.descuento), antesDeDescontar: suma(enPesos, (d) => d.antes),
    otraMoneda: descuentos.length - enPesos.length,
    porCliente: agrupar(enPesos, (d) => d.clienteId, (d) => d.cliente, (d) => d.descuento),
    porQuien: agrupar(enPesos, (d) => d.autorizo ?? "", (d) => d.autorizo ?? "Sin dato de quién", (d) => d.descuento),
    opciones: await clientesDeLaFacturacion(tx),
  };
}

// ---------- Para bajarlos en Excel o PDF ----------

type Encabezado = { empresa: string; detalle: string; generado: string };

// Una tabla con secciones: cada título va en negrita y las columnas son las mismas en todo el documento.
function hoja(titulo: string, enc: Encabezado, columnas: Tabla["columnas"]) {
  const filas: Celda[][] = [];
  const negritas: number[] = [];
  const poner = (...celdas: Celda[]) => { filas.push(Array.from({ length: columnas.length }, (_, i) => celdas[i] ?? "")); };
  return {
    seccion: (texto: string, ...celdas: Celda[]) => { negritas.push(filas.length); poner(texto, ...celdas); },
    fila: poner,
    tabla: (): Tabla => ({ titulo, ...enc, columnas, filas, negritas }),
  };
}

const COLUMNAS_DINERO = [{ titulo: "Concepto", ancho: 40 }, { titulo: "Ingresos", num: true }, { titulo: "Gastos", num: true }, { titulo: "Utilidad", num: true }];

export function tablaResumen(r: Awaited<ReturnType<typeof reporteResumen>>, enc: Encabezado): Tabla {
  const h = hoja("Resumen del negocio", enc, COLUMNAS_DINERO);
  h.seccion("El período", deCentavos(r.totales.ingresos), deCentavos(r.totales.gastos), deCentavos(r.totales.utilidad));
  for (const c of r.antes) h.fila(`Comparado: ${c.texto}`, deCentavos(c.totales.ingresos), deCentavos(c.totales.gastos), deCentavos(c.totales.utilidad));
  h.seccion("Mes por mes");
  for (const m of r.meses) h.fila(nombreDeMes(m.mes), deCentavos(m.ingresos), deCentavos(m.gastos), deCentavos(m.utilidad));
  h.seccion("De dónde vino el dinero");
  for (const s of r.porServicio) h.fila(s.nombre, deCentavos(s.monto));
  h.seccion("Quiénes pagaron");
  for (const c of r.porCliente) h.fila(c.nombre, deCentavos(c.monto));
  h.seccion("En qué se gastó");
  for (const g of r.porGasto) h.fila(g.categoria, "", deCentavos(g.real));
  h.seccion("Descuentos dados", deCentavos(r.descontado));
  return h.tabla();
}

export function tablaGastos(r: Awaited<ReturnType<typeof reporteGastos>>, enc: Encabezado): Tabla {
  const h = hoja("Ingresos y gastos", enc, [
    { titulo: "Concepto", ancho: 40 }, { titulo: "Detalle", ancho: 30 }, { titulo: "Ingresos o presupuesto", num: true, ancho: 20 }, { titulo: "Gastos", num: true }, { titulo: "Utilidad o diferencia", num: true, ancho: 20 },
  ]);
  h.seccion("Mes por mes");
  for (const m of r.meses) h.fila(nombreDeMes(m.mes), "", deCentavos(m.ingresos), deCentavos(m.gastos), deCentavos(m.utilidad));
  h.seccion("El período", "", deCentavos(r.totales.ingresos), deCentavos(r.totales.gastos), deCentavos(r.totales.utilidad));
  h.seccion("Presupuesto contra lo gastado");
  for (const c of r.categorias) h.fila(c.categoria, estadoPartida(c.presupuesto, c.real), deCentavos(c.presupuesto), deCentavos(c.real), deCentavos(c.presupuesto - c.real));
  h.seccion("Sin pagar");
  for (const x of r.sinPagar) h.fila(x.quien, `${x.detalle} · vence ${verFecha(x.fecha)}`, "", deCentavos(x.monto));
  h.seccion("Total sin pagar", "", "", deCentavos(r.totalSinPagar));
  h.seccion("Bancos: entró, salió y saldo al final del período");
  for (const b of r.bancos) h.fila(b.nombre, b.codigo, deCentavos(b.entradas), deCentavos(b.salidas), deCentavos(b.saldo));
  return h.tabla();
}

export function tablaIngresos(r: Awaited<ReturnType<typeof reporteIngresos>>, enc: Encabezado, rentabilidad: Map<string, { minutos: number; costo: bigint | null }>): Tabla {
  const h = hoja("Ingresos del negocio", enc, [
    { titulo: "Cliente o servicio", ancho: 40 }, { titulo: "Tipo", ancho: 26 }, { titulo: "Cobrado", num: true }, { titulo: "Período anterior", num: true, ancho: 18 }, { titulo: "Costo del tiempo", num: true, ancho: 18 }, { titulo: "Ganancia", num: true },
  ]);
  h.seccion("Por cliente");
  for (const c of r.clientes) {
    const costo = (c.empresaId ? rentabilidad.get(c.empresaId)?.costo : null) ?? null;
    h.fila(c.cliente, nombreTipoCliente(c.tipoCliente), deCentavos(c.cobrado), deCentavos(c.antes), costo === null ? "" : deCentavos(costo), costo === null ? "" : deCentavos(c.cobrado - costo));
  }
  if (r.sinCliente !== 0n) h.fila("Sin cliente (banco y asientos)", "", deCentavos(r.sinCliente));
  h.seccion("Total cobrado", "", deCentavos(r.total), deCentavos(r.antes[0].total));
  h.seccion("Por tipo de cliente");
  for (const t of r.porTipoCliente) h.fila(t.nombre, "", deCentavos(t.monto));
  h.seccion("Por servicio");
  for (const s of r.servicios) h.fila(s.nombre, s.tipo, deCentavos(s.monto));
  return h.tabla();
}

export function tablaDescuentos(r: Awaited<ReturnType<typeof reporteDescuentos>>, enc: Encabezado): Tabla {
  return {
    titulo: "Descuentos dados", ...enc, horizontal: true,
    columnas: [
      { titulo: "Fecha", ancho: 12 }, { titulo: "Comprobante", ancho: 16 }, { titulo: "Cliente", ancho: 34 }, { titulo: "Antes", num: true }, { titulo: "Descuento", num: true },
      { titulo: "Motivo", ancho: 34 }, { titulo: "Autorizó", ancho: 22 },
    ],
    filas: r.descuentos.map((d) => [verFecha(d.fecha), d.ncf ?? "", d.moneda === "DOP" ? d.cliente : `${d.cliente} (${d.moneda})`, deCentavos(d.antes), deCentavos(d.descuento), d.motivo ?? "", d.autorizo ?? ""]),
    totales: ["", "", "Total en pesos", deCentavos(r.antesDeDescontar), deCentavos(r.total), "", ""],
  };
}
