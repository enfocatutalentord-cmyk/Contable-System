// Laboratorio de Imperios (fase 3, entrega 17): el resumen y los reportes, todos con la misma tabla para verlos, Excel y PDF.
import type { Tx } from "./db.ts";
import type { Celda, Tabla } from "./exportar.ts";
import { aCentavos, deCentavos, verFecha } from "./montos.ts";
import { edicionesDe, reglasDe, type Edicion } from "./talleres.ts";
import { cumplimientoDe } from "./talleres-aula.ts";
import { cierresDe, type Cierre } from "./talleres-cierre.ts";
import { ESTADOS, estadoVisible } from "./talleres-calculo.ts";
import { enviosDe, encuestaDe } from "./talleres-encuestas.ts";
import { ESTADOS_INTERESADO, inscripcionesDe, type Inscripcion } from "./talleres-inscripciones.ts";

export const REPORTES_TALLER = {
  ediciones: "Resultado por edición", talleres: "Resultado por taller y año", repartos: "Repartos", cobrar: "Cuentas por cobrar",
  fondo: "Fondo de talleres", asistencia: "Asistencia", interesados: "Interesados", encuestas: "Encuestas",
} as const;
export type ReporteTaller = keyof typeof REPORTES_TALLER;
export const esReporteTaller = (r: string): r is ReporteTaller => Object.hasOwn(REPORTES_TALLER, r);
export type FiltroTaller = { tallerId: string | null; edicionId: string | null; desde: string | null; hasta: string | null };

const debe = (i: Inscripcion) => { const d = aCentavos(i.precio) - aCentavos(i.pagado); return aCentavos(i.pagado) > 0n && d > 0n ? d : 0n; };
const num = (c: bigint) => deCentavos(c);
const suma = (l: string[]) => num(l.reduce((a, x) => a + aCentavos(x), 0n));

export async function resumenDeTalleres(tx: Tx, hoy: string) {
  const ediciones = await edicionesDe(tx);
  const inscripciones = await inscripcionesDe(tx);
  const cierres = await cierresDe(tx);
  const cerradas = new Set(cierres.map((c) => c.edicion_id));
  const ocupados = (id: string) => inscripciones.filter((i) => i.edicion_id === id && aCentavos(i.pagado) > 0n).length;
  const vivas = ediciones.filter((e) => e.estado !== "cancelado").map((e) => ({ ...e, visible: estadoVisible(e.estado, e.fechas, hoy), ocupados: ocupados(e.id) }));
  const deudores = inscripciones.filter((i) => debe(i) > 0n);
  return {
    proximas: vivas.filter((e) => e.fechas.length && e.fechas[e.fechas.length - 1] >= hoy && !cerradas.has(e.id)).sort((a, b) => a.fechas[0].localeCompare(b.fechas[0])),
    porCerrar: vivas.filter((e) => e.visible === "realizado" && e.ocupados > 0 && !cerradas.has(e.id)),
    deben: deudores.reduce((a, i) => a + debe(i), 0n), deudores: deudores.length,
    fondo: cierres.reduce((a, c) => a + aCentavos(c.fondo), 0n),
    nuevos: inscripciones.filter((i) => i.estado === "nuevo").length,
  };
}

type Cuerpo = Pick<Tabla, "columnas" | "filas" | "totales" | "horizontal">;

export async function tablaDeTaller(tx: Tx, reporte: ReporteTaller, f: FiltroTaller, hoy: string): Promise<Cuerpo> {
  const dentro = (fecha: string | undefined) => (!f.desde || (!!fecha && fecha >= f.desde)) && (!f.hasta || (!!fecha && fecha <= f.hasta));
  const ediciones = (await edicionesDe(tx, { tallerId: f.tallerId, id: f.edicionId }));
  const suyas = (l: Edicion[]) => l.filter((e) => e.estado !== "cancelado" && dentro(e.fechas[0]));
  const titulos = (...t: string[]) => t.map((titulo) => ({ titulo: titulo.replace("#", ""), num: titulo.startsWith("#") }));
  const taller = (e: Edicion) => `${e.taller} · ${e.nombre}`;

  if (reporte === "ediciones") {
    const cierres = new Map((await cierresDe(tx)).map((c) => [c.edicion_id, c]));
    const inscripciones = await inscripcionesDe(tx);
    const filas: Celda[][] = [], cobrado: string[] = [], gastos: string[] = [], ganancia: string[] = [];
    for (const e of suyas(ediciones)) {
      const c = cierres.get(e.id);
      const suyos = inscripciones.filter((i) => i.edicion_id === e.id && aCentavos(i.pagado) > 0n);
      const total = c ? c.cobrado : suma(suyos.map((i) => i.pagado));
      cobrado.push(total);
      if (c) { gastos.push(c.gastos); ganancia.push(c.ganancia); }
      filas.push([taller(e), e.fechas[0] ? verFecha(e.fechas[0]) : "", c ? "Cerrada" : ESTADOS[estadoVisible(e.estado, e.fechas, hoy)], suyos.length, total, c?.gastos ?? null, c?.ganancia ?? null]);
    }
    return {
      columnas: titulos("Taller", "Empieza", "Estado", "#Pagaron", "#Cobrado", "#Gastos", "#Ganancia"), filas, horizontal: true,
      totales: ["Total", "", "", null, suma(cobrado), suma(gastos), suma(ganancia)],
    };
  }

  const cierres = (await cierresDe(tx, { tallerId: f.tallerId, edicionId: f.edicionId, desde: f.desde, hasta: f.hasta }));
  if (reporte === "talleres") {
    const grupos = new Map<string, Cierre[]>();
    for (const c of cierres) { const k = `${c.taller}|${c.fecha.slice(0, 4)}`; grupos.set(k, [...(grupos.get(k) ?? []), c]); }
    const filas = [...grupos].sort(([a], [b]) => a.localeCompare(b)).map(([k, l]) => {
      const [nombre, anio] = k.split("|");
      return [nombre, anio, l.length, suma(l.map((c) => c.cobrado)), suma(l.map((c) => c.gastos)), suma(l.map((c) => c.ganancia))] as Celda[];
    });
    return {
      columnas: titulos("Taller", "Año", "#Ediciones cerradas", "#Cobrado", "#Gastos", "#Ganancia"), filas,
      totales: ["Total", "", cierres.length, suma(cierres.map((c) => c.cobrado)), suma(cierres.map((c) => c.gastos)), suma(cierres.map((c) => c.ganancia))],
    };
  }
  if (reporte === "repartos") {
    return {
      columnas: titulos("Cierre", "Taller", "#Ganancia", "#Fondo", "#Mi parte", "#Socia", "#Retenido", "#Pagado a la socia"), horizontal: true,
      filas: cierres.map((c) => [verFecha(c.fecha), `${c.taller} · ${c.nombre}`, c.ganancia, c.fondo, c.parte_propia, c.parte_socia, c.retencion, num(aCentavos(c.parte_socia) - aCentavos(c.retencion))]),
      totales: ["Total", "", suma(cierres.map((c) => c.ganancia)), suma(cierres.map((c) => c.fondo)), suma(cierres.map((c) => c.parte_propia)),
        suma(cierres.map((c) => c.parte_socia)), suma(cierres.map((c) => c.retencion)), num(cierres.reduce((a, c) => a + aCentavos(c.parte_socia) - aCentavos(c.retencion), 0n))],
    };
  }
  if (reporte === "fondo") {
    let acumulado = 0n;
    const filas = [...cierres].reverse().map((c) => { acumulado += aCentavos(c.fondo); return [verFecha(c.fecha), `${c.taller} · ${c.nombre}`, c.fondo, num(acumulado)] as Celda[]; });
    return { columnas: titulos("Cierre", "Taller", "#Aporte", "#Acumulado"), filas, totales: ["Total", "", num(acumulado), null] };
  }

  const ids = new Set(suyas(ediciones).map((e) => e.id));
  const inscripciones = (await inscripcionesDe(tx, { edicionId: f.edicionId })).filter((i) => !f.tallerId || i.taller_id === f.tallerId);
  if (reporte === "cobrar") {
    const l = inscripciones.filter((i) => debe(i) > 0n && ids.has(i.edicion_id ?? ""));
    return {
      columnas: titulos("Participante", "Teléfono", "Taller", "#Precio", "#Abonado", "#Saldo"), horizontal: true,
      filas: l.map((i) => [i.nombre, i.telefono ?? "", `${i.taller} · ${i.edicion}`, i.precio, i.pagado, num(debe(i))]),
      totales: ["Total", "", "", suma(l.map((i) => i.precio)), suma(l.map((i) => i.pagado)), num(l.reduce((a, i) => a + debe(i), 0n))],
    };
  }
  if (reporte === "interesados") {
    const l = inscripciones.filter((i) => dentro(i.creado));
    return {
      columnas: titulos("Anotado", "Nombre", "Teléfono", "Taller", "Origen", "Estado"), horizontal: true,
      filas: l.map((i) => [verFecha(i.creado), i.nombre, i.telefono ?? "", i.taller ?? i.pide ?? "", i.origen, ESTADOS_INTERESADO[i.estado]]),
    };
  }
  const filas: Celda[][] = [];
  if (reporte === "asistencia") {
    const { asistencia_minima } = await reglasDe(tx);
    for (const e of suyas(ediciones)) {
      const cumple = await cumplimientoDe(tx, e.id, asistencia_minima);
      for (const i of inscripciones.filter((x) => x.edicion_id === e.id && cumple.has(x.id))) {
        const c = cumple.get(i.id)!;
        filas.push([i.nombre, taller(e), c.asistio, c.sesiones, c.cumple ? "Cumple" : c.falta ?? ""]);
      }
    }
    return { columnas: titulos("Participante", "Taller", "#Asistió", "#Sesiones", "Certificado"), filas };
  }
  for (const e of suyas(ediciones)) {
    const envios = await enviosDe(tx, e.id);
    if (!envios.length) continue;
    const nombres = new Map(((await encuestaDe(tx, e.taller_id))?.resultados ?? []).map((r) => [r.letra, r.nombre]));
    for (const v of envios) {
      const i = inscripciones.find((x) => x.id === v.inscripcion_id);
      if (i) filas.push([i.nombre, taller(e), v.respondida_en ? verFecha(v.respondida_en) : "Sin contestar", v.resultado ? nombres.get(v.resultado) ?? v.resultado : ""]);
    }
  }
  return { columnas: titulos("Participante", "Taller", "Contestada", "Resultado"), filas };
}
