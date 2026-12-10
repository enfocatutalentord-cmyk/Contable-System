import { historialDePago, promedioDias } from "./cobranza.ts";
import { pendientesAl } from "./cxc.ts";
import { db, type Tx } from "./db.ts";
import type { Celda, Tabla } from "./exportar.ts";
import { COMO_LLEGO, TIPOS_CLIENTE } from "./ficha.ts";
import { aCentavos, deCentavos, verFecha } from "./montos.ts";
import {
  clientesDeLaFacturacion, comparaciones, nombreDeMes, nombreTipoCliente, pasaFiltro, SIN_TIPO, ultimosDoce, type Filtro, type PeriodoNegocio,
} from "./negocio.ts";
import { listarSuspensiones } from "./suspensiones.ts";

// Reconstrucción, entrega 9b: los reportes de cobros, de clientes y de por dónde llegan. Solo leen.

// Una empresa cliente de la firma, como la entrega clientesDeFirma.
export type EmpresaCliente = {
  id: string; nombre: string; propia: boolean; activa: boolean; estado_cliente: string; tipo_cliente: string | null;
  como_llego: string | null; referido_por: string | null; creada: string; fecha_inicio_contrato: string | null;
};

const suma = <T>(l: T[], v: (x: T) => bigint) => l.reduce((s, x) => s + v(x), 0n);
const dentro = (fecha: string | null, p: PeriodoNegocio) => !!fecha && fecha >= p.desde && fecha <= p.hasta;
const esProspecto = (c: EmpresaCliente) => c.estado_cliente === "prospecto";
const esActivo = (c: EmpresaCliente) => c.activa && c.estado_cliente !== "retirado" && !esProspecto(c);
// Desde cuándo es cliente: el inicio de su contrato o, si no se escribió, el día en que se cargó al sistema.
const desdeCuando = (c: EmpresaCliente) => c.fecha_inicio_contrato ?? c.creada;

// Lo facturado (las notas de crédito restan) y lo pagado a facturas, en pesos, entre dos fechas.
async function movimientos(tx: Tx, desde: string, hasta: string) {
  const facturado = await tx<{ cliente_id: string; fecha: string; monto: string }[]>`
    SELECT cliente_id, to_char(fecha, 'YYYY-MM-DD') AS fecha,
           (round(total * tasa, 2) * CASE WHEN tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END)::text AS monto
      FROM facturas WHERE empresa_id = empresa_actual() AND estado = 'emitida' AND NOT anulada AND fecha BETWEEN ${desde} AND ${hasta}`;
  const cobrado = await tx<{ cliente_id: string; fecha: string; monto: string }[]>`
    SELECT co.cliente_id, to_char(co.fecha, 'YYYY-MM-DD') AS fecha, round(a.monto * f.tasa, 2)::text AS monto
      FROM cobros co JOIN aplicaciones_cobro a ON a.cobro_id = co.id JOIN facturas f ON f.id = a.factura_id
     WHERE co.empresa_id = empresa_actual() AND NOT co.anulado AND co.fecha BETWEEN ${desde} AND ${hasta}`;
  const leer = (l: typeof facturado) => l.map((x) => ({ clienteId: x.cliente_id, fecha: x.fecha, monto: aCentavos(x.monto) }));
  return { facturado: leer(facturado), cobrado: leer(cobrado) };
}

export type FilaDeCobro = {
  clienteId: string; cliente: string; empresaId: string | null; tipoCliente: string | null;
  facturado: bigint; cobrado: bigint; pendiente: bigint; promedio: number | null; incumplidas: number;
};

export async function reporteCobros(tx: Tx, p: PeriodoNegocio, filtro: Filtro, hoy: string, activas: Set<string>) {
  const opciones = await clientesDeLaFacturacion(tx);
  const pasan = new Map(opciones.filter((c) => pasaFiltro({ clienteId: c.id, tipoCliente: c.tipo_cliente }, filtro)).map((c) => [c.id, c]));
  const comparar = comparaciones(p);
  const meses = ultimosDoce(p);
  const fechas = [`${meses[0]}-01`, p.desde, ...comparar.map((c) => c.periodo.desde)].sort();
  const m = await movimientos(tx, fechas[0], p.hasta);
  const suyos = (l: typeof m.facturado) => l.filter((x) => pasan.has(x.clienteId));
  const facturado = suyos(m.facturado), cobrado = suyos(m.cobrado);
  const totalEn = (l: typeof facturado, q: PeriodoNegocio) => suma(l.filter((x) => dentro(x.fecha, q)), (x) => x.monto);
  const pendiente = new Map<string, bigint>();
  for (const f of await pendientesAl(tx, hoy)) if (pasan.has(f.cliente_id)) pendiente.set(f.cliente_id, (pendiente.get(f.cliente_id) ?? 0n) + f.saldoPesos);

  const conFacturas = new Set((await tx<{ id: string }[]>`
    SELECT DISTINCT cliente_id AS id FROM facturas WHERE empresa_id = empresa_actual() AND estado = 'emitida' AND NOT anulada
    UNION SELECT DISTINCT cliente_id FROM notas_cobro WHERE empresa_id = empresa_actual()`).map((x) => x.id));

  const filas: FilaDeCobro[] = [];
  const facturas: { id: string; cliente: string; ncf: string; fecha: string; total: bigint; saldo: bigint; pagada: string | null; dias: number | null; veces: number }[] = [];
  const promesas: { cliente: string; fecha: string; nota: string }[] = [];
  const pagadas: { fecha: string; pagada: string }[] = [];
  for (const c of pasan.values()) {
    const h = conFacturas.has(c.id) ? await historialDePago(tx, c.id, hoy) : null;
    // Las promesas que se incumplieron en el período (por el día en que dijo que pagaba).
    const incumplidas = h?.movimientos.filter((x) => x.promesa === "incumplida" && dentro(x.seguimiento, p)) ?? [];
    for (const x of incumplidas) promesas.push({ cliente: c.nombre, fecha: x.seguimiento!, nota: x.texto });
    for (const f of h?.facturas ?? []) {
      if (f.pagada) pagadas.push({ fecha: f.fecha, pagada: f.pagada });
      // Las del período y las que siguen debiéndose, aunque sean de antes.
      if (dentro(f.fecha, p) || f.saldo > 0n) facturas.push({ ...f, cliente: c.nombre });
    }
    const fila: FilaDeCobro = {
      clienteId: c.id, cliente: c.nombre, empresaId: c.empresa_id, tipoCliente: c.tipo_cliente,
      facturado: totalEn(facturado.filter((x) => x.clienteId === c.id), p), cobrado: totalEn(cobrado.filter((x) => x.clienteId === c.id), p),
      pendiente: pendiente.get(c.id) ?? 0n, promedio: h?.promedio ?? null, incumplidas: incumplidas.length,
    };
    if ((c.empresa_id && activas.has(c.empresa_id)) || fila.facturado !== 0n || fila.cobrado !== 0n || fila.pendiente !== 0n) filas.push(fila);
  }
  const mayor = (a: bigint, b: bigint) => (a === b ? 0 : a > b ? -1 : 1);
  filas.sort((a, b) => mayor(a.pendiente, b.pendiente) || mayor(a.facturado, b.facturado) || a.cliente.localeCompare(b.cliente));
  facturas.sort((a, b) => b.veces - a.veces || b.fecha.localeCompare(a.fecha));
  promesas.sort((a, b) => b.fecha.localeCompare(a.fecha));

  const todas = (await listarSuspensiones(tx)).filter((s) => pasan.has(s.cliente_id));
  return {
    facturado: totalEn(facturado, p), cobrado: totalEn(cobrado, p), pendiente: suma(filas, (f) => f.pendiente), promedio: promedioDias(pagadas),
    antes: comparar.map((c) => ({ ...c, facturado: totalEn(facturado, c.periodo), cobrado: totalEn(cobrado, c.periodo) })),
    meses: meses.map((mes) => ({
      mes, facturado: suma(facturado.filter((x) => x.fecha.startsWith(mes)), (x) => x.monto), cobrado: suma(cobrado.filter((x) => x.fecha.startsWith(mes)), (x) => x.monto),
    })),
    filas, facturas, promesas,
    suspensiones: todas.filter((s) => dentro(s.desde, p)),
    activaciones: todas.filter((s) => dentro(s.levantada, p)),
    opciones,
  };
}

// Las empresas cliente que pasan los filtros de la pantalla, que se eligen sobre los clientes de la facturación.
export function filtrar(empresas: EmpresaCliente[], filtro: Filtro, facturacion: { id: string; empresa_id: string | null }[]): EmpresaCliente[] {
  const elegida = filtro.clienteId ? facturacion.find((c) => c.id === filtro.clienteId)?.empresa_id ?? "" : null;
  return empresas.filter((c) => !c.propia && (elegida === null || c.id === elegida) && (!filtro.tipoCliente || (c.tipo_cliente ?? SIN_TIPO) === filtro.tipoCliente));
}

// Cuándo cambió cada empresa, según el historial de cambios: a fija, o a inactiva o retirada. Lo anterior al historial no se sabe.
async function cambiosDeCliente(ids: string[]) {
  if (!ids.length) return [];
  return db()<{ empresa_id: string; fecha: string; a_fijo: boolean; salio: boolean }[]>`
    SELECT empresa_id, to_char(fecha AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha,
           (despues->>'tipo_cliente' = 'iguala' AND antes->>'tipo_cliente' IS DISTINCT FROM 'iguala') AS a_fijo,
           ((despues->>'activa' = 'false' AND antes->>'activa' = 'true')
             OR (despues->>'estado_cliente' = 'retirado' AND antes->>'estado_cliente' IS DISTINCT FROM 'retirado')) AS salio
      FROM auditoria
     WHERE empresa_id = ANY (${ids}::uuid[]) AND tabla = 'empresas' AND accion = 'update'
     ORDER BY fecha`;
}

export type ClienteListado = { id: string; nombre: string; tipo: string; fecha: string | null };

export async function reporteClientes(d: {
  periodo: PeriodoNegocio; filtro: Filtro; empresas: EmpresaCliente[]; suspendidas: Map<string, string>;
  facturacion: { id: string; nombre: string; empresa_id: string | null }[];
}) {
  const todas = filtrar(d.empresas, d.filtro, d.facturacion);
  const activos = todas.filter(esActivo);
  const cambios = await cambiosDeCliente(todas.map((c) => c.id));
  const ficha = (c: EmpresaCliente, fecha: string | null): ClienteListado => ({ id: c.id, nombre: c.nombre, tipo: nombreTipoCliente(c.tipo_cliente), fecha });
  const porFecha = (a: ClienteListado, b: ClienteListado) => (b.fecha ?? "").localeCompare(a.fecha ?? "") || a.nombre.localeCompare(b.nombre);
  const nuevosEn = (p: PeriodoNegocio) => todas.filter((c) => !esProspecto(c) && dentro(desdeCuando(c), p)).map((c) => ficha(c, desdeCuando(c))).sort(porFecha);
  // De cada empresa, el último cambio de esa clase dentro del período; y solo si hoy sigue así.
  const segun = (cual: "a_fijo" | "salio", sigue: (c: EmpresaCliente) => boolean) => todas.filter(sigue)
    .flatMap((c) => {
      const x = cambios.filter((y) => y.empresa_id === c.id && y[cual] && dentro(y.fecha, d.periodo)).at(-1);
      return x ? [ficha(c, x.fecha)] : [];
    }).sort(porFecha);
  const inactivos = todas.filter((c) => !c.activa || c.estado_cliente === "retirado").map((c) => ficha(c, cambios.filter((y) => y.empresa_id === c.id && y.salio).at(-1)?.fecha ?? null)).sort(porFecha);
  return {
    activos: activos.length,
    prospectos: todas.filter((c) => c.activa && esProspecto(c)).length,
    porTipo: [...Object.keys(TIPOS_CLIENTE), SIN_TIPO].map((t) => ({
      clave: t, nombre: nombreTipoCliente(t === SIN_TIPO ? null : t), cuantos: activos.filter((c) => (c.tipo_cliente ?? SIN_TIPO) === t).length,
    })),
    nuevos: nuevosEn(d.periodo),
    antes: comparaciones(d.periodo).map((c) => ({ ...c, nuevos: nuevosEn(c.periodo).length })),
    pasaronAFijo: segun("a_fijo", (c) => c.tipo_cliente === "iguala"),
    salieron: segun("salio", (c) => !c.activa || c.estado_cliente === "retirado"),
    inactivos,
    suspendidos: todas.filter((c) => d.suspendidas.has(c.id)).map((c) => ficha(c, d.suspendidas.get(c.id)!)).sort(porFecha),
    opciones: d.facturacion,
  };
}

export const SIN_VIA = "sin";
const nombreVia = (v: string | null) => (v && COMO_LLEGO[v]) || "No se anotó";

export async function reporteOrigen(tx: Tx, p: PeriodoNegocio, filtro: Filtro, empresas: EmpresaCliente[]) {
  const facturacion = await clientesDeLaFacturacion(tx);
  const clientes = filtrar(empresas, filtro, facturacion).filter((c) => !esProspecto(c));
  const porEmpresa = new Map<string, bigint>();
  const deQuien = new Map(facturacion.map((c) => [c.id, c.empresa_id]));
  for (const x of (await movimientos(tx, p.desde, p.hasta)).facturado) {
    const e = deQuien.get(x.clienteId);
    if (e) porEmpresa.set(e, (porEmpresa.get(e) ?? 0n) + x.monto);
  }
  const facturadoDe = (l: EmpresaCliente[]) => suma(l, (c) => porEmpresa.get(c.id) ?? 0n);
  const vias = [...Object.keys(COMO_LLEGO), SIN_VIA].map((v) => {
    const suyos = clientes.filter((c) => (c.como_llego ?? SIN_VIA) === v);
    return {
      clave: v, nombre: nombreVia(v === SIN_VIA ? null : v), clientes: suyos.length,
      nuevos: suyos.filter((c) => dentro(desdeCuando(c), p)).length, facturado: facturadoDe(suyos),
    };
  }).filter((v) => v.clientes > 0).sort((a, b) => b.clientes - a.clientes || a.nombre.localeCompare(b.nombre));

  // Quién ha referido más: el mismo nombre escrito con otras mayúsculas o espacios es la misma persona.
  const referidos = new Map<string, EmpresaCliente[]>();
  for (const c of clientes) {
    const quien = c.como_llego === "referido" ? c.referido_por?.trim().replace(/\s+/g, " ") : "";
    if (quien) referidos.set(quien.toLowerCase(), [...(referidos.get(quien.toLowerCase()) ?? []), c]);
  }
  return {
    clientes: clientes.length, vias,
    referidores: [...referidos.values()].map((l) => ({
      nombre: l[0].referido_por!.trim().replace(/\s+/g, " "), clientes: l.map((c) => c.nombre), facturado: facturadoDe(l),
    })).sort((a, b) => b.clientes.length - a.clientes.length || a.nombre.localeCompare(b.nombre)),
    opciones: facturacion,
  };
}

// ---------- Para bajarlos en Excel o PDF ----------

type Encabezado = { empresa: string; detalle: string; generado: string };

function hoja(titulo: string, enc: Encabezado, columnas: Tabla["columnas"]) {
  const filas: Celda[][] = [];
  const negritas: number[] = [];
  const poner = (...celdas: Celda[]) => { filas.push(Array.from({ length: columnas.length }, (_, i) => celdas[i] ?? "")); };
  return {
    seccion: (texto: string, ...celdas: Celda[]) => { negritas.push(filas.length); poner(texto, ...celdas); },
    fila: poner,
    tabla: (): Tabla => ({ titulo, ...enc, columnas, filas, negritas, horizontal: true }),
  };
}

export function tablaCobros(r: Awaited<ReturnType<typeof reporteCobros>>, enc: Encabezado): Tabla {
  const h = hoja("Cobros", enc, [
    { titulo: "Cliente o concepto", ancho: 40 }, { titulo: "Detalle", ancho: 26 }, { titulo: "Facturado", num: true }, { titulo: "Cobrado", num: true }, { titulo: "Pendiente hoy", num: true, ancho: 16 }, { titulo: "Días en pagar o veces cobrada", ancho: 18 },
  ]);
  h.seccion("El período", "", deCentavos(r.facturado), deCentavos(r.cobrado), deCentavos(r.pendiente), r.promedio === null ? "" : `${r.promedio} días`);
  for (const c of r.antes) h.fila(`Comparado: ${c.texto}`, "", deCentavos(c.facturado), deCentavos(c.cobrado));
  h.seccion("Mes por mes");
  for (const m of r.meses) h.fila(nombreDeMes(m.mes), "", deCentavos(m.facturado), deCentavos(m.cobrado));
  h.seccion("Cliente por cliente");
  for (const f of r.filas) {
    h.fila(f.cliente, nombreTipoCliente(f.tipoCliente), deCentavos(f.facturado), deCentavos(f.cobrado), deCentavos(f.pendiente), f.promedio === null ? "" : `${f.promedio} días`);
  }
  h.seccion("Cuántas veces se cobró cada factura");
  for (const f of r.facturas) h.fila(f.cliente, `${f.ncf} · ${verFecha(f.fecha)}`, deCentavos(f.total), "", deCentavos(f.saldo), `${f.veces} ${f.veces === 1 ? "vez" : "veces"}`);
  h.seccion("Promesas de pago incumplidas");
  for (const x of r.promesas) h.fila(x.cliente, `Prometió para el ${verFecha(x.fecha)}: ${x.nota}`);
  h.seccion("Suspensiones");
  for (const s of r.suspensiones) h.fila(s.cliente, `Suspendido el ${verFecha(s.desde)}`);
  h.seccion("Activaciones");
  for (const s of r.activaciones) h.fila(s.cliente, `Activado el ${verFecha(s.levantada!)} ${s.como === "pago" ? "al pagar" : "con autorización"}`);
  return h.tabla();
}

export function tablaClientes(r: Awaited<ReturnType<typeof reporteClientes>>, enc: Encabezado): Tabla {
  const h = hoja("Clientes", enc, [{ titulo: "Cliente o concepto", ancho: 44 }, { titulo: "Tipo", ancho: 26 }, { titulo: "Fecha", ancho: 14 }, { titulo: "Cuántos", ancho: 12 }]);
  h.seccion("Clientes activos hoy", "", "", r.activos);
  for (const t of r.porTipo) h.fila(t.nombre, "", "", t.cuantos);
  const lista = (titulo: string, l: ClienteListado[]) => {
    h.seccion(titulo, "", "", l.length);
    for (const c of l) h.fila(c.nombre, c.tipo, c.fecha ? verFecha(c.fecha) : "");
  };
  lista("Nuevos en el período", r.nuevos);
  lista("Pasaron a fijo en el período", r.pasaronAFijo);
  lista("Quedaron inactivos en el período", r.salieron);
  lista("Suspendidos hoy", r.suspendidos);
  lista("Inactivos hoy", r.inactivos);
  return h.tabla();
}

export function tablaOrigen(r: Awaited<ReturnType<typeof reporteOrigen>>, enc: Encabezado): Tabla {
  const h = hoja("Cómo llegan los clientes", enc, [
    { titulo: "Vía o quien refirió", ancho: 40 }, { titulo: "Clientes", ancho: 12 }, { titulo: "Nuevos en el período", ancho: 20 }, { titulo: "Facturado en el período", num: true, ancho: 22 },
  ]);
  h.seccion("Por vía", r.clientes);
  for (const v of r.vias) h.fila(v.nombre, v.clientes, v.nuevos, deCentavos(v.facturado));
  h.seccion("Quién ha referido");
  for (const x of r.referidores) h.fila(x.nombre, x.clientes.length, "", deCentavos(x.facturado));
  return h.tabla();
}
