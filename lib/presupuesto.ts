import type { Tx } from "./db.ts";
import { TIPOS_META } from "./presupuesto-metas.ts";
import { cuentaBajo } from "./empresa-propia.ts";
import { aCentavos, deCentavos } from "./montos.ts";
import { planDelAnio } from "./plan-presupuesto.ts";

// Prioridad 1.6 del prompt de Patricia (20-nov-2026): el presupuesto de Empire como el Excel «Presupuesto_Empire_12_meses».
// Rediseño por menú, entrega E (1-dic-2026): es el centro. Cada categoría tiene su cuenta y lo real sale de todo lo que de verdad se pagó
// —salidas, pagos a suplidores y lo registrado en el banco o en asientos—. Lo personal no es de Empire: no entra.

export type ListaPresupuesto = "oficina" | "personal" | "ingreso" | "meta";
export const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];

// Categorías de la hoja «Configuración» del Excel (se pueden agregar, renombrar o quitar desde la pantalla).
export const CATEGORIAS_OFICINA = [
  "Alquiler local", "Electricidad oficina", "Internet oficina", "Nómina", "Software", "Marketing", "Transporte laboral", "Material gastable",
  "Compra de equipos", "Otros gastos operativos", "Comisiones", "Otras comisiones", "Impuestos",
];
// La cuenta del catálogo que le toca a cada una, cuando es evidente. Las demás se unen en la pantalla.
export const CUENTAS_SUGERIDAS: Record<string, string> = {
  "Alquiler local": "610201", "Electricidad oficina": "610202", "Internet oficina": "610204", "Nómina": "610101", Software: "610211",
  Marketing: "610209", "Material gastable": "610206", "Otros gastos operativos": "610214", Impuestos: "610213",
};
// Lo que se paga de la aplicación (renovaciones y demás) contra el 10 % que se cobra por ella.
export const CATEGORIA_APP = "Gastos de la aplicación";
// 4b: los pagos a la DGII y a la TSS. Bajan una deuda que la contabilidad ya tiene (no son un gasto nuevo en los estados), pero es dinero
// que sale, así que cada uno tiene su categoría en el presupuesto. Cuenta del catálogo → nombre de la categoría.
export const CATEGORIAS_FISCALES: Record<string, string> = {
  "210201": "ITBIS (DGII)", "210202": "ITBIS retenido (DGII)", "210203": "ISR retenido (DGII)", "210204": "Retención a empleados, IR-3 (DGII)",
  "210205": "Impuesto sobre la renta (DGII)", "110402": "Anticipo de impuesto sobre la renta (DGII)", "210302": "TSS", "210303": "INFOTEP",
};

// Las cuentas cuyo pago es un impuesto o la TSS: las del catálogo y cualquier otra de pasivo que se use para retener o cobrar un impuesto.
export const cuentasFiscales = async (tx: Tx) => new Set((await tx<{ id: string }[]>`
  SELECT c.id FROM cuentas c
   WHERE c.de_detalle AND (c.codigo = ANY(${Object.keys(CATEGORIAS_FISCALES)}) OR (c.tipo = 'pasivo' AND (
         EXISTS (SELECT 1 FROM retenciones r WHERE r.cuenta_a_terceros_id = c.id) OR
         EXISTS (SELECT 1 FROM impuestos i WHERE i.cuenta_ventas_id = c.id))))`).map((c) => c.id));

export const CATEGORIAS_PERSONAL = [
  "Vivienda", "Alimentación/compra general", "Transporte personal", "Salud", "Educación", "Entretenimiento", "Compras personales",
  "Servicios del hogar", "Otros", "Higiene personal", "Energia electrica", "COMPRA CASA/VARIOS", "Dieta", "ELECTRICIDAD CASA",
];

export type EstadoPartida = "Sin presupuesto" | "Excedido" | "Cerca del límite" | "Dentro";

// Misma regla de las hojas mensuales del Excel: sin presupuesto, excedido (real mayor), cerca del límite (90 % o más) o dentro.
export function estadoPartida(presupuesto: bigint, real: bigint): EstadoPartida {
  if (presupuesto <= 0n) return "Sin presupuesto";
  if (real > presupuesto) return "Excedido";
  if (real * 10n >= presupuesto * 9n) return "Cerca del límite";
  return "Dentro";
}

// % de desviación (real ÷ presupuesto − 1), en décimas de punto; null si no hay presupuesto.
export const desviacion = (presupuesto: bigint, real: bigint): number | null =>
  presupuesto <= 0n ? null : Number(((real - presupuesto) * 1000n) / presupuesto) / 10;

export const diasDelMes = (anio: number, mes: number) => new Date(Date.UTC(anio, mes, 0)).getUTCDate();

export type Partida = { categoria: string; presupuesto: bigint; real: bigint };

// Lo que hay que buscar para cubrir el mes (hoja Dashboard): ingresos menos todas las obligaciones presupuestadas.
export function necesidadDelMes(ingresos: bigint, oficina: bigint, deuda: bigint, ahorro: bigint) {
  const diferencia = ingresos - oficina - deuda - ahorro;
  return { diferencia, buscar: diferencia < 0n ? -diferencia : 0n };
}

// Reparte un monto en proporción a los pesos sin perder centavos: lo que sobra del redondeo va a la última parte.
export function repartir(total: bigint, pesos: bigint[]): bigint[] {
  const suma = pesos.reduce((a, b) => a + b, 0n);
  let dado = 0n;
  return pesos.map((peso, i) => {
    if (i === pesos.length - 1) return total - dado;
    const v = suma > 0n ? (total * peso) / suma : 0n;
    dado += v;
    return v;
  });
}

// Meta por día laborable (lunes a viernes) y por quincena.
export const metaDiaria = (buscar: bigint, laborables: number) => (laborables > 0 ? buscar / BigInt(laborables) : 0n);
export const metaQuincenal = (buscar: bigint) => buscar / 2n;

// ───── Base de datos ─────

export const CLASES = { fijo: "Fijo", variable: "Variable", anual: "Anual", esporadico: "Esporádico" };
export const COMPROBANTES = { si: "Sí", no: "No", a_veces: "A veces" };
export type Comprobante = keyof typeof COMPROBANTES;
export type Clase = keyof typeof CLASES;
export type Categoria = {
  clase: Clase; // fijo, variable, anual o esporádico
  comprobante: Comprobante; va606: boolean; proveedores: string[]; // tipos de gasto (fase 2)
  id: string; nombre: string; orden: number; activa: boolean; cuentaId: string | null; cuenta: string | null; aplicacion: boolean;
};

// La primera vez carga las partidas del Excel con los montos vacíos (no hay montos reales cargados), cada una con su cuenta si es evidente.
export async function sembrarCategorias(tx: Tx, empresaId: string) {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM presupuesto_categorias WHERE lista <> 'meta'`;
  if (n === 0) {
    for (const [lista, nombres] of [["oficina", CATEGORIAS_OFICINA], ["personal", CATEGORIAS_PERSONAL]] as const) {
      for (const [i, nombre] of nombres.entries()) {
        const codigo = lista === "oficina" ? CUENTAS_SUGERIDAS[nombre] ?? null : null;
        await tx`INSERT INTO presupuesto_categorias (empresa_id, lista, nombre, orden, cuenta_id)
                 VALUES (${empresaId}, ${lista}, ${nombre}, ${i},
                         (SELECT id FROM cuentas WHERE codigo = ${codigo} AND de_detalle AND tipo IN ('gasto', 'costo')))
                 ON CONFLICT DO NOTHING`;
      }
    }
  }
  await asegurarCategoriaApp(tx, empresaId);
  await asegurarCategoriasFiscales(tx, empresaId);
  await asegurarTiposDeMeta(tx, empresaId);
}

// Los tipos de meta de ahorro son una lista de la firma: la primera vez se cargan los de siempre.
async function asegurarTiposDeMeta(tx: Tx, empresaId: string) {
  if ((await tx`SELECT 1 FROM presupuesto_categorias WHERE lista = 'meta' LIMIT 1`).length) return;
  for (const [i, nombre] of TIPOS_META.entries()) {
    await tx`INSERT INTO presupuesto_categorias (empresa_id, lista, nombre, orden) VALUES (${empresaId}, 'meta', ${nombre}, ${i}) ON CONFLICT DO NOTHING`;
  }
}

// Cada pago de impuestos o de la TSS tiene su categoría, unida a su cuenta; si se le cambia el nombre, sigue siendo ella.
async function asegurarCategoriasFiscales(tx: Tx, empresaId: string) {
  for (const [codigo, nombre] of Object.entries(CATEGORIAS_FISCALES)) {
    await tx`
      INSERT INTO presupuesto_categorias (empresa_id, lista, nombre, orden, cuenta_id)
      SELECT ${empresaId}, 'oficina', ${nombre}, (SELECT COALESCE(max(orden), -1) + 1 FROM presupuesto_categorias WHERE lista = 'oficina'), c.id
        FROM cuentas c
       WHERE c.codigo = ${codigo} AND c.de_detalle AND c.activa AND NOT EXISTS (SELECT 1 FROM presupuesto_categorias p WHERE p.cuenta_id = c.id)
      ON CONFLICT DO NOTHING`;
  }
}

// La categoría de los gastos de la aplicación y su cuenta. Se crea una sola vez; si se le cambia el nombre, sigue siendo ella.
async function asegurarCategoriaApp(tx: Tx, empresaId: string) {
  if ((await tx`SELECT 1 FROM presupuesto_categorias WHERE aplicacion LIMIT 1`).length) return;
  const cuenta = await cuentaBajo(tx, empresaId, "6102", CATEGORIA_APP, []);
  await tx`
    INSERT INTO presupuesto_categorias (empresa_id, lista, nombre, orden, cuenta_id, aplicacion)
    VALUES (${empresaId}, 'oficina', ${CATEGORIA_APP}, (SELECT COALESCE(max(orden), -1) + 1 FROM presupuesto_categorias WHERE lista = 'oficina'), ${cuenta}, true)
    ON CONFLICT (empresa_id, lista, (lower(btrim(nombre)))) DO UPDATE SET aplicacion = true, activa = true,
      cuenta_id = COALESCE(presupuesto_categorias.cuenta_id, EXCLUDED.cuenta_id)`;
}

export const categoriasDe = (tx: Tx, lista: ListaPresupuesto, soloActivas = true) => tx<Categoria[]>`
  SELECT p.id, p.nombre, p.orden, p.activa, p.cuenta_id AS "cuentaId", c.codigo || ' · ' || c.nombre AS cuenta, p.aplicacion, p.clase, p.comprobante, p.va_606 AS "va606", p.proveedores::text[] AS proveedores
    FROM presupuesto_categorias p LEFT JOIN cuentas c ON c.id = p.cuenta_id
   WHERE p.lista = ${lista} AND (p.activa OR NOT ${soloActivas}) ORDER BY p.orden, p.nombre`;

const nombreCategoria = (nombre: string) => {
  const n = nombre.trim();
  if (n.length < 1 || n.length > 80) throw new Error("Escribe el nombre de la categoría (hasta 80 letras).");
  return n;
};

export async function agregarCategoria(tx: Tx, empresaId: string, lista: ListaPresupuesto, nombre: string, cuentaId: string | null = null) {
  const n = nombreCategoria(nombre);
  const [{ orden }] = await tx<{ orden: number }[]>`SELECT COALESCE(max(orden), -1) + 1 AS orden FROM presupuesto_categorias WHERE lista = ${lista}`;
  const r = await tx`
    INSERT INTO presupuesto_categorias (empresa_id, lista, nombre, orden, cuenta_id) VALUES (${empresaId}, ${lista}, ${n}, ${orden}, ${cuentaId})
    ON CONFLICT (empresa_id, lista, (lower(btrim(nombre)))) DO UPDATE SET activa = true,
      cuenta_id = COALESCE(EXCLUDED.cuenta_id, presupuesto_categorias.cuenta_id)
    RETURNING id`;
  return r.length;
}

// El nombre y la cuenta del catálogo donde cae lo que se paga de esta categoría.
export async function cambiarCategoria(tx: Tx, id: string, nombre: string, cuentaId: string | null, clase?: string) {
  if (clase && Object.hasOwn(CLASES, clase)) await tx`UPDATE presupuesto_categorias SET clase = ${clase} WHERE id = ${id}`;
  const n = nombreCategoria(nombre);
  const [antes] = await tx<{ lista: string; nombre: string }[]>`SELECT lista, nombre FROM presupuesto_categorias WHERE id = ${id}`;
  await tx`UPDATE presupuesto_categorias SET nombre = ${n}, cuenta_id = ${cuentaId} WHERE id = ${id}`;
  if (antes && antes.lista === "oficina" && antes.nombre !== n) {
    await tx`UPDATE plan_pagos SET categoria = ${n} WHERE categoria = ${antes.nombre}`;
    await tx`UPDATE gastos_pendientes SET categoria = ${n} WHERE categoria = ${antes.nombre} AND tipo = 'oficina' AND estado = 'pendiente'`;
  }
  if (antes && antes.lista === "meta" && antes.nombre !== n) await tx`UPDATE metas_ahorro SET tipo = ${n} WHERE tipo = ${antes.nombre}`;
  // Lo presupuestado va por el nombre: al cambiarlo, sus montos se van con él.
  if (antes && antes.nombre !== n) {
    await tx`
      UPDATE presupuesto_montos m SET categoria = ${n}
       WHERE m.lista = ${antes.lista} AND m.categoria = ${antes.nombre}
         AND NOT EXISTS (SELECT 1 FROM presupuesto_montos o WHERE o.empresa_id = m.empresa_id AND o.anio = m.anio AND o.mes = m.mes AND o.lista = m.lista AND o.categoria = ${n})`;
  }
}

// La cuenta que le toca a una categoría de oficina escrita por su nombre (para registrar un gasto sin elegir la cuenta).
export async function cuentaDeCategoria(tx: Tx, categoria: string): Promise<string | null> {
  const [r] = await tx<{ cuenta_id: string }[]>`
    SELECT cuenta_id FROM presupuesto_categorias
     WHERE lista = 'oficina' AND cuenta_id IS NOT NULL AND lower(btrim(nombre)) = lower(btrim(${categoria}))`;
  return r?.cuenta_id ?? null;
}

// Lo que cada tipo de gasto dice de su comprobante: si lo lleva, si va al 606 y sus proveedores de siempre.
export async function datosDeComprobante(tx: Tx, id: string, comprobante: string, va606: boolean, proveedores: string[]) {
  if (!Object.hasOwn(COMPROBANTES, comprobante)) throw new Error("Di si este gasto lleva comprobante.");
  await tx`
    UPDATE presupuesto_categorias SET comprobante = ${comprobante}, va_606 = ${va606 && comprobante !== "no"},
           proveedores = ARRAY(SELECT id FROM proveedores WHERE id = ANY(${proveedores}::uuid[]))
     WHERE id = ${id} AND lista = 'oficina'`;
}

export const reanudarCategoria = (tx: Tx, id: string) => tx`UPDATE presupuesto_categorias SET activa = true WHERE id = ${id}`;

// Borrar del todo solo lo que nunca se usó; lo demás se pausa para que lo ya anotado siga teniendo su nombre.
export async function eliminarCategoria(tx: Tx, id: string) {
  const [c] = await tx<{ lista: string; nombre: string; aplicacion: boolean; codigo: string | null }[]>`
    SELECT p.lista, p.nombre, p.aplicacion, cu.codigo FROM presupuesto_categorias p LEFT JOIN cuentas cu ON cu.id = p.cuenta_id WHERE p.id = ${id}`;
  if (!c) throw new Error("Eso ya no está en la lista.");
  if (c.aplicacion || (c.codigo && Object.hasOwn(CATEGORIAS_FISCALES, c.codigo))) throw new Error(`«${c.nombre}» la usa el sistema: no se elimina.`);
  const [{ usada }] = await tx<{ usada: boolean }[]>`
    SELECT CASE ${c.lista}
      WHEN 'meta' THEN EXISTS (SELECT 1 FROM metas_ahorro WHERE tipo = ${c.nombre})
      ELSE EXISTS (SELECT 1 FROM presupuesto_montos WHERE lista = ${c.lista} AND categoria = ${c.nombre})
        OR EXISTS (SELECT 1 FROM gastos_pendientes WHERE categoria = ${c.nombre})
        OR EXISTS (SELECT 1 FROM plan_pagos WHERE categoria = ${c.nombre})
        OR EXISTS (SELECT 1 FROM salidas WHERE categoria = ${c.nombre})
        OR EXISTS (SELECT 1 FROM presupuesto_categorias p JOIN lineas_asiento l ON l.cuenta_id = p.cuenta_id WHERE p.id = ${id})
      END AS usada`;
  if (usada) throw new Error(`«${c.nombre}» ya se usó: páusalo para que no salga en las listas.`);
  await tx`DELETE FROM presupuesto_categorias WHERE id = ${id}`;
}

// No se borra: se esconde (lo que ya se gastó con esa categoría se sigue viendo en los años anteriores).
export const quitarCategoria = (tx: Tx, id: string) => tx`UPDATE presupuesto_categorias SET activa = false WHERE id = ${id}`;

// Lo presupuestado de un año: clave «lista|categoria|mes» → centavos.
// Lo presupuestado. En ahorro, deudas y pagos fijos vale lo mayor entre lo escrito a mano y lo que dejó comprometido el Registro.
export async function montosDelAnio(tx: Tx, anio: number) {
  const m = await montosEscritos(tx, anio);
  const plan = await planDelAnio(tx, anio);
  for (const lista of ["ahorro", "deuda"] as const) {
    plan[lista].forEach((monto, i) => {
      const k = `${lista}|Total|${i + 1}`;
      if (monto > (m.get(k) ?? 0n)) m.set(k, monto);
    });
  }
  for (const [categoria, meses] of plan.oficina) {
    meses.forEach((monto, i) => {
      const k = `oficina|${categoria}|${i + 1}`;
      if (monto > (m.get(k) ?? 0n)) m.set(k, monto);
    });
  }
  return m;
}

export async function montosEscritos(tx: Tx, anio: number) {
  const filas = await tx<{ lista: string; categoria: string; mes: number; monto: string }[]>`
    SELECT lista, categoria, mes, monto::text FROM presupuesto_montos WHERE anio = ${anio}`;
  const m = new Map<string, bigint>();
  for (const f of filas) m.set(`${f.lista}|${f.categoria}|${f.mes}`, aCentavos(f.monto));
  return m;
}

export const claveMonto = (lista: string, categoria: string, mes: number) => `${lista}|${categoria}|${mes}`;

// Guarda lo presupuestado de una categoría: 0 o vacío quita el renglón.
export async function guardarMonto(tx: Tx, empresaId: string, anio: number, mes: number, lista: string, categoria: string, monto: bigint) {
  if (!["oficina", "personal", "ahorro", "deuda", "ingreso"].includes(lista)) throw new Error("La lista no es válida.");
  if (mes < 1 || mes > 12) throw new Error("El mes no es válido.");
  if (monto < 0n) throw new Error("El monto no puede ser negativo.");
  if (monto === 0n) {
    await tx`DELETE FROM presupuesto_montos WHERE anio = ${anio} AND mes = ${mes} AND lista = ${lista} AND categoria = ${categoria}`;
    return;
  }
  await tx`
    INSERT INTO presupuesto_montos (empresa_id, anio, mes, lista, categoria, monto) VALUES (${empresaId}, ${anio}, ${mes}, ${lista}, ${categoria}, ${deCentavos(monto)})
    ON CONFLICT (empresa_id, anio, mes, lista, categoria) DO UPDATE SET monto = EXCLUDED.monto`;
}

// Copia lo escrito en el mes anterior, solo donde este mes no tiene nada.
export async function copiarMesAnterior(tx: Tx, empresaId: string, anio: number, mes: number) {
  const [a, m] = mes === 1 ? [anio - 1, 12] : [anio, mes - 1];
  const r = await tx`
    INSERT INTO presupuesto_montos (empresa_id, anio, mes, lista, categoria, monto)
    SELECT empresa_id, ${anio}, ${mes}, lista, categoria, monto FROM presupuesto_montos WHERE anio = ${a} AND mes = ${m} AND empresa_id = ${empresaId}
    ON CONFLICT (empresa_id, anio, mes, lista, categoria) DO NOTHING RETURNING id`;
  return r.length;
}

// Copia lo presupuestado de un año a otro (solo donde el año nuevo no tiene nada): «cada año arranca con los mismos meses y categorías».
export async function copiarAnio(tx: Tx, empresaId: string, desde: number, hacia: number) {
  const r = await tx`
    INSERT INTO presupuesto_montos (empresa_id, anio, mes, lista, categoria, monto)
    SELECT empresa_id, ${hacia}, mes, lista, categoria, monto FROM presupuesto_montos WHERE anio = ${desde} AND empresa_id = ${empresaId}
    ON CONFLICT (empresa_id, anio, mes, lista, categoria) DO NOTHING RETURNING id`;
  return r.length;
}

// «socia»: lo entregado a la dueña (gastos personales y deudas personales). No es gasto de Empire ni entra al presupuesto.
export type RealDelMes = { oficina: Map<string, bigint>; ahorro: bigint; deuda: bigint; traspaso: bigint; socia: bigint };

// Cómo se llama en el presupuesto lo que cae en cada cuenta: la categoría unida a ella (primero las activas) o, si no tiene, la cuenta.
async function etiquetasDeCuentas(tx: Tx) {
  const filas = await tx<{ id: string; etiqueta: string }[]>`
    SELECT c.id, COALESCE((SELECT p.nombre FROM presupuesto_categorias p WHERE p.cuenta_id = c.id AND p.lista = 'oficina'
                            ORDER BY p.activa DESC, p.orden, p.nombre LIMIT 1), c.nombre) AS etiqueta
      FROM cuentas c WHERE c.de_detalle`;
  return new Map(filas.map((f) => [f.id, f.etiqueta]));
}

// Lo registrado directamente en el banco o en asientos (y sus reversiones) que movió efectivo contra un ingreso, un costo o un gasto:
// comisiones del banco, impuestos a las transferencias, intereses ganados… Lo que viene de un documento se cuenta por su documento.
const movimientosDirectos = (tx: Tx, desde: string, hasta: string) => tx<{ mes: number; cuenta: string; tipo: string; neto: string }[]>`
  SELECT extract(month FROM a.fecha)::int AS mes, l.cuenta_id AS cuenta, c.tipo, sum(l.debe - l.haber)::text AS neto
    FROM asientos a
    LEFT JOIN asientos o ON o.id = a.revierte_a
    JOIN lineas_asiento l ON l.asiento_id = a.id
    JOIN cuentas c ON c.id = l.cuenta_id AND c.tipo IN ('ingreso', 'costo', 'gasto')
   WHERE a.estado = 'contabilizado' AND a.fecha BETWEEN ${desde} AND ${hasta} AND COALESCE(o.origen, a.origen) IN ('manual', 'banco')
     AND EXISTS (SELECT 1 FROM lineas_asiento le JOIN cuentas ce ON ce.id = le.cuenta_id
                  WHERE le.asiento_id = a.id AND (ce.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = ce.id)))
   GROUP BY 1, 2, 3`;

// 4b: lo pagado a la DGII y a la TSS desde el banco o con un asiento a mano. De un asiento que movió dinero:
// - lo que baja una deuda fiscal cuenta por el dinero que de verdad salió (en el IT-1, lo compensado con ITBIS adelantado no sale);
// - lo que se retiene dentro de un pago (la TSS o el IR-3 en una nómina) todavía no salió: se le resta al gasto y contará al pagarlo.
async function pagosFiscales(tx: Tx, desde: string, hasta: string) {
  const fiscales = await cuentasFiscales(tx);
  const lineas = await tx<{ asiento: string; mes: number; reversa: boolean; cuenta: string; tipo: string; efectivo: boolean; neto: string }[]>`
    SELECT a.id AS asiento, extract(month FROM a.fecha)::int AS mes, a.revierte_a IS NOT NULL AS reversa, l.cuenta_id AS cuenta, c.tipo,
           (c.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id)) AS efectivo,
           sum(l.debe - l.haber)::text AS neto
      FROM asientos a
      LEFT JOIN asientos o ON o.id = a.revierte_a
      JOIN lineas_asiento l ON l.asiento_id = a.id
      JOIN cuentas c ON c.id = l.cuenta_id
     WHERE a.estado = 'contabilizado' AND a.fecha BETWEEN ${desde} AND ${hasta} AND COALESCE(o.origen, a.origen) IN ('manual', 'banco')
       AND EXISTS (SELECT 1 FROM lineas_asiento lf WHERE lf.asiento_id = a.id AND lf.cuenta_id = ANY(${[...fiscales]}::uuid[]))
     GROUP BY 1, 2, 3, 4, 5, 6 ORDER BY 1, 4`;
  const porAsiento = new Map<string, typeof lineas[number][]>();
  for (const l of lineas) porAsiento.set(l.asiento, [...(porAsiento.get(l.asiento) ?? []), l]);

  const movimientos: { mes: number; cuenta: string; monto: bigint }[] = [];
  const menor = (a: bigint, b: bigint) => (a < b ? a : b);
  for (const todas of porAsiento.values()) {
    const signo = todas[0].reversa ? -1n : 1n; // una reversión deshace lo que contó el asiento original
    const l = todas.map((x) => ({ ...x, v: aCentavos(x.neto) * signo }));
    const salio = -l.filter((x) => x.efectivo).reduce((s, x) => s + x.v, 0n);
    if (salio <= 0n) continue;
    const pagadas = l.filter((x) => !x.efectivo && fiscales.has(x.cuenta) && x.v > 0n);
    const retenido = -l.filter((x) => fiscales.has(x.cuenta) && x.v < 0n).reduce((s, x) => s + x.v, 0n);
    const gastos = l.filter((x) => (x.tipo === "gasto" || x.tipo === "costo") && x.v > 0n);
    const gasto = l.filter((x) => x.tipo === "gasto" || x.tipo === "costo").reduce((s, x) => s + x.v, 0n);
    const resta = menor(retenido, gasto > 0n ? gasto : 0n);
    if (resta > 0n && gastos.length) {
      repartir(resta, gastos.map((x) => x.v)).forEach((p, i) => movimientos.push({ mes: gastos[i].mes, cuenta: gastos[i].cuenta, monto: -p * signo }));
    }
    const libre = salio - (gasto - resta);
    const paga = menor(pagadas.reduce((s, x) => s + x.v, 0n), libre > 0n ? libre : 0n);
    if (paga > 0n) {
      repartir(paga, pagadas.map((x) => x.v)).forEach((p, i) => movimientos.push({ mes: pagadas[i].mes, cuenta: pagadas[i].cuenta, monto: p * signo }));
    }
  }
  return movimientos;
}

// Lo que de verdad se pagó en cada mes del año, por categoría: salidas vigentes, pagos a suplidores (repartidos entre las cuentas de cada
// compra), permutas contra un gasto y lo registrado en el banco o en asientos.
export async function realDelAnio(tx: Tx, anio: number): Promise<RealDelMes[]> {
  const desde = `${anio}-01-01`, hasta = `${anio}-12-31`;
  const etiquetas = await etiquetasDeCuentas(tx);
  const meses: RealDelMes[] = Array.from({ length: 12 }, () => ({ oficina: new Map(), ahorro: 0n, deuda: 0n, traspaso: 0n, socia: 0n }));
  const gasto = (mes: number, clave: string, v: bigint) => {
    const m = meses[mes - 1].oficina;
    m.set(clave, (m.get(clave) ?? 0n) + v);
  };

  const salidas = await tx<{ mes: number; tipo: string; categoria: string | null; cuenta: string; negocio: boolean; total: string }[]>`
    SELECT extract(month FROM s.fecha)::int AS mes,
           -- El ahorro que sale de repartir la ganancia de un mes es extra: no cuenta como el ahorro presupuestado del mes en que se mueve.
           CASE WHEN s.tipo = 'ahorro' AND EXISTS (SELECT 1 FROM reparto_destinos r WHERE r.salida_id = s.id) THEN 'traspaso' ELSE s.tipo END AS tipo,
           s.categoria, s.cuenta_destino_id AS cuenta, COALESCE(d.de_negocio, false) AS negocio,
           sum(s.monto)::text AS total
      FROM salidas s LEFT JOIN deudas_presupuesto d ON d.id = s.deuda_id
     WHERE NOT s.anulada AND s.fecha BETWEEN ${desde} AND ${hasta}
     GROUP BY 1, 2, 3, 4, 5`;
  for (const f of salidas) {
    const m = meses[f.mes - 1], v = aCentavos(f.total);
    if (f.tipo === "oficina") gasto(f.mes, f.categoria?.trim() || etiquetas.get(f.cuenta) || "Sin categoría", v);
    else if (f.tipo === "personal" || (f.tipo === "deuda" && !f.negocio)) m.socia += v;
    else m[f.tipo as "ahorro" | "deuda" | "traspaso"] += v;
  }

  const pagos = await tx<{ mes: number; pago: string; compra: string; aplicado: string; cuenta: string; linea: string; retenido: string }[]>`
    SELECT extract(month FROM p.fecha)::int AS mes, p.id AS pago, a.compra_id AS compra, round(a.monto * p.tasa, 2)::text AS aplicado,
           l.cuenta_id AS cuenta, (l.subtotal + l.itbis + l.otros)::text AS linea,
           round((p.retencion_itbis + p.retencion_isr) * p.tasa, 2)::text AS retenido
      FROM pagos p JOIN aplicaciones_pago a ON a.pago_id = p.id JOIN lineas_compra l ON l.compra_id = a.compra_id
     WHERE NOT p.anulado AND p.fecha BETWEEN ${desde} AND ${hasta}
     ORDER BY p.id, a.compra_id, l.orden`;
  const porPago = new Map<string, Map<string, typeof pagos[number][]>>();
  for (const f of pagos) {
    const compras = porPago.get(f.pago) ?? new Map<string, typeof pagos[number][]>();
    compras.set(f.compra, [...(compras.get(f.compra) ?? []), f]);
    porPago.set(f.pago, compras);
  }
  // 4b: al suplidor cuenta lo que se le entregó; lo retenido cuenta cuando se le paga a la DGII, en su categoría.
  for (const compras of porPago.values()) {
    const grupos = [...compras.values()];
    const retenidos = repartir(aCentavos(grupos[0][0].retenido), grupos.map((g) => aCentavos(g[0].aplicado)));
    grupos.forEach((lineas, n) => {
      const partes = repartir(aCentavos(lineas[0].aplicado) - retenidos[n], lineas.map((l) => aCentavos(l.linea)));
      lineas.forEach((l, i) => gasto(l.mes, etiquetas.get(l.cuenta) ?? "Sin categoría", partes[i]));
    });
  }

  const permutas = await tx<{ mes: number; cuenta: string; total: string }[]>`
    SELECT extract(month FROM x.fecha)::int AS mes, x.cuenta, sum(x.monto)::text AS total FROM (
      SELECT fecha, cuenta_destino_id AS cuenta, round(recibido * tasa, 2) AS monto FROM cobros WHERE NOT anulado AND anticipo_id IS NULL
      UNION ALL
      SELECT fecha, cuenta_destino_id, monto FROM anticipos WHERE NOT anulado) x
      JOIN cuentas c ON c.id = x.cuenta AND c.tipo IN ('gasto', 'costo')
     WHERE x.fecha BETWEEN ${desde} AND ${hasta}
     GROUP BY 1, 2`;
  for (const f of permutas) gasto(f.mes, etiquetas.get(f.cuenta) ?? "Sin categoría", aCentavos(f.total));

  for (const f of await movimientosDirectos(tx, desde, hasta)) {
    if (f.tipo !== "ingreso") gasto(f.mes, etiquetas.get(f.cuenta) ?? "Sin categoría", aCentavos(f.neto));
  }
  for (const f of await pagosFiscales(tx, desde, hasta)) gasto(f.mes, etiquetas.get(f.cuenta) ?? "Sin categoría", f.monto);
  for (const m of meses) for (const [k, v] of m.oficina) if (v === 0n) m.oficina.delete(k);
  return meses;
}

export const GRUPOS_INGRESO = {
  igualas: "Igualas",
  servicios: "Servicios contables (extras)",
  generales: "Otros ingresos facturados",
  anticipos: "Anticipos de clientes",
  cargo_app: "Cargo por la aplicación (cuenta exclusiva)", // P3b: la parte de lo cobrado que es el cargo; sale del grupo de su factura, el total no cambia
  otros: "Otros ingresos (banco y asientos)",
} as const;
export type GrupoIngreso = keyof typeof GRUPOS_INGRESO;

// Lo cobrado por mes (el Excel suma solo lo «Pagado»): cada cobro aplicado a una factura entra en el grupo de esa factura —iguala, servicio de
// la unidad «Firma contable» u otro ingreso—; los anticipos entran el día que se reciben y su aplicación posterior no vuelve a contar. De lo cobrado
// de las facturas con cargo por la aplicación (P3b), la parte del cargo se muestra aparte, en su propio grupo, y se quita del grupo de la factura.
export async function ingresosDelAnio(tx: Tx, anio: number): Promise<Record<GrupoIngreso, bigint>[]> {
  const meses = Array.from({ length: 12 }, () => ({ igualas: 0n, servicios: 0n, generales: 0n, anticipos: 0n, cargo_app: 0n, otros: 0n }) as Record<GrupoIngreso, bigint>);
  const filas = await tx<{ mes: number; grupo: GrupoIngreso; total: string; cargo: string }[]>`
    SELECT extract(month FROM a.fecha)::int AS mes,
           CASE WHEN f.acuerdo_id IS NOT NULL THEN 'igualas'
                WHEN EXISTS (SELECT 1 FROM lineas_factura l JOIN unidades_negocio u ON u.id = l.unidad_id
                              WHERE l.factura_id = f.id AND lower(u.nombre) LIKE 'firma contable%') THEN 'servicios'
                ELSE 'generales' END AS grupo,
           sum(a.monto)::text AS total,
           coalesce(sum(round(a.monto * cargo_de_factura(f.id) / NULLIF(f.total, 0), 2)), 0)::text AS cargo
      FROM ingresos_cobrados a JOIN facturas f ON f.id = a.factura_id
     WHERE a.fecha >= make_date(${anio}, 1, 1) AND a.fecha <= make_date(${anio}, 12, 31)
     GROUP BY 1, 2
    UNION ALL
    SELECT extract(month FROM fecha)::int, 'anticipos', sum(monto)::text, '0' FROM anticipos
     WHERE NOT anulado AND fecha >= make_date(${anio}, 1, 1) AND fecha <= make_date(${anio}, 12, 31) GROUP BY 1`;
  for (const f of filas) {
    const cargo = aCentavos(f.cargo);
    meses[f.mes - 1][f.grupo] += aCentavos(f.total) - cargo;
    meses[f.mes - 1].cargo_app += cargo;
  }
  for (const f of await movimientosDirectos(tx, `${anio}-01-01`, `${anio}-12-31`)) {
    if (f.tipo === "ingreso") meses[f.mes - 1].otros -= aCentavos(f.neto);
  }
  return meses;
}

// Las igualas de un mes (AAAAMM) ya facturadas: lo que se facturó y lo que falta por cobrar. Es lo «esperado» (rediseño por menú,
// entrega B): no cuenta como ingreso hasta que se registra el pago, para que el presupuesto cuadre con el banco.
export async function igualasEsperadas(tx: Tx, periodo: string): Promise<{ facturado: bigint; porCobrar: bigint }> {
  const [r] = await tx<{ facturado: string; por_cobrar: string }[]>`
    SELECT COALESCE(sum(f.total), 0)::text AS facturado, COALESCE(sum(s.saldo), 0)::text AS por_cobrar
      FROM facturas f JOIN saldos_factura s ON s.factura_id = f.id
     WHERE (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL) AND f.periodo = ${periodo} AND f.estado = 'emitida' AND NOT f.anulada`;
  return { facturado: aCentavos(r.facturado), porCobrar: aCentavos(r.por_cobrar) };
}

export const sumar = (m: Map<string, bigint>) => [...m.values()].reduce((a, b) => a + b, 0n);
export const totalIngresos = (i: Record<GrupoIngreso, bigint>) => i.igualas + i.servicios + i.generales + i.anticipos + i.cargo_app + i.otros;

// Las listas para los formularios de «Registrar salidas»: las del presupuesto o, si todavía no se abrió, las del Excel.
export async function categoriasPresupuesto(tx: Tx): Promise<{ oficina: string[]; personal: string[] }> {
  const [o, p] = [await categoriasDe(tx, "oficina"), await categoriasDe(tx, "personal")];
  return { oficina: o.length ? o.map((c) => c.nombre) : CATEGORIAS_OFICINA, personal: p.length ? p.map((c) => c.nombre) : CATEGORIAS_PERSONAL };
}
