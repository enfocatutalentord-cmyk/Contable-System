import { conEmpresa, conEmpresas, db } from "./db.ts";
import { esLaborable } from "./dias-laborables.ts";
import { aCentavos } from "./montos.ts";
import { CATEGORIAS_FISCALES, realDelAnio } from "./presupuesto.ts";

// Rentabilidad por cliente (rediseño, entrega 13): lo facturado al cliente menos lo que cuesta atenderlo. El costo sale de los gastos
// pagados del Presupuesto de Empire repartidos entre el tiempo de todos los trabajos hechos: el anotado en la solicitud, el trámite o la
// bitácora y, si no se anotó, el tiempo estándar del servicio o de la tarea fija. Solo la ven las administradoras.

export type Periodo = { desde: string; hasta: string; etiqueta: string };
export type PeriodoLeido = Periodo & { tipo: "mes" | "anio" | "rango"; mes: string; anio: string };

const MES = /^\d{4}-(0[1-9]|1[0-2])$/;
const finDe = (m: string) => `${m}-${String(new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate()).padStart(2, "0")}`;

// Un mes (AAAA-MM), un año (AAAA) o un rango de meses. Siempre meses completos, porque los gastos se reparten por mes.
export function leerPeriodo(mes: string | undefined, anio: string | undefined, hoy: string, deMes?: string, aMes?: string): PeriodoLeido {
  if (MES.test(deMes ?? "") && MES.test(aMes ?? "")) {
    let [a, b] = deMes! <= aMes! ? [deMes!, aMes!] : [aMes!, deMes!];
    if (Number(b.slice(0, 4)) - Number(a.slice(0, 4)) > 2) a = `${Number(b.slice(0, 4)) - 2}-01`;
    return { tipo: "rango", desde: `${a}-01`, hasta: finDe(b), etiqueta: `${a} a ${b}`, mes: b, anio: b.slice(0, 4) };
  }
  const a = /^\d{4}$/.test(anio ?? "") ? anio! : null;
  if (a) return { tipo: "anio", desde: `${a}-01-01`, hasta: `${a}-12-31`, etiqueta: a, mes: `${a}-${hoy.slice(5, 7)}`, anio: a };
  const m = MES.test(mes ?? "") ? mes! : hoy.slice(0, 7);
  return { tipo: "mes", desde: `${m}-01`, hasta: finDe(m), etiqueta: m, mes: m, anio: m.slice(0, 4) };
}

// Costo del tiempo a un precio fijo por hora: en centavos y redondeado al centavo.
export const costoDe = (minutos: number, costoHora: bigint): bigint => (BigInt(minutos) * costoHora + 30n) / 60n;

// Margen en porcentaje con un decimal (ganancia ÷ cobrado); sin cobrado no hay margen que calcular.
export function margen(cobrado: bigint, ganancia: bigint): string | null {
  if (cobrado <= 0n) return null;
  const d = (ganancia * 1000n) / cobrado; // décimas de punto, truncado hacia cero
  const s = d < 0n ? -d : d;
  return `${d < 0n ? "-" : ""}${s / 10n}.${s % 10n}`;
}

// Cómo se marca un cliente: con pérdida, con poco margen (por debajo del mínimo) o bien.
export function estadoDeMargen(facturado: bigint, ganancia: bigint | null, minimo: number): "perdida" | "poco" | "bien" | null {
  if (ganancia === null) return null;
  if (ganancia < 0n) return "perdida";
  return facturado > 0n && ganancia * 100n < facturado * BigInt(minimo) ? "poco" : "bien";
}

// Horas como se escriben: «2», «1.5», «1:30». Vacío = sin tiempo. Devuelve minutos.
export function leerHoras(texto: string): number | null | undefined {
  const t = texto.trim().replace(",", ".");
  if (!t) return null;
  const reloj = /^(\d{1,3}):([0-5]\d)$/.exec(t);
  const m = reloj ? Number(reloj[1]) * 60 + Number(reloj[2]) : /^\d{1,3}(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 60) : NaN;
  return Number.isInteger(m) && m >= 1 && m <= 60000 ? m : undefined;
}
export const horasEnCampo = (minutos: number | null) => (!minutos ? "" : minutos % 60 ? `${Math.floor(minutos / 60)}:${String(minutos % 60).padStart(2, "0")}` : String(minutos / 60));

export type Trabajo = { que: string; fecha: string; minutos: number; anotado: boolean; usuarioId: string | null };
export type FilaRentabilidad = {
  empresaId: string; nombre: string; iguala: bigint; servicios: bigint; facturado: bigint; cobrado: bigint; minutos: number;
  costo: bigint | null; ganancia: bigint | null; trabajos: Trabajo[];
};
export type Rentabilidad = {
  filas: FilaRentabilidad[];
  gastos: { total: bigint; categorias: { nombre: string; monto: bigint }[] };
  minutos: number; // de todos los trabajos del período
  diasLaborables: number;
  costoHora: bigint | null; // promedio; el fijo si la administradora escribió uno
  fijo: boolean;
  sinEstandar: { que: string; veces: number }[]; // trabajos hechos que no suman porque nadie dijo cuánto tardan
  margenMinimo: number;
};

// Lo que no es gasto de la firma aunque salga del banco: el ITBIS es de los clientes y el impuesto sobre la renta sale de la ganancia.
const NO_ES_GASTO = new Set(["210201", "210205", "110402"].map((c) => CATEGORIAS_FISCALES[c]));

async function gastosDelPeriodo(propiaId: string, p: Periodo) {
  const [desde, hasta] = [p.desde.slice(0, 7), p.hasta.slice(0, 7)];
  const porCategoria = new Map<string, bigint>();
  await conEmpresa(propiaId, async (tx) => {
    for (let anio = Number(desde.slice(0, 4)); anio <= Number(hasta.slice(0, 4)); anio++) {
      const meses = await realDelAnio(tx, anio);
      meses.forEach((m, i) => {
        const mes = `${anio}-${String(i + 1).padStart(2, "0")}`;
        if (mes < desde || mes > hasta) return;
        for (const [nombre, v] of m.oficina) if (!NO_ES_GASTO.has(nombre)) porCategoria.set(nombre, (porCategoria.get(nombre) ?? 0n) + v);
      });
    }
  });
  const categorias = [...porCategoria].map(([nombre, monto]) => ({ nombre, monto })).sort((a, b) => (a.monto > b.monto ? -1 : a.monto < b.monto ? 1 : 0));
  return { total: categorias.reduce((s, c) => s + c.monto, 0n), categorias };
}

// Facturado sin ITBIS (menos las notas de crédito) y lo cobrado, por cada cliente enlazado. Se lee de la empresa que factura.
async function dineroPorCliente(propiaId: string, p: Periodo) {
  const dinero = new Map<string, { iguala: bigint; servicios: bigint; cobrado: bigint }>();
  const de = (id: string) => { const x = dinero.get(id) ?? { iguala: 0n, servicios: 0n, cobrado: 0n }; dinero.set(id, x); return x; };
  await conEmpresa(propiaId, async (tx) => {
    for (const f of await tx<{ empresa_id: string; iguala: boolean; total: string }[]>`
      SELECT cl.empresa_vinculada_id AS empresa_id, COALESCE(o.acuerdo_id, f.acuerdo_id) IS NOT NULL AS iguala,
             sum(round(f.subtotal * f.tasa, 2) * CASE WHEN f.tipo_ncf IN ('B04', 'E34') THEN -1 ELSE 1 END)::text AS total
        FROM facturas f JOIN clientes cl ON cl.id = f.cliente_id LEFT JOIN facturas o ON o.id = f.factura_origen_id
       WHERE f.estado = 'emitida' AND NOT f.anulada AND f.fecha BETWEEN ${p.desde} AND ${p.hasta} AND cl.empresa_vinculada_id IS NOT NULL
       GROUP BY 1, 2`) de(f.empresa_id)[f.iguala ? "iguala" : "servicios"] += aCentavos(f.total);
    for (const f of await tx<{ empresa_id: string; total: string }[]>`
      SELECT cl.empresa_vinculada_id AS empresa_id, sum(x.monto)::text AS total
        FROM (
          SELECT f.cliente_id, a.monto FROM ingresos_cobrados a JOIN facturas f ON f.id = a.factura_id WHERE a.fecha BETWEEN ${p.desde} AND ${p.hasta}
          UNION ALL
          SELECT cliente_id, monto FROM anticipos WHERE NOT anulado AND fecha BETWEEN ${p.desde} AND ${p.hasta}) x
        JOIN clientes cl ON cl.id = x.cliente_id
       WHERE cl.empresa_vinculada_id IS NOT NULL GROUP BY 1`) de(f.empresa_id).cobrado += aCentavos(f.total);
  });
  return dinero;
}

// Los trabajos del período de cada cliente. Un trabajo con tiempo anotado usa ese; sin él, el estándar. Un trámite de una solicitud es el
// mismo trabajo: el estándar no se cuenta dos veces.
async function trabajosPorCliente(firmaId: string, propiaId: string | null, ids: string[], p: Periodo) {
  const trabajos = new Map<string, Trabajo[]>(ids.map((id) => [id, []]));
  const sinEstandar = new Map<string, number>();
  if (!ids.length) return { trabajos, sinEstandar };
  const servicios = new Map((propiaId ? await conEmpresa(propiaId, (tx) => tx<{ id: string; nombre: string; minutos: number | null }[]>`
    SELECT id, nombre, minutos_estandar AS minutos FROM servicios`) : []).map((s) => [s.id, s]));
  const porTipo = new Map((await db()<{ id: string; servicio_id: string | null }[]>`SELECT id, servicio_id FROM tipos_solicitud WHERE firma_id = ${firmaId}`).map((x) => [x.id, x.servicio_id]));
  const porPlantilla = new Map((await db()<{ id: string; servicio_id: string | null }[]>`SELECT id, servicio_id FROM plantillas_tramite WHERE firma_id = ${firmaId}`).map((x) => [x.id, x.servicio_id]));
  const poner = (id: string, t: Trabajo) => trabajos.get(id)!.push(t);
  const estandar = (id: string, que: string, servicioId: string | null | undefined, fecha: string, usuarioId: string | null) => {
    const s = servicioId ? servicios.get(servicioId) : undefined;
    if (s?.minutos) poner(id, { que, fecha, minutos: s.minutos, anotado: false, usuarioId });
    else sinEstandar.set(s?.nombre ?? que, (sinEstandar.get(s?.nombre ?? que) ?? 0) + 1);
  };

  await conEmpresas(async (tx, en) => {
    for (const id of ids) {
      await en(id);
      for (const t of await tx<{ que: string; fecha: string; minutos: number; usuario_id: string }[]>`
        SELECT COALESCE(s.servicio, tr.tipo, 'Trabajo') AS que, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.dias * t.minutos_dia AS minutos, t.usuario_id
          FROM tiempos_solicitud t LEFT JOIN solicitudes s ON s.id = t.solicitud_id LEFT JOIN tramites tr ON tr.id = t.tramite_id
         WHERE NOT t.anulado AND t.fecha BETWEEN ${p.desde} AND ${p.hasta}`) poner(id, { que: t.que, fecha: t.fecha, minutos: t.minutos, anotado: true, usuarioId: t.usuario_id });
      for (const g of await tx<{ que: string; fecha: string; minutos: number; usuario_id: string | null }[]>`
        SELECT descripcion AS que, to_char(fecha, 'YYYY-MM-DD') AS fecha, minutos, responsable_id AS usuario_id
          FROM gestiones WHERE minutos IS NOT NULL AND fecha BETWEEN ${p.desde} AND ${p.hasta}`) poner(id, { que: g.que, fecha: g.fecha, minutos: g.minutos, anotado: true, usuarioId: g.usuario_id });
      for (const s of await tx<{ que: string; servicio_id: string | null; tipo: string | null; plantilla: string | null; responsable_id: string | null; fecha: string }[]>`
        SELECT s.servicio AS que, s.servicio_id, s.tipo_solicitud_id AS tipo, s.responsable_id,
               (SELECT t.plantilla_id FROM tramites t WHERE t.solicitud_id = s.id AND t.plantilla_id IS NOT NULL LIMIT 1) AS plantilla,
               to_char(COALESCE(s.completada_en, s.entregada_en) AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha
          FROM solicitudes s
         WHERE s.estado IN ('completada', 'entregada')
           AND (COALESCE(s.completada_en, s.entregada_en) AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${p.desde} AND ${p.hasta}
           AND NOT EXISTS (SELECT 1 FROM tiempos_solicitud x LEFT JOIN tramites t ON t.id = x.tramite_id
                            WHERE NOT x.anulado AND (x.solicitud_id = s.id OR t.solicitud_id = s.id))`) {
        estandar(id, s.que, s.servicio_id ?? porTipo.get(s.tipo ?? "") ?? porPlantilla.get(s.plantilla ?? ""), s.fecha, s.responsable_id);
      }
      for (const t of await tx<{ que: string; plantilla: string | null; responsable_id: string | null; fecha: string }[]>`
        SELECT t.tipo AS que, t.plantilla_id AS plantilla, t.responsable_id, to_char(t.cerrado_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha
          FROM tramites t
         WHERE t.etapa = 'completado' AND t.solicitud_id IS NULL
           AND (t.cerrado_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${p.desde} AND ${p.hasta}
           AND NOT EXISTS (SELECT 1 FROM tiempos_solicitud x WHERE NOT x.anulado AND x.tramite_id = t.id)`) {
        estandar(id, t.que, porPlantilla.get(t.plantilla ?? ""), t.fecha, t.responsable_id);
      }
    }
  });

  // Las tareas fijas hechas (606, ITBIS, etc.).
  for (const t of await db()<{ empresa_id: string; que: string; minutos: number | null; usuario_id: string | null; fecha: string }[]>`
    SELECT t.empresa_id, pt.titulo AS que, pt.minutos_estandar AS minutos, COALESCE(t.hecha_por, t.responsable_id) AS usuario_id,
           to_char(t.hecha_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha
      FROM tareas t JOIN plantillas_tarea pt ON pt.id = t.plantilla_id
     WHERE t.firma_id = ${firmaId} AND t.empresa_id = ANY(${ids}) AND t.estado = 'hecha' AND NOT t.cancelada AND NOT t.descartada
       AND t.tramite_id IS NULL AND t.solicitud_id IS NULL
       AND (t.hecha_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${p.desde} AND ${p.hasta}`) {
    if (t.minutos) poner(t.empresa_id, { que: t.que, fecha: t.fecha, minutos: t.minutos, anotado: false, usuarioId: t.usuario_id });
    else sinEstandar.set(t.que, (sinEstandar.get(t.que) ?? 0) + 1);
  }
  return { trabajos, sinEstandar };
}

async function laborablesDe(firmaId: string, p: Periodo): Promise<number> {
  const feriados = new Set((await db()<{ f: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM feriados WHERE firma_id = ${firmaId}`).map((x) => x.f));
  let n = 0;
  for (const d = new Date(`${p.desde}T00:00:00Z`); d.toISOString().slice(0, 10) <= p.hasta; d.setUTCDate(d.getUTCDate() + 1)) {
    if (esLaborable(d.toISOString().slice(0, 10), feriados)) n += 1;
  }
  return n;
}

export async function calcularRentabilidad(d: { firmaId: string; propiaId: string | null; clientes: { id: string; nombre: string }[]; periodo: Periodo }): Promise<Rentabilidad> {
  const ids = d.clientes.map((c) => c.id);
  const [[firma], sueldos, gastos, dinero, { trabajos, sinEstandar }, diasLaborables] = await Promise.all([
    db()<{ costo_hora: string | null; margen_minimo: number }[]>`SELECT costo_hora::text, margen_minimo FROM firmas WHERE id = ${d.firmaId}`,
    db()<{ usuario_id: string; sueldo: string }[]>`SELECT usuario_id, sueldo_mensual::text AS sueldo FROM miembros_firma WHERE firma_id = ${d.firmaId} AND sueldo_mensual IS NOT NULL`,
    d.propiaId ? gastosDelPeriodo(d.propiaId, d.periodo) : Promise.resolve({ total: 0n, categorias: [] }),
    d.propiaId ? dineroPorCliente(d.propiaId, d.periodo) : Promise.resolve(new Map<string, { iguala: bigint; servicios: bigint; cobrado: bigint }>()),
    trabajosPorCliente(d.firmaId, d.propiaId, ids, d.periodo),
    laborablesDe(d.firmaId, d.periodo),
  ]);

  // Cada quien tiene su costo: la hora pesa según el sueldo asignado. Quien no lo tiene pesa como el promedio; sin ningún sueldo, todas iguales.
  const sueldo = new Map(sueldos.map((s) => [s.usuario_id, aCentavos(s.sueldo)]));
  const promedio = sueldo.size ? [...sueldo.values()].reduce((a, b) => a + b, 0n) / BigInt(sueldo.size) : 1n;
  const peso = (t: Trabajo) => BigInt(t.minutos) * ((t.usuarioId && sueldo.get(t.usuarioId)) || promedio);
  const todos = [...trabajos.values()].flat();
  const minutos = todos.reduce((s, t) => s + t.minutos, 0);
  const pesoTotal = todos.reduce((s, t) => s + peso(t), 0n);
  const fijo = firma.costo_hora === null ? null : aCentavos(firma.costo_hora);
  const hayCosto = fijo !== null || (gastos.total > 0n && pesoTotal > 0n);
  const costoHora = fijo ?? (hayCosto ? (gastos.total * 60n + BigInt(minutos) / 2n) / BigInt(minutos) : null);

  const filas: FilaRentabilidad[] = [];
  for (const c of d.clientes) {
    const m = dinero.get(c.id) ?? { iguala: 0n, servicios: 0n, cobrado: 0n };
    const suyos = (trabajos.get(c.id) ?? []).sort((a, b) => a.fecha.localeCompare(b.fecha));
    const facturado = m.iguala + m.servicios;
    const mins = suyos.reduce((s, t) => s + t.minutos, 0);
    if (facturado === 0n && m.cobrado === 0n && mins === 0) continue;
    const costo = !hayCosto ? null : fijo !== null ? costoDe(mins, fijo) : (gastos.total * suyos.reduce((s, t) => s + peso(t), 0n) + pesoTotal / 2n) / pesoTotal;
    filas.push({ empresaId: c.id, nombre: c.nombre, ...m, facturado, minutos: mins, costo, ganancia: costo === null ? null : facturado - costo, trabajos: suyos });
  }
  filas.sort((a, b) => (a.facturado === b.facturado ? a.nombre.localeCompare(b.nombre) : a.facturado > b.facturado ? -1 : 1));
  return {
    filas, gastos, minutos, diasLaborables, costoHora, fijo: fijo !== null, margenMinimo: firma.margen_minimo,
    sinEstandar: [...sinEstandar].map(([que, veces]) => ({ que, veces })).sort((a, b) => b.veces - a.veces || a.que.localeCompare(b.que, "es")),
  };
}
