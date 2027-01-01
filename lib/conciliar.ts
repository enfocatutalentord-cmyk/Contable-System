import { ErrorContable } from "./asientos.ts";
import { conciliar, lineasPendientes, type LineaLibro } from "./conciliacion.ts";
import { leerImporte } from "./archivos-banco.ts";
import type { Tx } from "./db";
import type { LecturaEstado } from "./lectura-ia.ts";
import { aCentavos, deCentavos } from "./montos.ts";
import { reporteConciliacion } from "./reporte-conciliacion.ts";

// «Conciliar» (fase 2, entrega 7): cada cuenta dice cada cuánto se concilia; se sube el estado, el sistema une solo lo que no deja duda
// y muestra lo que no cuadra. La conciliación se cierra con la fecha del último movimiento del banco.

export const FRECUENCIAS = { semanal: "Cada semana", quincenal: "Cada quincena", mensual: "Cada mes" } as const;
export type Frecuencia = keyof typeof FRECUENCIAS;
export const esFrecuencia = (v: string): v is Frecuencia => Object.hasOwn(FRECUENCIAS, v);

const dia = (s: string) => new Date(`${s}T00:00:00Z`);
const iso = (d: Date) => d.toISOString().slice(0, 10);
const masDias = (s: string, n: number) => iso(new Date(dia(s).getTime() + n * 86_400_000));
const finDeMes = (a: number, m: number) => iso(new Date(Date.UTC(a, m, 0)));

// El corte que sigue a la última conciliación: una semana después, el próximo 15 o fin de mes, o el próximo fin de mes.
export function proximoCorte(desde: string, f: Frecuencia): string {
  if (f === "semanal") return masDias(desde, 7);
  const a = Number(desde.slice(0, 4)), m = Number(desde.slice(5, 7));
  const cortes = [0, 1, 2].flatMap((k) => {
    const y = a + Math.floor((m - 1 + k) / 12), n = ((m - 1 + k) % 12) + 1;
    return f === "quincenal" ? [`${y}-${String(n).padStart(2, "0")}-15`, finDeMes(y, n)] : [finDeMes(y, n)];
  });
  return cortes.find((c) => c > desde)!;
}

export type EstadoCuentaConciliar = {
  id: string; cuenta_id: string; banco: string; nombre: string; numero: string | null; moneda: string;
  frecuencia: Frecuencia | null; ultima: string | null; corte: string | null; toca: string | null; atrasada: boolean; pendientes: number;
};

// Toca conciliar desde el día siguiente al corte (el estado del banco ya se puede descargar).
export async function cuentasPorConciliar(tx: Tx, hoy: string): Promise<EstadoCuentaConciliar[]> {
  const filas = await tx<(Omit<EstadoCuentaConciliar, "corte" | "toca" | "atrasada"> & { desde: string | null })[]>`
    SELECT b.id, b.cuenta_id, b.banco, b.nombre, b.numero, b.moneda, b.frecuencia_conciliar AS frecuencia, to_char(b.frecuencia_desde, 'YYYY-MM-DD') AS desde,
           to_char(GREATEST(
             (SELECT max(h.hasta) FROM conciliaciones_hechas h WHERE h.cuenta_bancaria_id = b.id),
             (SELECT max((to_date(c.periodo, 'YYYYMM') + interval '1 month - 1 day')::date) FROM cierres_conciliacion c WHERE c.cuenta_bancaria_id = b.id)
           ), 'YYYY-MM-DD') AS ultima,
           (SELECT count(*) FROM movimientos_banco m WHERE m.cuenta_bancaria_id = b.id AND m.estado = 'pendiente')::int AS pendientes
      FROM cuentas_bancarias b WHERE b.activa ORDER BY b.banco, b.nombre`;
  return filas.map(({ desde, ...f }) => {
    const base = [f.ultima, desde].filter((x): x is string => !!x).sort().pop() ?? null;
    const corte = f.frecuencia && base ? proximoCorte(base, f.frecuencia) : null;
    const toca = corte ? masDias(corte, 1) : null;
    return { ...f, corte, toca, atrasada: !!toca && hoy >= toca };
  });
}

export async function guardarFrecuencia(tx: Tx, cuentaId: string, frecuencia: string | null, hoy: string) {
  if (frecuencia && !esFrecuencia(frecuencia)) throw new ErrorContable("Elige cada cuánto se concilia.");
  // Sin conciliaciones anteriores, el primer corte se cuenta desde el día en que se escoge.
  const r = await tx`UPDATE cuentas_bancarias SET frecuencia_conciliar = ${frecuencia},
                            frecuencia_desde = ${frecuencia ? tx`COALESCE(frecuencia_desde, ${hoy}::date)` : null}
                      WHERE id = ${cuentaId}`;
  if (r.count === 0) throw new ErrorContable("Cuenta no encontrada");
}

const diasEntre = (a: string, b: string) => Math.abs(dia(a).getTime() - dia(b).getTime()) / 86_400_000;
const limpia = (s: string | null) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");

type Pendiente = { id: string; fecha: string; referencia: string | null; monto: string };

// Qué se puede unir sin preguntar: mismo monto a 5 días o menos y un solo candidato de cada lado, o la misma referencia en un solo registro.
export function parejas(movimientos: { id: string; fecha: string; referencia: string | null; monto: bigint }[], lineas: LineaLibro[]): [string, string][] {
  const libres = new Map(lineas.filter((l) => l.monto !== null).map((l) => [l.id, l]));
  const sirven = (m: (typeof movimientos)[number]) => [...libres.values()].filter((l) => l.monto === m.monto && diasEntre(l.fecha, m.fecha) <= 5);
  const res: [string, string][] = [];
  const hechos = new Set<string>();
  const unir = (movimiento: string, linea: string) => { res.push([movimiento, linea]); hechos.add(movimiento); libres.delete(linea); };
  for (const m of movimientos) {
    const ref = limpia(m.referencia);
    if (ref.length < 4) continue;
    const con = sirven(m).filter((l) => [l.referencia, l.ref_doc].some((x) => limpia(x) === ref));
    if (con.length === 1 && movimientos.filter((o) => o.monto === m.monto && limpia(o.referencia) === ref).length === 1) unir(m.id, con[0].id);
  }
  for (const m of movimientos) {
    if (hechos.has(m.id)) continue;
    const c = sirven(m);
    if (c.length !== 1) continue;
    const rivales = movimientos.filter((o) => !hechos.has(o.id) && o.monto === c[0].monto && diasEntre(o.fecha, c[0].fecha) <= 5);
    if (rivales.length === 1) unir(m.id, c[0].id);
  }
  return res;
}

export async function unirSolo(tx: Tx, cuentaBancariaId: string, usuarioId: string): Promise<number> {
  const movs = await tx<Pendiente[]>`
    SELECT m.id, to_char(m.fecha, 'YYYY-MM-DD') AS fecha, m.referencia, m.monto::text
      FROM movimientos_banco m JOIN empresas e ON e.id = m.empresa_id
     WHERE m.cuenta_bancaria_id = ${cuentaBancariaId} AND m.estado = 'pendiente' AND (e.fecha_bloqueo IS NULL OR m.fecha > e.fecha_bloqueo)
     ORDER BY m.fecha, m.orden`;
  if (!movs.length) return 0;
  const pares = parejas(movs.map((m) => ({ ...m, monto: aCentavos(m.monto) })), await lineasPendientes(tx, cuentaBancariaId));
  for (const [movimientoId, lineaId] of pares) await conciliar(tx, { movimientoId, lineaIds: [lineaId], usuarioId });
  return pares.length;
}

// La foto de la cuenta hasta el último movimiento que trajo el banco.
export async function resumenConciliar(tx: Tx, cuentaBancariaId: string) {
  const [u] = await tx<{ hasta: string | null; total: number; conciliados: number }[]>`
    SELECT to_char(max(fecha), 'YYYY-MM-DD') AS hasta, count(*)::int AS total, count(*) FILTER (WHERE estado = 'conciliado')::int AS conciliados
      FROM movimientos_banco WHERE cuenta_bancaria_id = ${cuentaBancariaId}`;
  if (!u.hasta) return null;
  const reporte = await reporteConciliacion(tx, cuentaBancariaId, u.hasta.slice(0, 7).replace("-", ""), u.hasta);
  const [hecha] = await tx<{ id: string }[]>`SELECT id FROM conciliaciones_hechas WHERE cuenta_bancaria_id = ${cuentaBancariaId} AND hasta = ${u.hasta}`;
  return { hasta: u.hasta, total: u.total, conciliados: u.conciliados, cerrada: !!hecha, reporte };
}

export async function hechasDe(tx: Tx, cuentaBancariaId: string) {
  return tx<{ id: string; hasta: string; saldo_banco: string; saldo_libros: string; movimientos: number; quien: string | null }[]>`
    SELECT h.id, to_char(h.hasta, 'YYYY-MM-DD') AS hasta, h.saldo_banco::text, h.saldo_libros::text, h.movimientos, u.nombre AS quien
      FROM conciliaciones_hechas h LEFT JOIN usuarios u ON u.id = h.cerrado_por
     WHERE h.cuenta_bancaria_id = ${cuentaBancariaId} ORDER BY h.hasta DESC LIMIT 24`;
}

// «Cerrar conciliación»: nada por explicar. En dólares no se comparan saldos (los libros van en pesos).
export async function cerrarAlCorte(tx: Tx, cuentaBancariaId: string, usuarioId: string) {
  const r = await resumenConciliar(tx, cuentaBancariaId);
  if (!r) throw new ErrorContable("Primero sube el estado de cuenta.");
  if (r.cerrada) throw new ErrorContable("Ya está cerrada hasta esa fecha.");
  const p = r.reporte;
  if (p.pendientesMes > 0) throw new ErrorContable(p.pendientesMes === 1 ? "Queda 1 movimiento del banco por explicar." : `Quedan ${p.pendientesMes} movimientos del banco por explicar.`);
  if (p.comparable && p.diferencia !== 0n) throw new ErrorContable(`Todavía hay una diferencia de RD$${deCentavos(p.diferencia)} sin explicar.`);
  const transito = [...p.depositosTransito, ...p.pagosTransito].reduce((s, x) => s + x.monto, 0n);
  await tx`INSERT INTO conciliaciones_hechas (empresa_id, cuenta_bancaria_id, hasta, saldo_banco, saldo_libros, en_transito, movimientos, cerrado_por)
           VALUES (empresa_actual(), ${cuentaBancariaId}, ${r.hasta}, ${deCentavos(p.saldoBanco)}, ${deCentavos(p.saldoLibros)}, ${deCentavos(transito)},
                   ${r.conciliados}, ${usuarioId})`;
  return r.hasta;
}

export async function quitarCierre(tx: Tx, cuentaBancariaId: string, id: string) {
  const r = await tx`DELETE FROM conciliaciones_hechas WHERE id = ${id} AND cuenta_bancaria_id = ${cuentaBancariaId}`;
  if (r.count === 0) throw new ErrorContable("Esa conciliación no existe");
}

// El estado de cuenta leído de un PDF se pasa a una tabla CSV para seguir el mismo camino que un archivo del banco (vista previa incluida).
// «cuadra»: saldo inicial + movimientos = saldo final según el propio estado; null si el PDF no trae los dos saldos.
export function csvDeEstado(l: LecturaEstado): { csv: string; filas: number; sinLeer: number; cuadra: boolean | null } {
  const celda = (v: string | null) => `"${(v ?? "").replace(/"/g, '""').replace(/[\r\n]+/g, " ")}"`;
  const cols = ["Fecha (PDF)", "Descripción (PDF)", "Referencia (PDF)", "Débito (PDF)", "Crédito (PDF)", "Saldo (PDF)"];
  const lineas = [cols.map(celda).join(";")];
  let sinLeer = 0, suma = 0n;
  for (const m of l.movimientos) {
    const deb = leerImporte(m.debito), cre = leerImporte(m.credito);
    const monto = (cre ?? 0n) - (deb ?? 0n);
    if (!m.fecha || monto === 0n) { sinLeer++; continue; }
    suma += monto;
    lineas.push([m.fecha, m.descripcion, m.referencia, m.debito, m.credito, m.saldo].map(celda).join(";"));
  }
  const ini = leerImporte(l.saldoInicial), fin = leerImporte(l.saldoFinal);
  return { csv: lineas.join("\r\n"), filas: lineas.length - 1, sinLeer, cuadra: ini === null || fin === null ? null : ini + suma === fin };
}
