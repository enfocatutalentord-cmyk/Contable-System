import { columnaDe, type Datos } from "./analisis-financiero.ts";
import type { Tx } from "./db";
import { aCentavos, deCentavos, leerMonto, verMonto } from "./montos.ts";
import { sumarDias, sumarMeses } from "./prestaciones.ts";

// Estados financieros y dictamen según los formatos de Patricia (10-dic-2026): la firma escribe los montos del año y del anterior; aquí se
// suman los estados, se arman los cambios en el patrimonio y el flujo de efectivo (método indirecto) y las cifras del análisis. Puro, salvo
// guardar y leer.

export type Linea = { clave: string; nombre: string; nota?: number; signo?: boolean };
export const ACTIVO_CORRIENTE: Linea[] = [
  { clave: "efectivo", nombre: "Efectivo y equivalentes de efectivo", nota: 4 }, { clave: "cxc", nombre: "Cuentas por cobrar comerciales, neto", nota: 5 },
  { clave: "otras_cxc", nombre: "Otras cuentas por cobrar", nota: 5 }, { clave: "inventarios", nombre: "Inventarios", nota: 6 },
  { clave: "anticipados", nombre: "Gastos pagados por anticipado" }, { clave: "anticipo_isr", nombre: "Anticipos de impuesto sobre la renta", nota: 10 },
];
export const ACTIVO_NO_CORRIENTE: Linea[] = [
  { clave: "ppe", nombre: "Propiedad, planta y equipo, neto", nota: 7 }, { clave: "intangibles", nombre: "Activos intangibles, neto" },
  { clave: "depositos", nombre: "Depósitos en garantía" }, { clave: "isr_diferido_activo", nombre: "Impuesto sobre la renta diferido", nota: 10 },
];
export const PASIVO_CORRIENTE: Linea[] = [
  { clave: "proveedores", nombre: "Cuentas por pagar a proveedores", nota: 8 }, { clave: "prestamos_cp", nombre: "Préstamos por pagar, porción corriente", nota: 9 },
  { clave: "impuestos", nombre: "Impuestos y retenciones por pagar (ITBIS, ISR retenido)", nota: 10 }, { clave: "isr_pagar", nombre: "Impuesto sobre la renta por pagar", nota: 10 },
  { clave: "acumulaciones", nombre: "Acumulaciones por pagar (nómina, TSS, regalía)", nota: 8 },
];
export const PASIVO_NO_CORRIENTE: Linea[] = [
  { clave: "prestamos_lp", nombre: "Préstamos por pagar a largo plazo", nota: 9 }, { clave: "relacionadas", nombre: "Cuentas por pagar a partes relacionadas", nota: 13 },
];
export const PATRIMONIO: Linea[] = [
  { clave: "capital", nombre: "Capital social" }, { clave: "reserva", nombre: "Reserva legal" }, { clave: "acumulados", nombre: "Resultados acumulados", signo: true },
];
export const RESULTADOS: Linea[] = [
  { clave: "ingresos", nombre: "Ingresos por ventas y servicios", nota: 12 }, { clave: "costo", nombre: "Costo de ventas", nota: 12 },
  { clave: "gastos_personal", nombre: "Gastos de personal", nota: 12 }, { clave: "gastos_generales", nombre: "Gastos generales y administrativos", nota: 12 },
  { clave: "gastos_ventas", nombre: "Gastos de ventas" }, { clave: "depreciacion", nombre: "Depreciación y amortización", nota: 7 },
  { clave: "ingresos_fin", nombre: "Ingresos financieros" }, { clave: "gastos_fin", nombre: "Gastos financieros", nota: 9 },
  { clave: "otros_netos", nombre: "Otros ingresos (gastos), neto", signo: true }, { clave: "isr", nombre: "Impuesto sobre la renta corriente", nota: 10 },
  { clave: "isr_diferido", nombre: "Impuesto sobre la renta diferido (gasto; en negativo si es ingreso)", nota: 10, signo: true },
  { clave: "ori", nombre: "Otro resultado integral", signo: true },
];
export const MOVIMIENTOS: Linea[] = [
  { clave: "aportes", nombre: "Aportes de capital" }, { clave: "dividendos", nombre: "Dividendos declarados" }, { clave: "a_reserva", nombre: "Transferencia a reserva legal" },
];
const BALANCE = [...ACTIVO_CORRIENTE, ...ACTIVO_NO_CORRIENTE, ...PASIVO_CORRIENTE, ...PASIVO_NO_CORRIENTE, ...PATRIMONIO];
export const TODAS = [...BALANCE, ...RESULTADOS, ...MOVIMIENTOS];

export const OPINIONES = { favorable: "Favorable (sin salvedades)", salvedades: "Con salvedades", desfavorable: "Desfavorable (adversa)", abstencion: "Abstención de opinión" } as const;
export type Opinion = keyof typeof OPINIONES;
export const MARCOS = { pymes: "la Norma Internacional de Información Financiera para las Pequeñas y Medianas Entidades (NIIF para las PYMES)", niif: "las Normas Internacionales de Información Financiera (NIIF)" } as const;

export const TEXTOS = [
  "socio", "icpard", "exequatur", "registro_firma", "ciudad", "fecha_informe", "registro_mercantil", "gerente", "contador", "financiero",
  "fundamento", "empresa_funcionamiento", "enfasis", "otras_cuestiones",
] as const;
export type Texto = (typeof TEXTOS)[number];

export type Informe = { a: Record<string, string>; b: Record<string, string>; textos: Partial<Record<Texto, string>>; opinion: Opinion; marco: keyof typeof MARCOS };
export const INFORME_VACIO: Informe = { a: {}, b: {}, textos: {}, opinion: "favorable", marco: "pymes" };

export function leerInforme(fd: FormData): Informe | string {
  const montos = (col: "a" | "b") => {
    const r: Record<string, string> = {};
    for (const l of TODAS) {
      const t = String(fd.get(`${col}_${l.clave}`) ?? "").trim();
      if (!t) continue;
      const negativo = t.startsWith("-") || /^\(.*\)$/.test(t);
      const m = leerMonto(t.replace(/^-|^\(|\)$/g, ""));
      if (m === null) return `«${l.nombre}»: el monto no es válido.`;
      const v = aCentavos(m) * (negativo ? -1n : 1n);
      if (v < 0n && !l.signo) return `«${l.nombre}» no puede ser negativo.`;
      r[l.clave] = deCentavos(v);
    }
    return r;
  };
  const a = montos("a"); if (typeof a === "string") return a;
  const b = montos("b"); if (typeof b === "string") return b;
  const textos: Informe["textos"] = {};
  for (const k of TEXTOS) {
    const v = String(fd.get(k) ?? "").replace(/\r\n?/g, "\n").trim().slice(0, 4000);
    if (v) textos[k] = v;
  }
  const opinion = String(fd.get("opinion") ?? ""), marco = String(fd.get("marco") ?? "");
  return { a, b, textos, opinion: opinion in OPINIONES ? (opinion as Opinion) : "favorable", marco: marco === "niif" ? "niif" : "pymes" };
}

const centavos = (t: string | undefined) => (t ? aCentavos(t.replace(/^-/, "")) * (t.startsWith("-") ? -1n : 1n) : 0n);

export function armarAnio(m: Record<string, string>) {
  const v = (k: string) => centavos(m[k]);
  const suma = (ls: Linea[]) => ls.reduce((s, l) => s + v(l.clave), 0n);
  const bruta = v("ingresos") - v("costo");
  const gastos = v("gastos_personal") + v("gastos_generales") + v("gastos_ventas") + v("depreciacion");
  const operacion = bruta - gastos;
  const otros = v("ingresos_fin") - v("gastos_fin") + v("otros_netos");
  const antes = operacion + otros;
  const neta = antes - v("isr") - v("isr_diferido");
  const activoCorriente = suma(ACTIVO_CORRIENTE), activoNo = suma(ACTIVO_NO_CORRIENTE);
  const pasivoCorriente = suma(PASIVO_CORRIENTE), pasivoNo = suma(PASIVO_NO_CORRIENTE);
  const patrimonio = suma(PATRIMONIO) + neta;
  const activos = activoCorriente + activoNo, pasivos = pasivoCorriente + pasivoNo;
  return {
    v, hay: Object.keys(m).length > 0, bruta, gastos, operacion, otros, antes, neta, integral: neta + v("ori"),
    activoCorriente, activoNo, activos, pasivoCorriente, pasivoNo, pasivos, patrimonio, diferencia: activos - pasivos - patrimonio,
  };
}
export type Anio = ReturnType<typeof armarAnio>;

// Saldo inicial, movimientos y saldo final del patrimonio de un año: [capital, reserva, acumulados (incluye el resultado)].
export function patrimonioDe(anio: Anio, anterior: Anio | null) {
  const final = [anio.v("capital"), anio.v("reserva"), anio.v("acumulados") + anio.neta];
  const movimientos: [string, bigint[]][] = [
    ["Aportes de capital", [anio.v("aportes"), 0n, 0n]],
    ["Dividendos declarados", [0n, 0n, -anio.v("dividendos")]],
    ["Transferencia a reserva legal", [0n, anio.v("a_reserva"), -anio.v("a_reserva")]],
    ["Utilidad (pérdida) neta del período", [0n, 0n, anio.neta]],
    ["Otro resultado integral", [0n, 0n, anio.v("ori")]],
  ];
  const total = (i: number) => movimientos.reduce((s, m) => s + m[1][i], 0n);
  // Sin el año anterior, el saldo inicial se deduce del final.
  const inicial = anterior ? [anterior.v("capital"), anterior.v("reserva"), anterior.v("acumulados") + anterior.neta] : final.map((f, i) => f - total(i));
  const calculado = inicial.map((x, i) => x + total(i));
  return { inicial, movimientos, final, cuadra: calculado.every((x, i) => x === final[i]) };
}

export type FilaFlujo = { texto: string; monto: bigint | null; fuerte?: boolean };
export function flujoDe(a: Anio, b: Anio) {
  const d = (...k: string[]) => k.reduce((s, x) => s + a.v(x) - b.v(x), 0n);
  const dep = a.v("depreciacion");
  const operacion: [string, bigint][] = [
    ["Utilidad neta del período", a.neta], ["Depreciación y amortización", dep], ["Otro resultado integral", a.v("ori")],
    ["(Aumento) disminución en cuentas por cobrar", -d("cxc", "otras_cxc")], ["(Aumento) disminución en inventarios", -d("inventarios")],
    ["(Aumento) disminución en gastos y anticipos", -d("anticipados", "anticipo_isr", "isr_diferido_activo")],
    ["Aumento (disminución) en cuentas por pagar", d("proveedores")], ["Aumento (disminución) en impuestos y acumulaciones", d("impuestos", "isr_pagar", "acumulaciones")],
  ];
  const inversion: [string, bigint][] = [
    ["Adquisición de propiedad, planta, equipo e intangibles, neta", -(d("ppe", "intangibles") + dep)], ["Depósitos en garantía", -d("depositos")],
  ];
  const financiamiento: [string, bigint][] = [
    ["Préstamos obtenidos (pagados), neto", d("prestamos_cp", "prestamos_lp")], ["Cuentas con partes relacionadas", d("relacionadas")],
    ["Aportes de capital", d("capital")], ["Dividendos pagados", -a.v("dividendos")],
  ];
  const total = (x: [string, bigint][]) => x.reduce((s, f) => s + f[1], 0n);
  const bloque = (titulo: string, x: [string, bigint][], pie: string): FilaFlujo[] =>
    [{ texto: titulo, monto: null, fuerte: true }, ...x.filter((f) => f[1] !== 0n).map(([texto, monto]) => ({ texto, monto })), { texto: pie, monto: total(x), fuerte: true }];
  const neto = total(operacion) + total(inversion) + total(financiamiento);
  const filas: FilaFlujo[] = [
    ...bloque("Flujos de efectivo por actividades de operación", operacion, "Efectivo neto de actividades de operación"),
    ...bloque("Flujos de efectivo por actividades de inversión", inversion, "Efectivo neto de actividades de inversión"),
    ...bloque("Flujos de efectivo por actividades de financiamiento", financiamiento, "Efectivo neto de actividades de financiamiento"),
    { texto: "Aumento (disminución) neto del efectivo", monto: neto }, { texto: "Efectivo y equivalentes al inicio del año", monto: b.v("efectivo") },
    { texto: "Efectivo y equivalentes al final del año", monto: b.v("efectivo") + neto, fuerte: true },
  ];
  return { filas, cuadra: b.v("efectivo") + neto === a.v("efectivo") };
}

// Lo que hay que revisar antes de emitir. Vacío = todo cuadra.
export function revisar(i: Informe): string[] {
  const a = armarAnio(i.a), b = armarAnio(i.b);
  const r: string[] = [];
  const dif = (x: Anio, cual: string) => { if (x.diferencia !== 0n) r.push(`El ${cual} no cuadra por RD$${verMonto(deCentavos(x.diferencia < 0n ? -x.diferencia : x.diferencia))}: los activos deben ser iguales a los pasivos más el patrimonio.`); };
  if (!a.hay) return ["Escribe los montos del año."];
  dif(a, "año");
  if (b.hay) {
    dif(b, "año anterior");
    if (!patrimonioDe(a, b).cuadra) r.push("El patrimonio no sale del año anterior: revisa los aportes, los dividendos, la reserva y los resultados acumulados.");
    if (!flujoDe(a, b).cuadra) r.push("El flujo de efectivo no llega al efectivo del año: revisa los montos de los dos años.");
  }
  return r;
}

export const periodoDelInforme = (cierre: string) => ({ desde: sumarDias(sumarMeses(cierre, -12), 1), hasta: cierre });

// Las cifras para las razones del análisis financiero.
export function cifrasDe(i: Informe, cierre: string): Datos[] {
  const col = (m: Record<string, string>, hasta: string): Datos | null => {
    const x = armarAnio(m);
    if (!x.hay) return null;
    const p = periodoDelInforme(hasta);
    return columnaDe(hasta.slice(0, 4), p.desde, p.hasta, {
      ingresos: x.v("ingresos"), costo: x.v("costo"), utilidadNeta: x.neta, activoCorriente: x.activoCorriente, inventarios: x.v("inventarios"),
      cxc: x.v("cxc"), activos: x.activos, pasivoCorriente: x.pasivoCorriente, pasivos: x.pasivos, patrimonio: x.patrimonio,
    });
  };
  return [col(i.a, cierre), col(i.b, sumarMeses(cierre, -12))].filter((c): c is Datos => !!c);
}

export async function informeDe(tx: Tx, cierre: string): Promise<{ datos: Informe; guardado: boolean }> {
  const [r] = await tx<{ datos: Informe }[]>`SELECT datos FROM informes_financieros WHERE cierre = ${cierre}`;
  return { datos: r ? { ...INFORME_VACIO, ...r.datos } : INFORME_VACIO, guardado: !!r };
}

export const guardarInforme = (tx: Tx, d: { empresaId: string; usuarioId: string; cierre: string; datos: Informe }) => tx`
  INSERT INTO informes_financieros (empresa_id, cierre, datos, actualizado_por) VALUES (${d.empresaId}, ${d.cierre}, ${tx.json(d.datos)}, ${d.usuarioId})
  ON CONFLICT (empresa_id, cierre) DO UPDATE SET datos = EXCLUDED.datos, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`;

export const cierresGuardados = async (tx: Tx) => (await tx<{ c: string }[]>`SELECT to_char(cierre, 'YYYY-MM-DD') AS c FROM informes_financieros ORDER BY cierre DESC`).map((x) => x.c);
