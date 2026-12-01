// Configuración tributaria: catálogos de comprobantes y obligaciones de la DGII, y el cálculo de impuestos y retenciones.
// Montos en centavos (bigint) y tasas en diezmilésimas de punto porcentual (18 % = 180000n). Nunca floats.

import { redondearDiv } from "./calculos.ts";
import type { Tx } from "./db";

export const TIPOS_IMPUESTO: Record<string, string> = {
  itbis: "ITBIS",
  exento: "Exento de ITBIS",
  isc: "Selectivo al consumo (ISC)",
  propina: "Propina legal",
  otro: "Otro impuesto o cargo",
};

export const IMPUESTOS_RETENIDOS: Record<string, string> = {
  itbis: "ITBIS (porcentaje del ITBIS facturado)",
  isr: "ISR (porcentaje del monto sin ITBIS)",
};

// Tipo de retención de ISR que pide el formato 606.
export const CODIGOS_606: Record<number, string> = {
  1: "Alquileres",
  2: "Honorarios por servicios",
  3: "Otras rentas",
  4: "Otras rentas (rentas presuntas)",
  5: "Intereses pagados a personas jurídicas",
  6: "Intereses pagados a personas físicas",
  7: "Retención por proveedores del Estado",
  8: "Juegos telefónicos",
  9: "Retenciones subsector ganadería de carne bovina",
};

// Conceptos del IR-17 (casillas 1 a 24) con su tasa en centésimas de porcentaje, del formulario oficial
// «IR-17-2026, desde julio 2026 en adelante» (hoja «Check list», códigos 1 a 24; tasas de la Ley 30-26).
export const CONCEPTOS_IR17: [string, bigint][] = [
  ["Alquileres", 1500n],
  ["Honorarios por servicios independientes", 1500n],
  ["Premios (Ley 253-12)", 2500n],
  ["Transferencia de título y propiedades", 200n],
  ["Dividendos (Ley 253-12)", 1000n],
  ["Intereses a personas jurídicas o entidades no residentes (Ley 253-12)", 1000n],
  ["Intereses a personas jurídicas o entidades no residentes (Ley 57-2007)", 500n],
  ["Intereses a personas físicas no residentes (Ley 253-12)", 1000n],
  ["Intereses a personas físicas no residentes (Leyes 57-2007 y 253-12)", 500n],
  ["Remesas al exterior (Ley 253-12)", 2700n],
  ["Intereses pagados por entidades no financieras a personas físicas residentes", 1000n],
  ["Pagos a proveedores del Estado (Ley 253-12)", 500n],
  ["Juegos telefónicos (Norma 08-2011)", 500n],
  ["Ganancia de capital (Norma 07-2011)", 100n],
  ["Juegos vía internet (Ley 139-11, Art. 7)", 1000n],
  ["Otras rentas (Ley 11-92, Art. 309 Lit. f modificado por Ley 30-26)", 1500n],
  ["Otras rentas (Decreto 139-98, Art. 70 Lit. a y b)", 300n],
  ["Otras retenciones (Norma 07-2007 modificado por Ley 30-26)", 300n],
  ["Intereses pagados por entidades financieras a personas jurídicas residentes (Norma 13-2011)", 100n],
  ["Intereses pagados por entidades financieras a personas físicas residentes (Ley 253-12)", 1000n],
  ["Adquisición de bienes de personas físicas del subsector de ganadería de carne bovina que son proveedores informales (Norma 04-25)", 100n],
  ["Regalías o derechos pagados a no residentes (Art. 305-1, Ley 30-26)", 1500n],
  ["Licencias de software, publicidad en línea y almacenamiento de datos a no residentes (Art. 305-2, Ley 30-26)", 1500n],
  ["Remesas al exterior (mayores a 1,000 millones, Ley 30-26)", 3000n],
];
// Tipo de ingreso del formato 607 (campo 5 del instructivo de la DGII).
export const TIPOS_INGRESO: Record<string, string> = {
  "01": "Ingresos por operaciones (no financieros)",
  "02": "Ingresos financieros",
  "03": "Ingresos extraordinarios",
  "04": "Ingresos por arrendamientos",
  "05": "Ingresos por venta de activo depreciable",
  "06": "Otros ingresos",
};

export type Uso = "venta" | "compra";
export type TipoComprobante = { nombre: string; uso: Uso; detalle: string; equivalente?: string };

// Comprobantes fiscales (Norma General 06-2018 y 05-19) y sus equivalentes electrónicos (e-CF).
export const COMPROBANTES: Record<string, TipoComprobante> = {
  B01: { nombre: "Crédito fiscal", uso: "venta", detalle: "Ventas a empresas o personas que sustentan costos y gastos o el crédito del ITBIS", equivalente: "E31" },
  B02: { nombre: "Consumo", uso: "venta", detalle: "Ventas a consumidores finales", equivalente: "E32" },
  B03: { nombre: "Nota de débito", uso: "venta", detalle: "Aumenta el valor de un comprobante ya emitido", equivalente: "E33" },
  B04: { nombre: "Nota de crédito", uso: "venta", detalle: "Descuentos, devoluciones o anulación parcial de un comprobante emitido", equivalente: "E34" },
  B11: { nombre: "Compras", uso: "compra", detalle: "Lo emite el comprador al adquirir de personas físicas que no emiten comprobantes", equivalente: "E41" },
  B12: { nombre: "Registro único de ingresos", uso: "venta", detalle: "Registra en un solo comprobante las ventas del día a consumidores finales" },
  B13: { nombre: "Gastos menores", uso: "compra", detalle: "Gastos menores del personal en funciones de la empresa (peajes, parqueos, combustible…)", equivalente: "E43" },
  B14: { nombre: "Régimen especial", uso: "venta", detalle: "Ventas a personas o entidades exentas o en regímenes especiales (zonas francas, etc.)", equivalente: "E44" },
  B15: { nombre: "Gubernamental", uso: "venta", detalle: "Ventas al Estado", equivalente: "E45" },
  B16: { nombre: "Exportaciones", uso: "venta", detalle: "Ventas de bienes al exterior", equivalente: "E46" },
  B17: { nombre: "Pagos al exterior", uso: "compra", detalle: "Lo emite quien paga a personas o empresas no residentes", equivalente: "E47" },
};

// Los e-CF llevan el mismo nombre que su equivalente impreso.
for (const [b, t] of Object.entries({ ...COMPROBANTES })) {
  if (t.equivalente) COMPROBANTES[t.equivalente] = { ...t, equivalente: b, detalle: `Electrónico. ${t.detalle}` };
}

export const esElectronico = (tipo: string) => tipo.startsWith("E");
export const digitosSecuencia = (tipo: string) => (esElectronico(tipo) ? 10 : 8);
export const numeroComprobante = (tipo: string, n: bigint | number | string) => tipo + String(n).padStart(digitosSecuencia(tipo), "0");

export type PerfilFiscal = {
  tipo_persona: "juridica" | "fisica"; regimen: string; contribuye_itbis: boolean; agente_retencion: boolean;
  emisor_ecf: boolean; ecf_desde: string | null; ecf_via?: "gratuito" | "proveedor" | null; ecf_proveedor?: string | null;
};

export type Obligacion = {
  clave: string; nombre: string; formulario: string; periodicidad: "Mensual" | "Anual"; vence: string;
  sugerida: (p: PerfilFiscal) => boolean; motivo: string;
};

// Obligaciones más comunes ante la DGII. La firma marca cuáles aplican a cada cliente; la sugerencia sale del perfil fiscal.
export const OBLIGACIONES: Obligacion[] = [
  { clave: "it1", nombre: "Declaración y pago del ITBIS", formulario: "IT-1", periodicidad: "Mensual", vence: "Día 20 del mes siguiente",
    sugerida: (p) => p.contribuye_itbis && p.regimen !== "rst", motivo: "Contribuyente de ITBIS fuera del RST" },
  { clave: "ir17", nombre: "Retenciones y retribuciones complementarias", formulario: "IR-17", periodicidad: "Mensual", vence: "Día 10 del mes siguiente",
    sugerida: (p) => p.agente_retencion, motivo: "Agente de retención" },
  { clave: "ir3", nombre: "Retenciones a asalariados", formulario: "IR-3", periodicidad: "Mensual", vence: "Día 10 del mes siguiente",
    sugerida: () => false, motivo: "Márcala si la empresa tiene empleados" },
  { clave: "f606", nombre: "Compras de bienes y servicios", formulario: "606", periodicidad: "Mensual", vence: "Día 15 del mes siguiente",
    sugerida: (p) => p.regimen !== "rst", motivo: "Norma General 07-2018 (se envía aunque no haya operaciones)" },
  { clave: "f607", nombre: "Ventas de bienes y servicios", formulario: "607", periodicidad: "Mensual", vence: "Día 15 del mes siguiente",
    sugerida: (p) => p.regimen !== "rst", motivo: "Norma General 07-2018 (se envía aunque no haya operaciones)" },
  { clave: "f608", nombre: "Comprobantes anulados", formulario: "608", periodicidad: "Mensual", vence: "Día 15 del mes siguiente",
    sugerida: (p) => p.regimen !== "rst", motivo: "Norma General 07-2018 (se envía aunque no haya operaciones)" },
  { clave: "f609", nombre: "Pagos al exterior", formulario: "609", periodicidad: "Mensual", vence: "Día 15 del mes siguiente",
    sugerida: () => false, motivo: "Márcala si la empresa paga a personas o empresas del exterior" },
  { clave: "anticipo", nombre: "Anticipo del impuesto sobre la renta", formulario: "Anticipo ISR", periodicidad: "Mensual", vence: "Día 15 del mes siguiente",
    sugerida: (p) => p.tipo_persona === "juridica" && p.regimen === "ordinario", motivo: "Persona jurídica del régimen ordinario" },
  { clave: "ir2", nombre: "Impuesto sobre la renta de sociedades", formulario: "IR-2", periodicidad: "Anual", vence: "120 días después del cierre fiscal",
    sugerida: (p) => p.tipo_persona === "juridica" && p.regimen !== "rst", motivo: "Persona jurídica" },
  { clave: "ir1", nombre: "Impuesto sobre la renta de personas físicas", formulario: "IR-1", periodicidad: "Anual", vence: "En marzo, según el calendario de la DGII",
    sugerida: (p) => p.tipo_persona === "fisica" && p.regimen !== "rst", motivo: "Persona física" },
  { clave: "rst", nombre: "Declaración jurada del Régimen Simplificado", formulario: "RST", periodicidad: "Anual", vence: "Según el calendario de la DGII",
    sugerida: (p) => p.regimen === "rst", motivo: "Inscrita en el RST" },
];

export const CLAVES_OBLIGACION = new Set(OBLIGACIONES.map((o) => o.clave));

// ───── Tasas ─────

// "18", "18.5", "18.0000" -> 180000n. Devuelve null si no es una tasa válida entre 0 y 100.
export function leerPorcentaje(v: string): bigint | null {
  const s = v.replace(",", ".").replace("%", "").trim();
  if (!/^\d{1,3}(\.\d{1,4})?$/.test(s)) return null;
  const [e, d = ""] = s.split(".");
  const n = BigInt(e) * 10000n + BigInt(d.padEnd(4, "0"));
  return n <= 1000000n ? n : null;
}

export function porcentajeTexto(t: bigint): string {
  const e = t / 10000n;
  const d = (t % 10000n).toString().padStart(4, "0").replace(/0+$/, "");
  return d ? `${e}.${d}` : `${e}`;
}

export const verPorcentaje = (t: string | bigint) => `${porcentajeTexto(typeof t === "bigint" ? t : leerPorcentaje(t) ?? 0n)} %`;

// Porcentaje de un monto en centavos, redondeado al centavo (mitad hacia arriba).
export function aplicarTasa(centavos: bigint, tasa: bigint): bigint {
  return redondearDiv(centavos * tasa, 1000000n);
}

// El ITBIS de una factura de un tercero se guarda tal como viene (entrega F): las facturas redondean por renglón, así que puede diferir en
// centavos del calculado. Más de RD$1.00 de diferencia ya no es redondeo: devuelve null.
export function itbisDeFactura(exacto: bigint | undefined, calculado: bigint): bigint | null {
  if (exacto === undefined) return calculado;
  const diferencia = exacto > calculado ? exacto - calculado : calculado - exacto;
  return exacto >= 0n && diferencia <= 100n ? exacto : null;
}

// ───── Cálculo de una operación ─────

export type ImpuestoCalculo = { tasa: bigint; tipo: string };
export type LineaCalculo = { monto: bigint; impuestos: ImpuestoCalculo[] };
export type RetencionCalculo = { impuesto: "itbis" | "isr"; tasa: bigint };

// Cada línea puede llevar varios impuestos sobre el mismo monto (p. ej. ITBIS 18 % y propina legal 10 %), calculados por línea.
// Las retenciones van sobre el total: las de ITBIS sobre el ITBIS facturado, las de ISR sobre el monto sin impuestos.
export function calcularOperacion(lineas: LineaCalculo[], retenciones: RetencionCalculo[]) {
  const detalle = lineas.map((l) => ({ ...l, montos: l.impuestos.map((i) => aplicarTasa(l.monto, i.tasa)) }));
  const suma = (filtro: (tipo: string) => boolean) =>
    detalle.reduce((s, l) => s + l.montos.reduce((t, m, i) => t + (filtro(l.impuestos[i].tipo) ? m : 0n), 0n), 0n);
  const subtotal = detalle.reduce((s, l) => s + l.monto, 0n);
  const itbis = suma((t) => t === "itbis");
  const otros = suma((t) => t !== "itbis");
  const total = subtotal + itbis + otros;
  const retenido = retenciones.map((r) => ({ ...r, monto: aplicarTasa(r.impuesto === "itbis" ? itbis : subtotal, r.tasa) }));
  const totalRetenido = retenido.reduce((s, r) => s + r.monto, 0n);
  return { lineas: detalle, subtotal, itbis, otros, total, retenciones: retenido, totalRetenido, neto: total - totalRetenido };
}

// ───── Lectura de la configuración ─────

export type Impuesto = {
  id: string; nombre: string; tipo: string; tasa: string; cuenta_ventas_id: string | null; cuenta_compras_id: string | null;
  vigente_desde: string; vigente_hasta: string | null; activo: boolean; nota: string | null;
};
export type Retencion = {
  id: string; nombre: string; impuesto: "itbis" | "isr"; tasa: string; cuenta_por_terceros_id: string; cuenta_a_terceros_id: string;
  codigo_606: number | null; codigo_ir17: number | null; vigente_desde: string; vigente_hasta: string | null; activo: boolean; nota: string | null;
};

export async function listarImpuestos(tx: Tx, vigentesAl?: string): Promise<Impuesto[]> {
  return tx<Impuesto[]>`
    SELECT id, nombre, tipo, tasa::text, cuenta_ventas_id, cuenta_compras_id, to_char(vigente_desde, 'YYYY-MM-DD') AS vigente_desde,
           to_char(vigente_hasta, 'YYYY-MM-DD') AS vigente_hasta, activo, nota
      FROM impuestos
     WHERE ${vigentesAl ?? null}::date IS NULL
        OR (activo AND vigente_desde <= ${vigentesAl ?? null}::date AND (vigente_hasta IS NULL OR vigente_hasta >= ${vigentesAl ?? null}::date))
     ORDER BY activo DESC, tipo <> 'itbis', tipo, tasa DESC, vigente_desde DESC`;
}

export async function listarRetenciones(tx: Tx, vigentesAl?: string): Promise<Retencion[]> {
  return tx<Retencion[]>`
    SELECT id, nombre, impuesto, tasa::text, cuenta_por_terceros_id, cuenta_a_terceros_id, codigo_606, codigo_ir17,
           to_char(vigente_desde, 'YYYY-MM-DD') AS vigente_desde, to_char(vigente_hasta, 'YYYY-MM-DD') AS vigente_hasta, activo, nota
      FROM retenciones
     WHERE ${vigentesAl ?? null}::date IS NULL
        OR (activo AND vigente_desde <= ${vigentesAl ?? null}::date AND (vigente_hasta IS NULL OR vigente_hasta >= ${vigentesAl ?? null}::date))
     ORDER BY activo DESC, impuesto DESC, tasa, vigente_desde DESC`;
}

// En un cliente sin contabilidad las cuentas no se eligen ni se ven (entrega F): la base las pide igual, así que se toman las de otra tasa
// o retención igual y, si no hay ninguna, las del catálogo. Devuelve null si tampoco están en el catálogo.
export async function cuentasDeImpuesto(tx: Tx, tipo: string): Promise<{ ventas: string; compras: string } | null> {
  const [r] = await tx<{ ventas: string | null; compras: string | null }[]>`
    SELECT i.cuenta_ventas_id AS ventas, i.cuenta_compras_id AS compras FROM impuestos i
      JOIN cuentas v ON v.id = i.cuenta_ventas_id AND v.de_detalle AND v.activa
      JOIN cuentas c ON c.id = i.cuenta_compras_id AND c.de_detalle AND c.activa
     ORDER BY i.tipo = ${tipo} DESC, i.tipo = 'itbis' DESC, i.activo DESC, i.tasa DESC LIMIT 1`;
  if (r?.ventas && r.compras) return { ventas: r.ventas, compras: r.compras };
  const [k] = await tx<{ ventas: string | null; compras: string | null }[]>`
    SELECT (SELECT id FROM cuentas WHERE codigo = '210201' AND de_detalle AND activa) AS ventas,
           (SELECT id FROM cuentas WHERE codigo = '110401' AND de_detalle AND activa) AS compras`;
  return k.ventas && k.compras ? { ventas: k.ventas, compras: k.compras } : null;
}

export async function cuentasDeRetencion(tx: Tx, impuesto: "itbis" | "isr"): Promise<{ porTerceros: string; aTerceros: string } | null> {
  const [r] = await tx<{ por: string; a: string }[]>`
    SELECT r.cuenta_por_terceros_id AS por, r.cuenta_a_terceros_id AS a FROM retenciones r
      JOIN cuentas p ON p.id = r.cuenta_por_terceros_id AND p.de_detalle AND p.activa
      JOIN cuentas t ON t.id = r.cuenta_a_terceros_id AND t.de_detalle AND t.activa
     WHERE r.impuesto = ${impuesto} ORDER BY r.activo DESC LIMIT 1`;
  if (r) return { porTerceros: r.por, aTerceros: r.a };
  const [k] = await tx<{ por: string | null; a: string | null }[]>`
    SELECT (SELECT id FROM cuentas WHERE codigo = ${impuesto === "itbis" ? "110404" : "110403"} AND de_detalle AND activa) AS por,
           (SELECT id FROM cuentas WHERE codigo = ${impuesto === "itbis" ? "210202" : "210203"} AND de_detalle AND activa) AS a`;
  return k.por && k.a ? { porTerceros: k.por, aTerceros: k.a } : null;
}

export function vigenciaTexto(desde: string, hasta: string | null, verFecha: (f: string) => string): string {
  if (desde <= "2000-01-01" && !hasta) return "Sin límite";
  if (desde <= "2000-01-01") return `Hasta el ${verFecha(hasta!)}`;
  return hasta ? `Del ${verFecha(desde)} al ${verFecha(hasta)}` : `Desde el ${verFecha(desde)}`;
}

export async function perfilFiscal(tx: Tx): Promise<PerfilFiscal> {
  const [p] = await tx<PerfilFiscal[]>`
    SELECT tipo_persona, regimen, contribuye_itbis, agente_retencion, emisor_ecf, to_char(ecf_desde, 'YYYY-MM-DD') AS ecf_desde,
           ecf_via, ecf_proveedor
      FROM empresas WHERE id = empresa_actual()`;
  return p;
}

// Obligaciones con lo guardado por la firma o, si nunca se guardó, la sugerencia del perfil.
export async function obligacionesDeEmpresa(tx: Tx, perfil: PerfilFiscal) {
  const guardadas = new Map((await tx<{ clave: string; activa: boolean }[]>`SELECT clave, activa FROM obligaciones_empresa`)
    .map((o) => [o.clave, o.activa]));
  return OBLIGACIONES.map((o) => ({
    ...o,
    sugeridaAhora: o.sugerida(perfil),
    activa: guardadas.get(o.clave) ?? o.sugerida(perfil),
    confirmada: guardadas.has(o.clave),
  }));
}
