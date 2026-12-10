import type { Tx } from "./db";
import type { Tabla } from "./exportar.ts";
import { aCentavos, deCentavos, leerMonto, verFecha } from "./montos.ts";
import { CONCEPTOS_BALANCE } from "./saldos-registro.ts";

// Estados financieros escritos a mano: la firma pone cada monto y el sistema suma, comprueba que cuadre y arma el documento.

export const LINEAS_RESULTADOS = [
  { clave: "ingresos", nombre: "Ingresos operacionales" },
  { clave: "costo", nombre: "Costo de ventas" },
  { clave: "gastos_personal", nombre: "Sueldos y gastos de personal" },
  { clave: "gastos_generales", nombre: "Gastos generales y administrativos" },
  { clave: "depreciacion", nombre: "Depreciación y amortización" },
  { clave: "otros_ingresos", nombre: "Otros ingresos" },
  { clave: "financieros", nombre: "Gastos financieros" },
  { clave: "otros_gastos", nombre: "Otros gastos" },
  { clave: "isr", nombre: "Impuesto sobre la renta" },
] as const;
// «Resultados de años anteriores» puede ser una pérdida; todo lo demás va en positivo.
const NEGATIVOS = new Set<string>(["acumulados"]);

export type Montos = Record<string, string>;

export function leerMontos(fd: FormData): Montos | string {
  const r: Montos = {};
  for (const c of [...LINEAS_RESULTADOS, ...CONCEPTOS_BALANCE]) {
    const t = String(fd.get(c.clave) ?? "").trim();
    if (!t) continue;
    const m = leerMonto(t.replace(/^-/, ""));
    if (m === null) return `«${c.nombre}»: el monto no es válido.`;
    const v = aCentavos(m) * (t.startsWith("-") ? -1n : 1n);
    if (v < 0n && !NEGATIVOS.has(c.clave)) return `«${c.nombre}» no puede ser negativo.`;
    r[c.clave] = deCentavos(v);
  }
  return r;
}

export type Linea = { texto: string; monto: bigint | null; fuerte?: boolean };

export function armarEstados(montos: Montos) {
  const v = (clave: string) => (montos[clave] ? aCentavos(montos[clave].replace(/^-/, "")) * (montos[clave].startsWith("-") ? -1n : 1n) : 0n);
  const bruta = v("ingresos") - v("costo");
  const operacion = bruta - v("gastos_personal") - v("gastos_generales") - v("depreciacion");
  const antes = operacion + v("otros_ingresos") - v("financieros") - v("otros_gastos");
  const neta = antes - v("isr");
  const linea = (clave: string): Linea[] => (montos[clave] ? [{ texto: [...LINEAS_RESULTADOS, ...CONCEPTOS_BALANCE].find((c) => c.clave === clave)!.nombre, monto: v(clave) }] : []);
  const total = (texto: string, monto: bigint): Linea => ({ texto, monto, fuerte: true });
  const titulo = (texto: string): Linea => ({ texto, monto: null, fuerte: true });

  const resultados: Linea[] = [
    ...linea("ingresos"), ...linea("costo"), total("Utilidad bruta", bruta),
    ...linea("gastos_personal"), ...linea("gastos_generales"), ...linea("depreciacion"), total("Utilidad en operaciones", operacion),
    ...linea("otros_ingresos"), ...linea("financieros"), ...linea("otros_gastos"), total("Utilidad antes del impuesto sobre la renta", antes),
    ...linea("isr"), total("Utilidad (pérdida) neta del período", neta),
  ];

  const grupo = (nombre: string) => CONCEPTOS_BALANCE.filter((c) => c.grupo === nombre);
  const suma = (nombre: string) => grupo(nombre).reduce((s, c) => s + v(c.clave), 0n);
  const bloque = (nombre: string): Linea[] => [titulo(nombre), ...grupo(nombre).flatMap((c) => linea(c.clave))];
  const activos = suma("Activos corrientes") + suma("Activos no corrientes");
  const pasivos = suma("Pasivos");
  const patrimonio = suma("Patrimonio") + neta;
  const situacion: Linea[] = [
    ...bloque("Activos corrientes"), total("Total activos corrientes", suma("Activos corrientes")),
    ...bloque("Activos no corrientes"), total("Total activos no corrientes", suma("Activos no corrientes")),
    total("Total activos", activos),
    ...bloque("Pasivos"), total("Total pasivos", pasivos),
    ...bloque("Patrimonio"), { texto: "Resultado del período", monto: neta }, total("Total patrimonio", patrimonio),
    total("Total pasivos y patrimonio", pasivos + patrimonio),
  ];
  return { resultados, situacion, neta, activos, diferencia: activos - pasivos - patrimonio };
}

export function tablaEstados(montos: Montos, p: { desde: string; hasta: string; empresa: string; notas: string | null; preparadoPor: string; generado: string }): Tabla {
  const e = armarEstados(montos);
  const filas: (string | null)[][] = [], negritas: number[] = [];
  const poner = (texto: string, monto: bigint | null, fuerte = false) => {
    if (fuerte) negritas.push(filas.length);
    filas.push([texto, monto === null ? "" : deCentavos(monto)]);
  };
  poner(`Estado de resultados · del ${verFecha(p.desde)} al ${verFecha(p.hasta)}`, null, true);
  for (const l of e.resultados) poner(l.texto, l.monto, l.fuerte);
  poner(" ", null);
  poner(`Estado de situación financiera · al ${verFecha(p.hasta)}`, null, true);
  for (const l of e.situacion) poner(l.texto, l.monto, l.fuerte);
  if (p.notas) { poner(" ", null); poner("Notas", null, true); for (const n of p.notas.split("\n").filter(Boolean)) poner(n, null); }
  return {
    titulo: "Estados financieros", empresa: p.empresa, detalle: `Del ${verFecha(p.desde)} al ${verFecha(p.hasta)} · cifras en pesos dominicanos`, generado: p.generado,
    columnas: [{ titulo: "Concepto", ancho: 60 }, { titulo: "RD$", num: true, ancho: 20 }], filas, negritas,
    firmas: [{ rol: "Preparado por", nombre: p.preparadoPor }, { rol: "Aprobado por", nombre: "" }], sinMarca: true,
  };
}

export type Guardado = { montos: Montos; notas: string | null; por: string | null; en: Date | null };

export async function estadoManualDe(tx: Tx, desde: string, hasta: string): Promise<Guardado> {
  const [r] = await tx<Guardado[]>`
    SELECT e.montos, e.notas, u.nombre AS por, e.actualizado_en AS en FROM estados_manuales e LEFT JOIN usuarios u ON u.id = e.actualizado_por
     WHERE e.desde = ${desde} AND e.hasta = ${hasta}`;
  return r ?? { montos: {}, notas: null, por: null, en: null };
}

export const guardarEstadoManual = (tx: Tx, p: { empresaId: string; usuarioId: string; desde: string; hasta: string; montos: Montos; notas: string | null }) => tx`
  INSERT INTO estados_manuales (empresa_id, desde, hasta, montos, notas, actualizado_por)
  VALUES (${p.empresaId}, ${p.desde}, ${p.hasta}, ${tx.json(p.montos)}, ${p.notas}, ${p.usuarioId})
  ON CONFLICT (empresa_id, desde, hasta) DO UPDATE SET montos = EXCLUDED.montos, notas = EXCLUDED.notas, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`;

export const periodosGuardados = (tx: Tx) => tx<{ desde: string; hasta: string }[]>`
  SELECT to_char(desde, 'YYYY-MM-DD') AS desde, to_char(hasta, 'YYYY-MM-DD') AS hasta FROM estados_manuales ORDER BY hasta DESC, desde DESC`;

export const CARPETA_ESTADOS = "05";
