// La hoja «Costos del curso» (fase 3, entrega 14; formato del Excel de la administradora). Sin base de datos: la usan la pantalla, que
// calcula mientras se escribe, el servidor y la descarga. Montos en centavos (bigint) y porcentajes en centésimas (5 % = 500).
import { aCentavos, leerMonto } from "./montos.ts";

export const COMO = { una_vez: "Una vez", sesion: "Por sesión", taller: "Por taller", porcentaje: "% del ingreso" } as const;
export type Como = keyof typeof COMO;

// El formato del Excel: de aquí se puede partir la primera vez.
export const FORMATO_EXCEL: [string, Como][] = [
  ["Honorarios del facilitador", "taller"], ["Materiales y papelería", "una_vez"], ["Impresiones y certificados", "una_vez"], ["Alquiler de local", "sesion"],
  ["Refrigerios", "sesion"], ["Publicidad", "una_vez"], ["Diseño gráfico", "una_vez"], ["Plataforma o tecnología", "una_vez"], ["Transporte o logística", "una_vez"],
  ["Equipos y mobiliario", "una_vez"], ["Comisiones", "una_vez"], ["Otros gastos", "una_vez"],
];

export type Linea = { concepto: string; como: Como; monto: string; personaId?: string | null };
export type Curso = { lineas: Linea[]; sesiones: number; cupo: number; cobro: "persona" | "grupo"; precio: string; margen: string };

const centavos = (v: string) => { const m = leerMonto(v); return m === null ? 0n : aCentavos(m); };
const arriba = (a: bigint, b: bigint) => (a + b - 1n) / b;

export function calcular(c: Curso) {
  const sesiones = BigInt(Math.max(1, c.sesiones || 1));
  const cupo = BigInt(Math.max(0, c.cupo || 0));
  const unidades = c.cobro === "grupo" ? 1n : cupo; // a cuántos se les cobra el precio
  const precio = centavos(c.precio);
  const margen = centavos(c.margen); // "30.00" → 3000 centésimas
  const ingreso = precio * unidades;
  let fijo = 0n, pct = 0n;
  for (const l of c.lineas) {
    if (l.como === "porcentaje") pct += centavos(l.monto);
    else fijo += centavos(l.monto) * (l.como === "sesion" ? sesiones : 1n);
  }
  const porLinea = c.lineas.map((l) => l.como === "porcentaje" ? (ingreso * centavos(l.monto) + 5000n) / 10000n : centavos(l.monto) * (l.como === "sesion" ? sesiones : 1n));
  const costo = porLinea.reduce((a, b) => a + b, 0n);
  const utilidad = ingreso - costo;
  // Precio sugerido = costo por quien paga ÷ (1 − margen − porcentajes que salen del propio precio).
  const resto = 10000n - margen - pct;
  const sugerido = unidades > 0n && resto > 0n && fijo > 0n ? arriba(fijo * 10000n, unidades * resto) : null;
  // Punto de equilibrio: cuántos estudiantes cubren el costo (cobrando por persona).
  const limpio = precio * (10000n - pct);
  const equilibrio = c.cobro === "persona" && limpio > 0n ? Number(arriba(fijo * 10000n, limpio)) : null;
  return {
    porLinea, costo, ingreso, utilidad, sugerido, equilibrio,
    porEstudiante: cupo > 0n ? arriba(costo, cupo) : null,
    margenReal: ingreso > 0n ? Number((utilidad * 10000n) / ingreso) / 100 : null,
  };
}

// El estado que se ve: «en curso» y «realizado» salen de las fechas.
export const ESTADOS = { programado: "Programado", abierto: "Abierto", en_curso: "En curso", realizado: "Realizado", cancelado: "Cancelado" } as const;
export type EstadoEdicion = keyof typeof ESTADOS;
export function estadoVisible(estado: string, fechas: string[], hoy: string): EstadoEdicion {
  if (estado !== "abierto" || !fechas.length) return estado as EstadoEdicion;
  const orden = [...fechas].sort();
  if (orden[orden.length - 1] < hoy) return "realizado";
  return orden[0] <= hoy ? "en_curso" : "abierto";
}
export const TONO_ESTADO = { programado: "neutro", abierto: "ok", en_curso: "info", realizado: "neutro", cancelado: "peligro" } as const;

// ───────────── Cierre y reparto (entrega 17) ─────────────
// Todo en centavos. Ganancia = lo cobrado sin ITBIS menos los gastos. Del fondo para abajo solo se reparte si hubo ganancia.
export function repartoDeCierre(d: { cobrado: bigint; itbis: bigint; gastos: bigint; fondoPct: string; fondoBase: "ganancia" | "cobrado"; repartoPct: string; retencionPct: string }) {
  const parte = (monto: bigint, pct: string) => (monto * centavos(pct) + 5000n) / 10000n;
  const ganancia = d.cobrado - d.itbis - d.gastos;
  const positiva = ganancia > 0n ? ganancia : 0n;
  let fondo = parte(d.fondoBase === "cobrado" ? d.cobrado - d.itbis : positiva, d.fondoPct);
  if (fondo > positiva) fondo = positiva;
  const repartir = positiva - fondo;
  const propia = parte(repartir, d.repartoPct);
  const socia = repartir - propia;
  const retencion = parte(socia, d.retencionPct);
  return { ganancia, fondo, repartir, propia, socia, retencion, netoSocia: socia - retencion };
}
