import { cuotaPendiente, esFrecuencia, fechaCuota, type Cuota, type Frecuencia } from "./cuotas.ts";
import type { Tx } from "./db.ts";
import { aCentavos, deCentavos } from "./montos.ts";
import type { GrupoIngreso } from "./presupuesto.ts";

// Prioridad 1.6 (parte 2): metas de ahorro, deudas, balance por banco e ingresos por cliente del presupuesto de Empire.
// Los aportes y los pagos nacen en «Registrar salidas» (cada uno con su asiento); aquí se ve lo que se quiere lograr y lo que se debe.

export class ErrorPresupuesto extends Error {}

// Meses que faltan de hoy a la fecha objetivo (al menos 1: el mes en curso cuenta).
export function mesesHasta(hoy: string, objetivo: string): number {
  const m = (Number(objetivo.slice(0, 4)) - Number(hoy.slice(0, 4))) * 12 + Number(objetivo.slice(5, 7)) - Number(hoy.slice(5, 7));
  return Math.max(1, m + 1);
}

// Aporte mensual para llegar a la meta (sube al centavo entero siguiente); 0 si ya se cumplió o no tiene fecha.
export function aporteNecesario(falta: bigint, hoy: string, objetivo: string | null): bigint {
  if (falta <= 0n || !objetivo) return 0n;
  const n = BigInt(mesesHasta(hoy, objetivo));
  return (falta + n - 1n) / n;
}

export type EstadoMeta = "Activa" | "Cumplida" | "Vencida" | "Quitada";
export const estadoMeta = (acumulado: bigint, meta: bigint, objetivo: string | null, hoy: string, activa: boolean): EstadoMeta =>
  !activa ? "Quitada" : acumulado >= meta ? "Cumplida" : objetivo && objetivo < hoy ? "Vencida" : "Activa";

export type Meta = {
  id: string; nombre: string; tipo: string; meta: bigint; objetivo: string | null; cuentaId: string | null; cuenta: string | null; activa: boolean;
  aportePlan: bigint; frecuencia: Frecuencia; // lo que se decidió apartar y cada cuánto
  acumulado: bigint; falta: bigint; aporte: bigint; estado: EstadoMeta;
};

export async function listarMetas(tx: Tx, hoy: string): Promise<Meta[]> {
  const f = await tx<{ id: string; nombre: string; tipo: string; monto_meta: string; objetivo: string | null; cuenta_id: string | null; cuenta: string | null; activa: boolean; acumulado: string; plan: string; frecuencia: Frecuencia }[]>`
    SELECT m.aporte::text AS plan, m.frecuencia, m.id, m.nombre, m.tipo, m.monto_meta::text, to_char(m.fecha_objetivo, 'YYYY-MM-DD') AS objetivo, m.cuenta_id, c.codigo || ' · ' || c.nombre AS cuenta, m.activa,
           (COALESCE((SELECT sum(s.monto) FROM salidas s WHERE s.meta_id = m.id AND NOT s.anulada), 0)
            + COALESCE((SELECT sum(d.monto) FROM reparto_destinos d JOIN repartos r ON r.id = d.reparto_id
                         WHERE d.meta_id = m.id AND d.salida_id IS NULL AND NOT r.anulado), 0))::text AS acumulado
      FROM metas_ahorro m LEFT JOIN cuentas c ON c.id = m.cuenta_id ORDER BY m.activa DESC, m.fecha_objetivo NULLS LAST, m.nombre`;
  return f.map((x) => {
    const meta = aCentavos(x.monto_meta), acumulado = aCentavos(x.acumulado), falta = meta > acumulado ? meta - acumulado : 0n;
    return {
      id: x.id, nombre: x.nombre, tipo: x.tipo, meta, objetivo: x.objetivo, cuentaId: x.cuenta_id, cuenta: x.cuenta, activa: x.activa, acumulado, falta,
      aportePlan: aCentavos(x.plan), frecuencia: x.frecuencia,
      aporte: x.activa ? aporteNecesario(falta, hoy, x.objetivo) : 0n, estado: estadoMeta(acumulado, meta, x.objetivo, hoy, x.activa),
    };
  });
}

export async function guardarMeta(tx: Tx, empresaId: string, d: { id?: string; nombre: string; tipo: string; meta: bigint; objetivo: string | null; cuentaId: string | null; aporte?: bigint; frecuencia?: string }) {
  const nombre = d.nombre.trim(), tipo = d.tipo.trim() || "Otro";
  if (!nombre) throw new ErrorPresupuesto("Escribe el nombre de la meta.");
  if (d.meta <= 0n) throw new ErrorPresupuesto("Escribe el monto de la meta.");
  if (d.id) {
    await tx`UPDATE metas_ahorro SET nombre = ${nombre}, tipo = ${tipo}, monto_meta = ${deCentavos(d.meta)}, fecha_objetivo = ${d.objetivo}, cuenta_id = ${d.cuentaId} WHERE id = ${d.id}`;
    await fijarAporte(tx, d.id, d);
    return d.id;
  }
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO metas_ahorro (empresa_id, nombre, tipo, monto_meta, fecha_objetivo, cuenta_id)
    VALUES (${empresaId}, ${nombre}, ${tipo}, ${deCentavos(d.meta)}, ${d.objetivo}, ${d.cuentaId}) RETURNING id`;
  await fijarAporte(tx, id, d);
  return id;
}

async function fijarAporte(tx: Tx, id: string, d: { aporte?: bigint; frecuencia?: string }) {
  if (d.aporte === undefined) return;
  const frecuencia = esFrecuencia(d.frecuencia ?? "") ? d.frecuencia! : "mensual";
  await tx`UPDATE metas_ahorro SET aporte = ${deCentavos(d.aporte)}, frecuencia = ${frecuencia} WHERE id = ${id}`;
}

export const quitarMeta = (tx: Tx, id: string) => tx`UPDATE metas_ahorro SET activa = false WHERE id = ${id}`;

export const TIPOS_DEUDA = ["Tarjeta de crédito", "Préstamo personal", "Préstamo hipotecario", "Préstamo vehicular", "Financiamiento negocio", "Deuda personal/familiar", "Otro"];
export const TIPO_DEUDA_NEGOCIO = "Financiamiento negocio";
export const TIPOS_META = ["Fondo de emergencia", "Viajes", "Inversiones", "Vehículo", "Vivienda", "Educación", "Equipo/Negocio", "Otro"];

export type EstadoDeuda = "Por aprobar" | "Al día" | "Saldada" | "Quitada";
export type Deuda = {
  id: string; acreedor: string; tipo: string; deNegocio: boolean; inicial: bigint; pagoMensual: bigint; cuentaPrestamo: string | null; cuentaInteres: string | null;
  pagado: bigint; intereses: bigint; capital: bigint; saldo: bigint; porcentaje: number; liquidacion: string | null; estado: EstadoDeuda; activa: boolean;
  proveedorId: string | null; frecuencia: Frecuencia; aprobada: boolean; primera: string | null; cuota: Cuota | null; // 4b: a quién (suplidor o persona) y la cuota que toca, si tiene fechas
};

// Fecha estimada de liquidación (AAAA-MM): meses que faltan según el pago mensual objetivo, desde hoy.
export function fechaLiquidacion(saldo: bigint, pagoMensual: bigint, hoy: string, f: Frecuencia = "mensual"): string | null {
  if (saldo <= 0n || pagoMensual <= 0n) return null;
  const n = Number((saldo + pagoMensual - 1n) / pagoMensual);
  return fechaCuota(`${hoy.slice(0, 7)}-01`, n, f).slice(0, 7);
}

export async function listarDeudas(tx: Tx, hoy: string): Promise<Deuda[]> {
  const f = await tx<{ id: string; acreedor: string; tipo: string; de_negocio: boolean; balance_inicial: string; pago_mensual: string; prestamo: string | null; interes: string | null; activa: boolean; pagado: string; intereses: string; proveedor_id: string | null; primera: string | null; pagos: number; frecuencia: Frecuencia; aprobada: boolean }[]>`
    SELECT d.frecuencia, d.aprobada, d.id, d.acreedor, d.tipo, d.de_negocio, d.balance_inicial::text, d.pago_mensual::text, p.codigo || ' · ' || p.nombre AS prestamo, i.codigo || ' · ' || i.nombre AS interes, d.activa,
           COALESCE((SELECT sum(s.monto) FROM salidas s WHERE s.deuda_id = d.id AND NOT s.anulada), 0)::text AS pagado,
           COALESCE((SELECT sum(s.interes) FROM salidas s WHERE s.deuda_id = d.id AND NOT s.anulada), 0)::text AS intereses,
           d.proveedor_id, to_char(d.primera_cuota, 'YYYY-MM-DD') AS primera,
           (SELECT count(*) FROM salidas s WHERE s.deuda_id = d.id AND NOT s.anulada AND s.creado >= d.cuotas_desde)::int AS pagos
      FROM deudas_presupuesto d LEFT JOIN cuentas p ON p.id = d.cuenta_prestamo_id LEFT JOIN cuentas i ON i.id = d.cuenta_interes_id
     ORDER BY d.activa DESC, d.acreedor`;
  return f.map((x) => {
    const inicial = aCentavos(x.balance_inicial), pagado = aCentavos(x.pagado), intereses = aCentavos(x.intereses), capital = pagado - intereses;
    const saldo = inicial > capital ? inicial - capital : 0n;
    const pagoMensual = aCentavos(x.pago_mensual);
    return {
      id: x.id, acreedor: x.acreedor, tipo: x.tipo, deNegocio: x.de_negocio, inicial, pagoMensual, cuentaPrestamo: x.prestamo, cuentaInteres: x.interes,
      pagado, intereses, capital, saldo, porcentaje: inicial > 0n ? Math.min(100, Number((capital * 1000n) / inicial) / 10) : 0,
      liquidacion: fechaLiquidacion(saldo, pagoMensual, hoy, x.frecuencia), activa: x.activa, proveedorId: x.proveedor_id,
      frecuencia: x.frecuencia, aprobada: x.aprobada, primera: x.primera,
      cuota: x.activa && x.aprobada ? cuotaPendiente({ primera: x.primera, pagos: x.pagos, cuota: pagoMensual, saldo, hoy, frecuencia: x.frecuencia }) : null,
      estado: !x.activa ? "Quitada" : saldo <= 0n && inicial > 0n ? "Saldada" : !x.aprobada ? "Por aprobar" : "Al día",
    };
  });
}

// A quién se le debe: el suplidor elegido; si se escribe un nombre, el suplidor que ya se llame así o una persona nueva.
async function acreedorDe(tx: Tx, empresaId: string, proveedorId: string | null, nombre: string): Promise<{ id: string; nombre: string } | null> {
  if (proveedorId) {
    const [p] = await tx<{ id: string; nombre: string }[]>`SELECT id, nombre FROM proveedores WHERE id = ${proveedorId}`;
    if (!p) throw new ErrorPresupuesto("El suplidor no existe.");
    return p;
  }
  const n = nombre.trim().slice(0, 120);
  if (!n) return null;
  const [ya] = await tx<{ id: string; nombre: string }[]>`
    SELECT id, nombre FROM proveedores WHERE lower(btrim(nombre)) = lower(${n}) ORDER BY activo DESC, creado LIMIT 1`;
  if (ya) return ya;
  const [nuevo] = await tx<{ id: string; nombre: string }[]>`
    INSERT INTO proveedores (empresa_id, nombre) VALUES (${empresaId}, ${n}) RETURNING id, nombre`;
  return nuevo;
}

export async function guardarDeuda(tx: Tx, empresaId: string, d: {
  id?: string; acreedor?: string; proveedorId?: string | null; tipo: string; inicial: bigint; pagoMensual: bigint;
  cuentaPrestamoId: string | null; cuentaInteresId: string | null;
  proxima?: string | null; // la fecha de la próxima cuota; de ahí en adelante, según la frecuencia
  frecuencia?: string;
  porAprobar?: boolean; // una deuda nueva: su plan no cuenta hasta que se revisa y se aprueba
}) {
  const tipo = d.tipo.trim();
  const antes = d.id ? (await listarDeudas(tx, "0000-01-01")).find((x) => x.id === d.id) : undefined;
  if (d.id && !antes) throw new ErrorPresupuesto("La deuda no existe.");
  // Al cambiar una deuda sin tocar el nombre, sigue siendo de quien ya era.
  const escrito = d.acreedor?.trim() ?? "";
  const elegido = d.proveedorId || (antes?.proveedorId && (!escrito || escrito === antes.acreedor) ? antes.proveedorId : null);
  // Solo lo del negocio entra a los suplidores; una deuda personal se queda con su nombre.
  const quien = tipo === TIPO_DEUDA_NEGOCIO ? await acreedorDe(tx, empresaId, elegido, escrito || antes?.acreedor || "") : null;
  const acreedor = (quien?.nombre ?? (escrito || antes?.acreedor || "")).trim().slice(0, 120);
  if (!acreedor) throw new ErrorPresupuesto("Elige el suplidor o escribe el nombre de la persona a quien se le debe.");
  if (!tipo) throw new ErrorPresupuesto("Elige el tipo de deuda.");
  const deNegocio = tipo === TIPO_DEUDA_NEGOCIO;
  if (deNegocio && (!d.cuentaPrestamoId || !d.cuentaInteresId)) throw new ErrorPresupuesto("Un financiamiento del negocio necesita la cuenta del préstamo y la de intereses.");
  const prestamo = deNegocio ? d.cuentaPrestamoId : null, interes = deNegocio ? d.cuentaInteresId : null;
  if (d.proxima && d.pagoMensual <= 0n) throw new ErrorPresupuesto("Para ponerle fecha, escribe el monto de la cuota.");
  let id = d.id;
  if (id) {
    await tx`UPDATE deudas_presupuesto SET acreedor = ${acreedor}, proveedor_id = ${quien?.id ?? null}, tipo = ${tipo}, de_negocio = ${deNegocio},
             balance_inicial = ${deCentavos(d.inicial)}, pago_mensual = ${deCentavos(d.pagoMensual)}, cuenta_prestamo_id = ${prestamo},
             cuenta_interes_id = ${interes} WHERE id = ${id}`;
  } else {
    [{ id }] = await tx<{ id: string }[]>`
      INSERT INTO deudas_presupuesto (empresa_id, acreedor, proveedor_id, tipo, de_negocio, balance_inicial, pago_mensual, cuenta_prestamo_id, cuenta_interes_id)
      VALUES (${empresaId}, ${acreedor}, ${quien?.id ?? null}, ${tipo}, ${deNegocio}, ${deCentavos(d.inicial)}, ${deCentavos(d.pagoMensual)}, ${prestamo}, ${interes})
      RETURNING id`;
  }
  if (d.frecuencia && esFrecuencia(d.frecuencia)) await tx`UPDATE deudas_presupuesto SET frecuencia = ${d.frecuencia} WHERE id = ${id!}`;
  if (!d.id && d.porAprobar && d.proxima) await tx`UPDATE deudas_presupuesto SET aprobada = false WHERE id = ${id!}`;
  // El calendario solo se reinicia si la fecha de la próxima cuota cambió; si no se manda, se queda como estaba.
  if (d.proxima !== undefined) {
    const esta = id === d.id ? (await listarDeudas(tx, "0000-01-01")).find((x) => x.id === id) : undefined;
    const actual = esta?.cuota?.fecha ?? (esta && !esta.aprobada ? esta.primera : null);
    if (!d.proxima) await tx`UPDATE deudas_presupuesto SET primera_cuota = NULL, cuotas_desde = NULL WHERE id = ${id!}`;
    else if (d.proxima !== actual) await tx`UPDATE deudas_presupuesto SET primera_cuota = ${d.proxima}, cuotas_desde = now() WHERE id = ${id!}`;
  }
  return id!;
}

// Aprobar el plan: desde ahí las cuotas salen en «Por pagar», en las alertas y en el presupuesto de cada mes.
export async function aprobarPlan(tx: Tx, id: string) {
  const r = await tx`UPDATE deudas_presupuesto SET aprobada = true, cuotas_desde = now() WHERE id = ${id} AND activa AND NOT aprobada AND primera_cuota IS NOT NULL RETURNING id`;
  if (!r.length) throw new ErrorPresupuesto("Ese plan ya estaba aprobado o no tiene fechas.");
}

export const quitarDeuda = (tx: Tx, id: string) => tx`UPDATE deudas_presupuesto SET activa = false WHERE id = ${id}`;

export type CuentaSimple = { id: string; codigo: string; nombre: string };
// Cuentas para armar una meta (efectivo y ahorro) y un financiamiento (pasivo y gasto financiero).
export async function cuentasDePresupuesto(tx: Tx) {
  const ahorro = await tx<CuentaSimple[]>`SELECT id, codigo, nombre FROM cuentas WHERE de_detalle AND activa AND codigo LIKE '1101%' ORDER BY codigo`;
  const pasivos = await tx<CuentaSimple[]>`SELECT id, codigo, nombre FROM cuentas WHERE de_detalle AND activa AND (codigo LIKE '21%' OR codigo LIKE '22%') ORDER BY codigo`;
  const intereses = await tx<CuentaSimple[]>`SELECT id, codigo, nombre FROM cuentas WHERE de_detalle AND activa AND codigo LIKE '62%' ORDER BY codigo`;
  const suplidores = await tx<{ id: string; nombre: string }[]>`SELECT id, nombre FROM proveedores WHERE activo ORDER BY lower(nombre)`;
  return { ahorro, pasivos, intereses, suplidores };
}

export type SaldoBanco = { id: string; codigo: string; nombre: string; saldo: bigint; entradas: bigint; salidas: bigint };
// Balance de cada cuenta de efectivo según la contabilidad al fin del mes (lo que entró y salió en el mes y el saldo): es el mismo registro, visto por banco.
export async function saldosDeBancos(tx: Tx, desde: string, hasta: string): Promise<SaldoBanco[]> {
  const f = await tx<{ id: string; codigo: string; nombre: string; saldo: string; entradas: string; salidas: string }[]>`
    SELECT c.id, c.codigo, c.nombre,
           COALESCE(sum(l.debe - l.haber) FILTER (WHERE a.fecha <= ${hasta}), 0)::text AS saldo,
           COALESCE(sum(l.debe) FILTER (WHERE a.fecha BETWEEN ${desde} AND ${hasta}), 0)::text AS entradas,
           COALESCE(sum(l.haber) FILTER (WHERE a.fecha BETWEEN ${desde} AND ${hasta}), 0)::text AS salidas
      FROM cuentas c
      LEFT JOIN lineas_asiento l ON l.cuenta_id = c.id
      LEFT JOIN asientos a ON a.id = l.asiento_id AND a.estado = 'contabilizado'
     WHERE c.de_detalle AND c.activa AND (c.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id))
     GROUP BY c.id, c.codigo, c.nombre ORDER BY c.codigo`;
  return f.map((x) => ({ id: x.id, codigo: x.codigo, nombre: x.nombre, saldo: aCentavos(x.saldo), entradas: aCentavos(x.entradas), salidas: aCentavos(x.salidas) }));
}

export type IngresoCliente = { cliente: string; grupo: GrupoIngreso; cobrado: bigint };
// Detalle de ingresos del mes por cliente: lo cobrado en el mes, en el grupo de su factura (igualas, servicios o generales).
export async function ingresosPorCliente(tx: Tx, desde: string, hasta: string): Promise<IngresoCliente[]> {
  const f = await tx<{ cliente: string; grupo: GrupoIngreso; cobrado: string }[]>`
    SELECT cl.nombre AS cliente,
           CASE WHEN f.acuerdo_id IS NOT NULL THEN 'igualas'
                WHEN EXISTS (SELECT 1 FROM lineas_factura l JOIN unidades_negocio u ON u.id = l.unidad_id WHERE l.factura_id = f.id AND lower(u.nombre) LIKE 'firma contable%') THEN 'servicios'
                ELSE 'generales' END AS grupo,
           sum(a.monto)::text AS cobrado
      FROM ingresos_cobrados a JOIN facturas f ON f.id = a.factura_id JOIN clientes cl ON cl.id = f.cliente_id
     WHERE a.fecha BETWEEN ${desde} AND ${hasta}
     GROUP BY cl.id, cl.nombre, 2 ORDER BY cl.nombre`;
  return f.map((x) => ({ cliente: x.cliente, grupo: x.grupo, cobrado: aCentavos(x.cobrado) }));
}
