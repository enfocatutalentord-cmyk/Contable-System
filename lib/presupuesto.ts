import type { Tx } from "./db.ts";
import { cuentaBajo } from "./empresa-propia.ts";
import { aCentavos, deCentavos } from "./montos.ts";

// Prioridad 1.6 del prompt de Patricia (20-nov-2026): el presupuesto de Empire como el Excel «Presupuesto_Empire_12_meses».
// Rediseño por menú, entrega E (1-dic-2026): es el centro. Cada categoría tiene su cuenta y lo real sale de todo lo que de verdad se pagó
// —salidas, pagos a suplidores y lo registrado en el banco o en asientos—. Lo personal no es de Empire: no entra.

export type ListaPresupuesto = "oficina" | "personal";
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

export type Categoria = {
  id: string; nombre: string; orden: number; activa: boolean; cuentaId: string | null; cuenta: string | null; aplicacion: boolean;
};

// La primera vez carga las partidas del Excel con los montos vacíos (no hay montos reales cargados), cada una con su cuenta si es evidente.
export async function sembrarCategorias(tx: Tx, empresaId: string) {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM presupuesto_categorias`;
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
  SELECT p.id, p.nombre, p.orden, p.activa, p.cuenta_id AS "cuentaId", c.codigo || ' · ' || c.nombre AS cuenta, p.aplicacion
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
export async function cambiarCategoria(tx: Tx, id: string, nombre: string, cuentaId: string | null) {
  await tx`UPDATE presupuesto_categorias SET nombre = ${nombreCategoria(nombre)}, cuenta_id = ${cuentaId} WHERE id = ${id}`;
}

// La cuenta que le toca a una categoría de oficina escrita por su nombre (para registrar un gasto sin elegir la cuenta).
export async function cuentaDeCategoria(tx: Tx, categoria: string): Promise<string | null> {
  const [r] = await tx<{ cuenta_id: string }[]>`
    SELECT cuenta_id FROM presupuesto_categorias
     WHERE lista = 'oficina' AND cuenta_id IS NOT NULL AND lower(btrim(nombre)) = lower(btrim(${categoria}))`;
  return r?.cuenta_id ?? null;
}

// No se borra: se esconde (lo que ya se gastó con esa categoría se sigue viendo en los años anteriores).
export const quitarCategoria = (tx: Tx, id: string) => tx`UPDATE presupuesto_categorias SET activa = false WHERE id = ${id}`;

// Lo presupuestado de un año: clave «lista|categoria|mes» → centavos.
export async function montosDelAnio(tx: Tx, anio: number) {
  const filas = await tx<{ lista: string; categoria: string; mes: number; monto: string }[]>`
    SELECT lista, categoria, mes, monto::text FROM presupuesto_montos WHERE anio = ${anio}`;
  const m = new Map<string, bigint>();
  for (const f of filas) m.set(`${f.lista}|${f.categoria}|${f.mes}`, aCentavos(f.monto));
  return m;
}

export const claveMonto = (lista: string, categoria: string, mes: number) => `${lista}|${categoria}|${mes}`;

// Guarda lo presupuestado de una categoría: 0 o vacío quita el renglón.
export async function guardarMonto(tx: Tx, empresaId: string, anio: number, mes: number, lista: string, categoria: string, monto: bigint) {
  if (!["oficina", "personal", "ahorro", "deuda"].includes(lista)) throw new Error("La lista no es válida.");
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
    SELECT extract(month FROM s.fecha)::int AS mes, s.tipo, s.categoria, s.cuenta_destino_id AS cuenta, COALESCE(d.de_negocio, false) AS negocio,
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

  const pagos = await tx<{ mes: number; pago: string; compra: string; aplicado: string; cuenta: string; linea: string }[]>`
    SELECT extract(month FROM p.fecha)::int AS mes, p.id AS pago, a.compra_id AS compra, round(a.monto * p.tasa, 2)::text AS aplicado,
           l.cuenta_id AS cuenta, (l.subtotal + l.itbis + l.otros)::text AS linea
      FROM pagos p JOIN aplicaciones_pago a ON a.pago_id = p.id JOIN lineas_compra l ON l.compra_id = a.compra_id
     WHERE NOT p.anulado AND p.fecha BETWEEN ${desde} AND ${hasta}
     ORDER BY p.id, a.compra_id, l.orden`;
  const porCompra = new Map<string, typeof pagos[number][]>();
  for (const f of pagos) {
    const k = `${f.pago}|${f.compra}`;
    porCompra.set(k, [...(porCompra.get(k) ?? []), f]);
  }
  for (const lineas of porCompra.values()) {
    const partes = repartir(aCentavos(lineas[0].aplicado), lineas.map((l) => aCentavos(l.linea)));
    lineas.forEach((l, i) => gasto(l.mes, etiquetas.get(l.cuenta) ?? "Sin categoría", partes[i]));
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
    SELECT extract(month FROM c.fecha)::int AS mes,
           CASE WHEN f.acuerdo_id IS NOT NULL THEN 'igualas'
                WHEN EXISTS (SELECT 1 FROM lineas_factura l JOIN unidades_negocio u ON u.id = l.unidad_id
                              WHERE l.factura_id = f.id AND lower(u.nombre) LIKE 'firma contable%') THEN 'servicios'
                ELSE 'generales' END AS grupo,
           sum(a.monto)::text AS total,
           coalesce(sum(round(a.monto * cargo_de_factura(f.id) / NULLIF(f.total, 0), 2)), 0)::text AS cargo
      FROM cobros c JOIN aplicaciones_cobro a ON a.cobro_id = c.id JOIN facturas f ON f.id = a.factura_id
     WHERE NOT c.anulado AND c.anticipo_id IS NULL AND c.fecha >= make_date(${anio}, 1, 1) AND c.fecha <= make_date(${anio}, 12, 31)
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
