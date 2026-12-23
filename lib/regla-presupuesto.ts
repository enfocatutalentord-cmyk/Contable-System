import type { Tx } from "./db.ts";
import { aCentavos, deCentavos, verMonto } from "./montos.ts";
import { agregarCategoria, guardarMonto, MESES, realDelAnio } from "./presupuesto.ts";
import { planDelAnio } from "./plan-presupuesto.ts";

// Reconstrucción, entrega 4a: no se registra un pago del negocio que no esté en el presupuesto. Un pago está en el presupuesto cuando su
// categoría tiene monto ese mes y todavía alcanza. No se mira por dónde entró: se compara lo gastado antes y después de registrar, con la
// misma cuenta que usa la pantalla del presupuesto. Quedan fuera, porque no son gasto de Empire, lo personal de la socia, el ahorro, los
// traspasos y lo que se adelanta por un cliente.

export class ErrorFueraDePresupuesto extends Error {
  code = "P0001";
}

type Lista = "oficina" | "deuda";
export type Fuera = { lista: Lista; categoria: string; presupuesto: bigint; real: bigint; exceso: bigint };

// El mismo nombre aunque cambien las mayúsculas o los espacios (80 letras es lo que admite una categoría).
const igual = (a: string) => a.trim().toUpperCase().slice(0, 80);
const nombreDeLista = (f: { lista: Lista; categoria: string }) => (f.lista === "deuda" ? "Pago de deudas" : f.categoria);

export async function reglaPresupuesto(tx: Tx): Promise<string | null> {
  const [r] = await tx<{ desde: string | null }[]>`SELECT to_char(regla_presupuesto_desde(), 'YYYY-MM-DD') AS desde`;
  return r?.desde ?? null;
}

// La casilla para subir el presupuesto: solo para quien autoriza y con la regla encendida.
export const puedeSubirPresupuesto = async (tx: Tx, autoriza: boolean | undefined) => !!autoriza && (await reglaPresupuesto(tx)) !== null;

// Lo gastado del mes por categoría y lo pagado de deudas del negocio.
async function gastado(tx: Tx, anio: number, mes: number) {
  const real = (await realDelAnio(tx, anio))[mes - 1];
  const m = new Map<string, { lista: Lista; categoria: string; monto: bigint }>();
  for (const [categoria, monto] of real.oficina) {
    const k = `oficina|${igual(categoria)}`;
    m.set(k, { lista: "oficina", categoria: categoria.trim().slice(0, 80), monto: (m.get(k)?.monto ?? 0n) + monto });
  }
  if (real.deuda !== 0n) m.set("deuda|TOTAL", { lista: "deuda", categoria: "Total", monto: real.deuda });
  return m;
}

const filasDelMes = (tx: Tx, anio: number, mes: number, lista: Lista) => tx<{ categoria: string; monto: string }[]>`
  SELECT categoria, monto::text FROM presupuesto_montos WHERE anio = ${anio} AND mes = ${mes} AND lista = ${lista}`;

async function presupuestado(tx: Tx, anio: number, mes: number, lista: Lista, categoria: string) {
  const escrito = (await filasDelMes(tx, anio, mes, lista)).reduce((s, f) => (igual(f.categoria) === igual(categoria) ? s + aCentavos(f.monto) : s), 0n);
  if (lista !== "deuda" && lista !== "oficina") return escrito;
  const comprometido = await planDelAnio(tx, anio);
  const plan = lista === "deuda" ? comprometido.deuda[mes - 1]
    : [...comprometido.oficina].reduce((s, [k, v]) => (igual(k) === igual(categoria) ? s + v[mes - 1] : s), 0n);
  return plan > escrito ? plan : escrito;
}

// Sube el monto del mes de una categoría hasta cubrir lo gastado. Si la categoría no existía, la crea (unida a su cuenta si es una cuenta).
export async function subirPresupuesto(tx: Tx, empresaId: string, anio: number, mes: number, lista: Lista, categoria: string, hasta: bigint) {
  let nombre = categoria;
  if (lista === "oficina") {
    const categorias = await tx<{ nombre: string; activa: boolean }[]>`SELECT nombre, activa FROM presupuesto_categorias WHERE lista = 'oficina'`;
    const ya = categorias.find((c) => igual(c.nombre) === igual(categoria));
    if (ya) nombre = ya.nombre;
    if (!ya?.activa) {
      const [cuenta] = await tx<{ id: string }[]>`SELECT id FROM cuentas WHERE de_detalle AND nombre = ${nombre} ORDER BY codigo LIMIT 1`;
      await agregarCategoria(tx, empresaId, "oficina", nombre, cuenta?.id ?? null);
    }
  }
  const filas = (await filasDelMes(tx, anio, mes, lista)).filter((f) => igual(f.categoria) === igual(nombre));
  const total = filas.reduce((s, f) => s + aCentavos(f.monto), 0n);
  if (hasta <= (await presupuestado(tx, anio, mes, lista, nombre))) return;
  const destino = filas[0];
  await guardarMonto(tx, empresaId, anio, mes, lista, destino?.categoria ?? nombre, (destino ? aCentavos(destino.monto) : 0n) + hasta - total);
}

// Registra algo vigilando el presupuesto del mes de su fecha. Si con eso una categoría pasa de lo presupuestado, se detiene todo (la
// transacción no se guarda), salvo que quien autoriza haya pedido subirlo o que sea un cobro que el banco ya hizo solo.
export async function vigilarPresupuesto<T>(
  tx: Tx,
  d: { empresaId: string; usuarioId: string; fecha: string; concepto: string; delBanco?: boolean },
  registrar: () => Promise<T>,
): Promise<T> {
  const desde = await reglaPresupuesto(tx);
  if (!desde || d.fecha < desde) return registrar();
  const anio = Number(d.fecha.slice(0, 4)), mes = Number(d.fecha.slice(5, 7));
  await tx`SELECT pg_advisory_xact_lock(hashtext(${`presupuesto:${d.empresaId}`}))`; // dos pagos a la vez no pasan los dos
  const antes = await gastado(tx, anio, mes);
  const resultado = await registrar();
  const fuera: Fuera[] = [];
  for (const [k, g] of await gastado(tx, anio, mes)) {
    const nuevo = g.monto - (antes.get(k)?.monto ?? 0n);
    if (nuevo <= 0n) continue;
    const presupuesto = await presupuestado(tx, anio, mes, g.lista, g.categoria);
    if (g.monto <= presupuesto) continue;
    const encima = g.monto - presupuesto;
    fuera.push({ lista: g.lista, categoria: g.categoria, presupuesto, real: g.monto, exceso: encima < nuevo ? encima : nuevo });
  }
  if (!fuera.length) return resultado;

  const [{ modo }] = await tx<{ modo: string | null }[]>`SELECT current_setting('app.presupuesto', true) AS modo`;
  const nombreMes = MESES[mes - 1].toLowerCase();
  if (!d.delBanco && modo !== "subir") {
    if (modo !== "ver") {
      throw new ErrorFueraDePresupuesto(`Este pago no está en el presupuesto de ${nombreMes}. Pídele a Patricia que lo agregue y vuelve a registrarlo.`);
    }
    const detalle = fuera.map((f) => (f.presupuesto === 0n
      ? `«${nombreDeLista(f)}» no tiene monto`
      : `«${nombreDeLista(f)}» llegaría a RD$${verMonto(f.real)} y tiene RD$${verMonto(f.presupuesto)}`)).join("; ");
    throw new ErrorFueraDePresupuesto(
      `Fuera del presupuesto de ${nombreMes}: ${detalle}. Marca «Si no alcanza el presupuesto, subirlo y registrar», o cámbialo primero en Presupuesto.`);
  }
  for (const f of fuera) {
    const como = d.delBanco && modo !== "subir" ? "banco" : "subido";
    if (como === "subido") await subirPresupuesto(tx, d.empresaId, anio, mes, f.lista, f.categoria, f.real);
    await tx`
      INSERT INTO presupuesto_fuera (empresa_id, anio, mes, lista, categoria, como, presupuesto, exceso, concepto, creado_por)
      VALUES (${d.empresaId}, ${anio}, ${mes}, ${f.lista}, ${f.categoria}, ${como}, ${deCentavos(f.presupuesto)}, ${deCentavos(f.exceso)},
              ${d.concepto.slice(0, 300)}, ${d.usuarioId})`;
  }
  return resultado;
}

export type Registrado = {
  id: string; lista: Lista; categoria: string; como: "subido" | "banco"; presupuesto: string; exceso: string; concepto: string; quien: string; dia: string;
};

// Lo que entró por encima del presupuesto en un mes, lo último primero.
export const fueraDelMes = (tx: Tx, anio: number, mes: number) => tx<Registrado[]>`
  SELECT f.id, f.lista, f.categoria, f.como, f.presupuesto::text, f.exceso::text, f.concepto, u.nombre AS quien,
         to_char(f.creado AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS dia
    FROM presupuesto_fuera f JOIN usuarios u ON u.id = f.creado_por
   WHERE f.anio = ${anio} AND f.mes = ${mes} ORDER BY f.creado DESC`;
