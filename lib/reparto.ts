import type { Tx } from "./db.ts";
import { aCentavos, deCentavos, verMonto } from "./montos.ts";
import { anotar, SUELDO } from "./personal.ts";
import { categoriasDe, claveMonto, diasDelMes, ingresosDelAnio, montosDelAnio, totalIngresos } from "./presupuesto.ts";
import { ErrorPresupuesto } from "./presupuesto-metas.ts";
import { anularSalida, cuentasDeSocia, cuentasParaSalida, registrarSalida } from "./salidas.ts";

// Distribución de la ganancia (fase 2, entrega 8). Meta de producción = lo presupuestado del mes (gastos con el sueldo, cuotas y ahorro).
// «Producido» = lo cobrado en el mes. Lo que pasa de la meta se reparte completo cuando el mes terminó.

export const DESTINOS = { ahorro: "Ahorro", negocio: "Negocio nuevo", mi: "Para mí", otro: "Otro" } as const;
export type TipoDestino = keyof typeof DESTINOS;
export const CATEGORIA_REPARTO = "Reparto de ganancia";

export type MetaDelMes = {
  periodo: string; meta: bigint; gastos: bigint; sueldo: bigint; cuotas: bigint; ahorro: bigint; producido: bigint; ganancia: bigint;
  porDia: bigint; dias: number; cerrado: boolean;
};

export async function metaDelMes(tx: Tx, anio: number, mes: number, hoy: string): Promise<MetaDelMes> {
  const montos = await montosDelAnio(tx, anio);
  const de = (lista: string, nombre: string) => montos.get(claveMonto(lista, nombre, mes)) ?? 0n;
  const gastos = (await categoriasDe(tx, "oficina", false)).filter((c) => c.activa).reduce((a, c) => a + de("oficina", c.nombre), 0n);
  const cuotas = de("deuda", "Total"), ahorro = de("ahorro", "Total");
  const meta = gastos + cuotas + ahorro;
  const producido = totalIngresos((await ingresosDelAnio(tx, anio))[mes - 1]);
  const periodo = `${anio}${String(mes).padStart(2, "0")}`;
  const dias = diasDelMes(anio, mes);
  return {
    periodo, meta, gastos, sueldo: de("oficina", SUELDO), cuotas, ahorro, producido, ganancia: producido - meta,
    porDia: meta / BigInt(dias), dias, cerrado: hoy.slice(0, 7).replace("-", "") > periodo,
  };
}

export type Destino = { tipo: TipoDestino; nombre?: string; monto: bigint; origen: string; destino: string; metaId?: string | null };

export async function repartir(tx: Tx, empresaId: string, usuarioId: string, d: {
  anio: number; mes: number; hoy: string; fecha: string; sociaId: string | null; destinos: Destino[];
}): Promise<string> {
  const m = await metaDelMes(tx, d.anio, d.mes, d.hoy);
  if (!m.cerrado) throw new ErrorPresupuesto("La ganancia se reparte cuando termina el mes.");
  if (m.meta <= 0n) throw new ErrorPresupuesto("Ese mes no tiene presupuesto: sin meta no hay ganancia que repartir.");
  if (m.ganancia <= 0n) throw new ErrorPresupuesto("Ese mes no pasó de la meta: no hay ganancia extra.");
  const total = d.destinos.reduce((a, x) => a + x.monto, 0n);
  if (d.destinos.some((x) => x.monto <= 0n)) throw new ErrorPresupuesto("Cada destino lleva un monto.");
  if (total !== m.ganancia) {
    throw new ErrorPresupuesto(total < m.ganancia ? `Faltan por asignar RD$${verMonto(m.ganancia - total)}.` : `Asignaste RD$${verMonto(total - m.ganancia)} de más.`);
  }
  await tx`SELECT 1 FROM empresas WHERE id = ${empresaId} FOR UPDATE`;
  const [ya] = await tx`SELECT 1 FROM repartos WHERE periodo = ${m.periodo} AND NOT anulado`;
  if (ya) throw new ErrorPresupuesto("La ganancia de ese mes ya está repartida.");
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO repartos (empresa_id, periodo, meta, producido, ganancia, creado_por)
    VALUES (${empresaId}, ${m.periodo}, ${deCentavos(m.meta)}, ${deCentavos(m.producido)}, ${deCentavos(m.ganancia)}, ${usuarioId}) RETURNING id`;

  const efectivo = (await cuentasParaSalida(tx)).efectivo;
  const socias = await cuentasDeSocia(tx);
  const mesTexto = `${String(d.mes).padStart(2, "0")}/${d.anio}`;
  let movidas = 0;
  for (const x of d.destinos) {
    const nombre = (x.tipo === "otro" ? x.nombre?.trim() : "") || DESTINOS[x.tipo];
    if (!efectivo.some((c) => `e:${c.id}` === x.origen)) throw new ErrorPresupuesto(`${nombre}: elige de qué cuenta sale.`);
    const origenId = x.origen.slice(2);
    let metaId: string | null = null, destino = x.destino;
    if (x.tipo === "ahorro" && x.metaId) {
      const [meta] = await tx<{ cuenta_id: string | null }[]>`SELECT cuenta_id FROM metas_ahorro WHERE id = ${x.metaId} AND activa`;
      if (!meta) throw new ErrorPresupuesto("Esa meta de ahorro no existe.");
      metaId = x.metaId;
      if (meta.cuenta_id) destino = `e:${meta.cuenta_id}`;
    }
    if (!/^[ep]:.+/.test(destino)) throw new ErrorPresupuesto(`${nombre}: elige a qué cuenta entra.`);
    if (x.tipo === "mi" && !destino.startsWith("p:")) throw new ErrorPresupuesto("«Para mí» entra a una cuenta personal.");
    const descripcion = `${nombre} · ganancia de ${mesTexto}`.slice(0, 200);
    let salidaId: string | null = null;
    if (destino.startsWith("p:")) {
      // De la empresa a lo personal no es gasto: va a la cuenta de la socia y se liquida al cierre del año.
      const socia = socias.find((c) => c.id === d.sociaId) ?? (socias.length === 1 ? socias[0] : null);
      if (!socia) throw new ErrorPresupuesto(socias.length ? "Elige la cuenta corriente de la socia." : "Falta la cuenta corriente de la socia: registra a la socia en la ficha de Empire.");
      const s = await registrarSalida(tx, empresaId, usuarioId, { tipo: "personal", fecha: d.fecha, origenId, destinoId: socia.id, monto: x.monto, categoria: CATEGORIA_REPARTO, descripcion });
      await anotar(tx, empresaId, usuarioId, { cuentaId: destino.slice(2), fecha: d.fecha, monto: x.monto, tipo: "traspaso", concepto: descripcion, salidaId: s.id });
      salidaId = s.id;
    } else if (destino !== x.origen) {
      const s = await registrarSalida(tx, empresaId, usuarioId, {
        tipo: x.tipo === "ahorro" ? "ahorro" : "traspaso", fecha: d.fecha, origenId, destinoId: destino.slice(2), monto: x.monto, metaId, descripcion,
      });
      salidaId = s.id;
    }
    if (salidaId) movidas++;
    await tx`INSERT INTO reparto_destinos (empresa_id, reparto_id, tipo, nombre, monto, salida_id, meta_id)
             VALUES (${empresaId}, ${id}, ${x.tipo}, ${nombre.slice(0, 80)}, ${deCentavos(x.monto)}, ${salidaId}, ${metaId})`;
  }
  const apartadas = d.destinos.length - movidas;
  return `Ganancia repartida: ${movidas === 1 ? "1 transferencia" : `${movidas} transferencias`}${apartadas ? ` y ${apartadas === 1 ? "1 apartado" : `${apartadas} apartados`}` : ""}.`;
}

export type RepartoHecho = {
  id: string; meta: bigint; producido: bigint; ganancia: bigint;
  destinos: { nombre: string; monto: bigint; salida: number | null; anulada: boolean }[];
};

export async function repartoDelMes(tx: Tx, periodo: string): Promise<RepartoHecho | null> {
  const [r] = await tx<{ id: string; meta: string; producido: string; ganancia: string }[]>`
    SELECT id, meta::text, producido::text, ganancia::text FROM repartos WHERE periodo = ${periodo} AND NOT anulado`;
  if (!r) return null;
  const f = await tx<{ nombre: string; monto: string; salida: number | null; anulada: boolean }[]>`
    SELECT d.nombre, d.monto::text, s.numero AS salida, COALESCE(s.anulada, false) AS anulada
      FROM reparto_destinos d LEFT JOIN salidas s ON s.id = d.salida_id WHERE d.reparto_id = ${r.id} ORDER BY d.tipo, d.nombre`;
  return {
    id: r.id, meta: aCentavos(r.meta), producido: aCentavos(r.producido), ganancia: aCentavos(r.ganancia),
    destinos: f.map((x) => ({ ...x, monto: aCentavos(x.monto) })),
  };
}

// Deshacer anula sus transferencias (si alguna ya está conciliada con el banco o en un período cerrado, la base lo impide y no cambia nada).
export async function deshacerReparto(tx: Tx, id: string, usuarioId: string) {
  const r = await tx`UPDATE repartos SET anulado = true WHERE id = ${id} AND NOT anulado RETURNING id`;
  if (!r.length) throw new ErrorPresupuesto("Ese reparto no existe.");
  const salidas = await tx<{ id: string }[]>`
    SELECT s.id FROM reparto_destinos d JOIN salidas s ON s.id = d.salida_id WHERE d.reparto_id = ${id} AND NOT s.anulada`;
  for (const s of salidas) await anularSalida(tx, s.id, usuarioId, "Se deshizo el reparto de la ganancia");
}
