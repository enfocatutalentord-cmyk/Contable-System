import type { Tx } from "./db.ts";
import { aCentavos, deCentavos, verMonto } from "./montos.ts";
import { crearPartida } from "./presupuesto-partidas.ts";
import { categoriasDe, guardarMonto, montosDelAnio } from "./presupuesto.ts";
import { ErrorPresupuesto } from "./presupuesto-metas.ts";
import { cuentasParaSalida, registrarSalida } from "./salidas.ts";

// Fase 2, entrega 5: las cuentas personales de la dueña y «Transferir». Lo personal no lleva asientos: nunca entra a los estados de la
// empresa, al 606 ni al IR-2. Lo que sale de la empresa (el sueldo) sí es una salida con su asiento.

export const SUELDO = "Sueldo de la dueña";
const VIVOS = "NOT m.anulado AND (s.id IS NULL OR NOT s.anulada)";

export type CuentaPersonal = { id: string; nombre: string; banco: string | null; numero: string | null; paraQue: string | null; saldo: bigint };
export async function cuentasPersonales(tx: Tx): Promise<CuentaPersonal[]> {
  const f = await tx<{ id: string; nombre: string; banco: string | null; numero: string | null; para_que: string | null; saldo: string }[]>`
    SELECT c.id, c.nombre, c.banco, c.numero, c.para_que,
           COALESCE((SELECT sum(m.monto) FROM movimientos_personales m LEFT JOIN salidas s ON s.id = m.salida_id
                      WHERE m.cuenta_id = c.id AND ${tx.unsafe(VIVOS)}), 0)::text AS saldo
      FROM cuentas_personales c WHERE c.activa ORDER BY c.creado, c.nombre`;
  return f.map((x) => ({ id: x.id, nombre: x.nombre, banco: x.banco, numero: x.numero, paraQue: x.para_que, saldo: aCentavos(x.saldo) }));
}

export type MovimientoPersonal = { id: string; cuentaId: string; fecha: string; monto: bigint; tipo: string; concepto: string; deEmpresa: boolean; foto: boolean };
export async function movimientosPersonales(tx: Tx, limite = 200): Promise<MovimientoPersonal[]> {
  const f = await tx<{ id: string; cuenta_id: string; fecha: string; monto: string; tipo: string; concepto: string; salida_id: string | null; foto: boolean }[]>`
    SELECT m.id, m.cuenta_id, to_char(m.fecha, 'YYYY-MM-DD') AS fecha, m.monto::text, m.tipo, m.concepto, m.salida_id,
           EXISTS (SELECT 1 FROM fotos_personales f WHERE f.movimiento_id = m.id) AS foto
      FROM movimientos_personales m LEFT JOIN salidas s ON s.id = m.salida_id
     WHERE ${tx.unsafe(VIVOS)} ORDER BY m.fecha DESC, m.creado DESC LIMIT ${limite}`;
  return f.map((x) => ({ id: x.id, cuentaId: x.cuenta_id, fecha: x.fecha, monto: aCentavos(x.monto), tipo: x.tipo, concepto: x.concepto, deEmpresa: !!x.salida_id, foto: x.foto }));
}

export async function anotar(tx: Tx, empresaId: string, usuarioId: string, d: { cuentaId: string; fecha: string; monto: bigint; tipo: string; concepto: string; salidaId?: string | null }) {
  const [c] = await tx<{ id: string }[]>`SELECT id FROM cuentas_personales WHERE id = ${d.cuentaId} AND activa`;
  if (!c) throw new ErrorPresupuesto("Esa cuenta personal no existe.");
  const [{ id }] = await tx<{ id: string }[]>`INSERT INTO movimientos_personales (empresa_id, cuenta_id, fecha, monto, tipo, concepto, salida_id, creado_por)
           VALUES (${empresaId}, ${d.cuentaId}, ${d.fecha}, ${deCentavos(d.monto)}, ${d.tipo}, ${d.concepto.slice(0, 200)}, ${d.salidaId ?? null}, ${usuarioId}) RETURNING id`;
  return id;
}

export async function crearCuentaPersonal(tx: Tx, empresaId: string, usuarioId: string, d: {
  nombre: string; banco: string; numero: string; paraQue: string; saldo: bigint; fecha: string;
}) {
  const nombre = d.nombre.trim(), numero = d.numero.replace(/\D/g, "").slice(-4);
  if (!nombre) throw new ErrorPresupuesto("Escribe el nombre de la cuenta.");
  const [ya] = await tx<{ id: string }[]>`SELECT id FROM cuentas_personales WHERE activa AND lower(nombre) = lower(${nombre})`;
  if (ya) throw new ErrorPresupuesto("Ya hay una cuenta personal con ese nombre.");
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO cuentas_personales (empresa_id, nombre, banco, numero, para_que)
    VALUES (${empresaId}, ${nombre}, ${d.banco.trim() || null}, ${numero || null}, ${d.paraQue.trim() || null}) RETURNING id`;
  if (d.saldo !== 0n) await anotar(tx, empresaId, usuarioId, { cuentaId: id, fecha: d.fecha, monto: d.saldo, tipo: "inicial", concepto: "Saldo al empezar" });
  return id;
}

export async function anotarPersonal(tx: Tx, empresaId: string, usuarioId: string, d: { cuentaId: string; fecha: string; monto: bigint; entra: boolean; concepto: string }) {
  if (d.monto <= 0n) throw new ErrorPresupuesto("Escribe el monto.");
  if (!d.concepto.trim()) throw new ErrorPresupuesto("Escribe de qué es.");
  return anotar(tx, empresaId, usuarioId, { ...d, monto: d.entra ? d.monto : -d.monto, tipo: d.entra ? "ingreso" : "gasto", concepto: d.concepto.trim() });
}

export async function ajustarPersonal(tx: Tx, empresaId: string, usuarioId: string, d: { cuentaId: string; fecha: string; saldoBanco: bigint }) {
  const c = (await cuentasPersonales(tx)).find((x) => x.id === d.cuentaId);
  if (!c) throw new ErrorPresupuesto("Esa cuenta personal no existe.");
  const dif = d.saldoBanco - c.saldo;
  if (dif === 0n) throw new ErrorPresupuesto("El saldo ya es ese: no hay nada que ajustar.");
  await anotar(tx, empresaId, usuarioId, { cuentaId: d.cuentaId, fecha: d.fecha, monto: dif, tipo: "ajuste", concepto: "Ajuste al saldo del banco" });
}

// Lo que vino de la empresa no se quita aquí: se anula su salida y deja de contar solo.
export async function quitarMovimientoPersonal(tx: Tx, id: string) {
  const r = await tx`UPDATE movimientos_personales SET anulado = true WHERE id = ${id} AND salida_id IS NULL AND NOT anulado RETURNING id`;
  if (!r.length) throw new ErrorPresupuesto("Ese movimiento no se puede quitar desde aquí.");
}

// El sueldo fijo del mes y cuánto se ha pagado de él.
export async function sueldoDelMes(tx: Tx, anio: number, mes: number): Promise<{ fijo: bigint; pagado: bigint }> {
  const periodo = `${anio}-${String(mes).padStart(2, "0")}`;
  const [p] = await tx<{ pagado: string }[]>`
    SELECT COALESCE(sum(monto), 0)::text AS pagado FROM salidas WHERE NOT anulada AND categoria = ${SUELDO} AND to_char(fecha, 'YYYY-MM') = ${periodo}`;
  return { fijo: (await montosDelAnio(tx, anio)).get(`oficina|${SUELDO}|${mes}`) ?? 0n, pagado: aCentavos(p.pagado) };
}

async function categoriaSueldo(tx: Tx, empresaId: string) {
  const ya = (await categoriasDe(tx, "oficina", false)).find((c) => c.nombre === SUELDO);
  if (ya) return ya;
  await crearPartida(tx, empresaId, "oficina", SUELDO);
  return (await categoriasDe(tx, "oficina")).find((c) => c.nombre === SUELDO)!;
}

// El monto fijo queda en el presupuesto desde ese mes hasta diciembre.
export async function fijarSueldo(tx: Tx, empresaId: string, anio: number, mes: number, monto: bigint) {
  if (monto < 0n) throw new ErrorPresupuesto("El sueldo no puede ser negativo.");
  await categoriaSueldo(tx, empresaId);
  for (let m = mes; m <= 12; m++) await guardarMonto(tx, empresaId, anio, m, "oficina", SUELDO, monto);
}

export type Transferencia = {
  tipo: "cuentas" | "sueldo" | "ahorro"; origen: string; destino: string; // «e:<cuenta contable>» o «p:<cuenta personal>»
  monto: bigint; fecha: string; referencia: string | null; metaId?: string | null;
};

const partes = (v: string) => ({ de: v.slice(0, 1) === "p" ? "personal" as const : "empresa" as const, id: v.slice(2) });

export async function transferir(tx: Tx, empresaId: string, usuarioId: string, d: Transferencia): Promise<string> {
  if (d.monto <= 0n) throw new ErrorPresupuesto("Escribe el monto.");
  if (!/^[ep]:.+/.test(d.origen) || !/^[ep]:.+/.test(d.destino)) throw new ErrorPresupuesto("Elige de dónde sale y a dónde entra.");
  if (d.origen === d.destino) throw new ErrorPresupuesto("Las dos cuentas deben ser distintas.");
  const o = partes(d.origen), t = partes(d.destino);
  const personal = await cuentasPersonales(tx);
  const nombreP = (id: string) => {
    const c = personal.find((x) => x.id === id);
    if (!c) throw new ErrorPresupuesto("Esa cuenta personal no existe.");
    return c.nombre;
  };
  const monto = `RD$${verMonto(d.monto)}`;

  if (d.tipo === "sueldo") {
    if (o.de !== "empresa" || t.de !== "personal") throw new ErrorPresupuesto("El sueldo sale de una cuenta de la empresa y entra a una personal.");
    const destino = nombreP(t.id);
    const categoria = await categoriaSueldo(tx, empresaId);
    const s = await registrarSalida(tx, empresaId, usuarioId, {
      tipo: "oficina", fecha: d.fecha, origenId: o.id, destinoId: categoria.cuentaId ?? "", monto: d.monto, categoria: SUELDO,
      descripcion: `Entra a ${destino}`, referencia: d.referencia,
    });
    await anotar(tx, empresaId, usuarioId, { cuentaId: t.id, fecha: d.fecha, monto: d.monto, tipo: "sueldo", concepto: "Mi sueldo", salidaId: s.id });
    return `Sueldo de ${monto} registrado, con su asiento n.º ${s.asiento}.`;
  }

  if (d.tipo === "ahorro" && (o.de !== "empresa" || t.de !== "empresa")) {
    throw new ErrorPresupuesto("«Enviar a ahorro» es entre cuentas de la empresa. Para tu ahorro personal usa «Entre mis cuentas».");
  }
  if (o.de !== t.de) {
    throw new ErrorPresupuesto("De la empresa a lo personal es «Pago de mi sueldo». Entre cuentas solo se mueve dinero del mismo lado.");
  }
  if (o.de === "personal") {
    const a = nombreP(o.id), b = nombreP(t.id);
    await anotar(tx, empresaId, usuarioId, { cuentaId: o.id, fecha: d.fecha, monto: -d.monto, tipo: "traspaso", concepto: `Pasó a ${b}` });
    await anotar(tx, empresaId, usuarioId, { cuentaId: t.id, fecha: d.fecha, monto: d.monto, tipo: "traspaso", concepto: `Vino de ${a}` });
    return `${monto} pasado de ${a} a ${b}.`;
  }
  const efectivo = (await cuentasParaSalida(tx)).efectivo;
  if (!efectivo.some((c) => c.id === t.id)) throw new ErrorPresupuesto("La cuenta de destino no es un banco o caja en pesos.");
  const s = await registrarSalida(tx, empresaId, usuarioId, {
    tipo: d.tipo === "ahorro" ? "ahorro" : "traspaso", fecha: d.fecha, origenId: o.id, destinoId: t.id, monto: d.monto,
    metaId: d.tipo === "ahorro" ? d.metaId || null : null, referencia: d.referencia,
  });
  return `${d.tipo === "ahorro" ? "Ahorro" : "Traspaso"} de ${monto} registrado, con su asiento n.º ${s.asiento}.`;
}
