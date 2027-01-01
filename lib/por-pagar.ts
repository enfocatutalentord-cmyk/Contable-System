import { createHash, randomUUID } from "node:crypto";
import { ErrorContable } from "./asientos.ts";
import type { Tx } from "./db.ts";
import { tipoDeArchivo, type Archivo } from "./expediente.ts";
import { aCentavos, deCentavos, verMonto } from "./montos.ts";
import { alMes, type Cuota } from "./cuotas.ts";
import { comprasPorPagar, pagarDesdePresupuesto } from "./presupuesto-centro.ts";
import type { Deuda, Meta } from "./presupuesto-metas.ts";
import { agregarPendiente, listarPendientes, marcarPagado } from "./presupuesto-pendientes.ts";
import { registrarFacturaRapida, type FacturaRapida } from "./registrar-factura.ts";
import { cuentasParaSalida, registrarSalida } from "./salidas.ts";

// Fase 2, entrega 4: «Por pagar» en una sola lista (facturas de suplidores, gastos anotados, cuotas, deudas y lo que toca ahorrar),
// pagar varias líneas a la vez y registrar una factura o deuda en cuotas.

export type Linea = {
  clave: string; // tipo:id (y, en una factura en cuotas, el número de la cuota)
  tipo: "compra" | "gasto" | "deuda" | "meta";
  fecha: string; titulo: string; detalle: string; categoria: string; monto: bigint;
  moneda: string; compraId?: string; gastoId?: string;
  noDirecto?: string | null; // por qué no se puede pagar desde aquí
};

export async function lineasPorPagar(tx: Tx, d: { hoy: string; anio: number; mes: number; deudas: Deuda[]; metas: Meta[] }): Promise<Linea[]> {
  const lineas: Linea[] = [];
  const compras = await comprasPorPagar(tx);
  const calendario = compras.length ? await tx<{ compra_id: string; fecha: string; monto: string }[]>`
    SELECT compra_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, monto::text FROM cuotas_compra
     WHERE compra_id = ANY(${compras.map((c) => c.id)}::uuid[]) ORDER BY fecha, creado` : [];
  for (const c of compras) {
    const base = {
      tipo: "compra" as const, titulo: c.proveedor, categoria: c.categoria, moneda: c.moneda, compraId: c.id, noDirecto: c.noDirecto,
    };
    const cuotas = calendario.filter((x) => x.compra_id === c.id);
    // Lo ya pagado cubre las primeras cuotas.
    let cubierto = cuotas.reduce((a, x) => a + aCentavos(x.monto), 0n) - c.saldo;
    let falta = c.saldo;
    cuotas.forEach((x, i) => {
      const monto = aCentavos(x.monto);
      const resto = cubierto >= monto ? 0n : monto - (cubierto > 0n ? cubierto : 0n);
      cubierto -= monto;
      const toca = resto < falta ? resto : falta;
      if (toca <= 0n) return;
      falta -= toca;
      lineas.push({ ...base, clave: `compra:${c.id}:${i + 1}`, fecha: x.fecha, monto: toca, detalle: `Factura ${c.ncf} · cuota ${i + 1} de ${cuotas.length}` });
    });
    if (falta > 0n) lineas.push({ ...base, clave: `compra:${c.id}`, fecha: c.vence, monto: c.moneda === "DOP" ? falta : c.saldo, detalle: `Factura ${c.ncf}` });
  }
  const numeros = new Map((await tx<{ id: string; cuota: number; cuotas: number }[]>`
    SELECT id, cuota, cuotas FROM gastos_pendientes WHERE estado = 'pendiente' AND grupo IS NOT NULL`).map((x) => [x.id, x]));
  for (const g of (await listarPendientes(tx)).filter((x) => x.tipo === "oficina")) {
    const n = numeros.get(g.id);
    lineas.push({
      clave: `gasto:${g.id}`, tipo: "gasto", gastoId: g.id, fecha: g.fecha, titulo: g.descripcion || g.categoria || "Gasto anotado",
      detalle: n ? `Cuota ${n.cuota} de ${n.cuotas}` : g.plan ? "Gasto fijo" : "Gasto anotado", categoria: g.categoria ?? "—", monto: g.monto, moneda: "DOP",
    });
  }
  for (const x of d.deudas) {
    const q: Cuota | null = x.cuota;
    if (!x.activa || !x.deNegocio || !q) continue;
    lineas.push({
      clave: `deuda:${x.id}`, tipo: "deuda", fecha: q.fecha, titulo: x.acreedor, categoria: "Pago de deudas", monto: q.debe, moneda: "DOP",
      detalle: `${q.atrasadas > 1 ? `${q.atrasadas} cuotas atrasadas` : "Cuota"} de ${verMonto(x.pagoMensual)} · se deben ${verMonto(x.saldo)}`,
    });
  }
  // Lo que toca apartar para las metas: solo del mes en curso o de uno que viene.
  const periodo = `${d.anio}-${String(d.mes).padStart(2, "0")}`;
  if (periodo >= d.hoy.slice(0, 7)) {
    const apartado = new Map((await tx<{ meta_id: string; monto: string }[]>`
      SELECT meta_id, sum(monto)::text AS monto FROM salidas s WHERE meta_id IS NOT NULL AND NOT anulada AND to_char(fecha, 'YYYY-MM') = ${periodo}
         AND NOT EXISTS (SELECT 1 FROM reparto_destinos r WHERE r.salida_id = s.id) GROUP BY 1`)
      .map((x) => [x.meta_id, aCentavos(x.monto)]));
    const ultimo = new Date(Date.UTC(d.anio, d.mes, 0)).toISOString().slice(0, 10);
    for (const m of d.metas) {
      if (!m.activa) continue;
      const plan = m.aportePlan > 0n ? alMes(m.aportePlan, m.frecuencia) : m.aporte;
      let toca = plan - (apartado.get(m.id) ?? 0n);
      if (toca > m.falta) toca = m.falta;
      if (toca <= 0n) continue;
      lineas.push({ clave: `meta:${m.id}`, tipo: "meta", fecha: ultimo, titulo: `Ahorro del mes · ${m.nombre}`, detalle: `Meta: ${m.tipo}`, categoria: "Ahorro", monto: toca, moneda: "DOP" });
    }
  }
  return lineas.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.titulo.localeCompare(b.titulo));
}

// Lo que salió en el mes pagando gastos, cuotas, ahorro y facturas.
export async function pagadoEnElMes(tx: Tx, desde: string, hasta: string): Promise<{ total: bigint; pagos: number }> {
  const [r] = await tx<{ total: string; pagos: number }[]>`
    SELECT COALESCE(sum(monto), 0)::text AS total, count(*)::int AS pagos FROM (
      SELECT monto FROM salidas WHERE NOT anulada AND tipo IN ('oficina', 'deuda', 'ahorro') AND fecha BETWEEN ${desde} AND ${hasta}
      UNION ALL
      SELECT round(pagado * tasa, 2) FROM pagos WHERE NOT anulado AND fecha BETWEEN ${desde} AND ${hasta}) x`;
  return { total: aCentavos(r.total), pagos: r.pagos };
}

async function adjuntar(tx: Tx, empresaId: string, usuarioId: string, entidad: "asiento" | "compra", ids: string[], archivo: Archivo) {
  const clase = tipoDeArchivo(archivo.bytes, archivo.nombre);
  if (!clase) throw new ErrorContable("El comprobante debe ser PDF, JPG, PNG, Word o Excel.");
  const huella = createHash("sha256").update(archivo.bytes).digest("hex");
  for (const id of ids) {
    await tx`INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por)
             VALUES (${empresaId}, ${entidad}, ${id}, ${archivo.nombre.slice(0, 200)}, ${clase}, ${archivo.bytes.length}, ${huella},
                     ${Buffer.from(archivo.bytes)}, ${usuarioId})`;
  }
}

export type Pago = {
  origenId: string; fecha: string; formaPago: string; referencia: string | null; archivo: Archivo | null;
  lineas: { clave: string; monto: bigint; interes: bigint }[];
};
const FORMAS: Record<string, string> = { "01": "Efectivo", "02": "Transferencia o cheque", "03": "Tarjeta" };

// Todo o nada: se llama dentro de una sola transacción. En un pago parcial, lo que falte queda en «Por pagar».
export async function pagarVarios(tx: Tx, empresaId: string, usuarioId: string, d: Pago & { hoy: string; deudas: Deuda[]; metas: Meta[] }) {
  if (!d.lineas.length) throw new ErrorContable("Marca al menos un pago.");
  if (!FORMAS[d.formaPago]) throw new ErrorContable("Elige la forma de pago.");
  const vigentes = await lineasPorPagar(tx, { hoy: d.hoy, anio: Number(d.fecha.slice(0, 4)), mes: Number(d.fecha.slice(5, 7)), deudas: d.deudas, metas: d.metas });
  // Una meta se marca desde la pantalla del mes en curso aunque el pago lleve fecha de otro.
  const actuales = await lineasPorPagar(tx, { hoy: d.hoy, anio: Number(d.hoy.slice(0, 4)), mes: Number(d.hoy.slice(5, 7)), deudas: d.deudas, metas: d.metas });
  const nota = [FORMAS[d.formaPago], d.referencia].filter(Boolean).join(" · ").slice(0, 80);
  const asientos: string[] = [];
  let total = 0n;
  // Las cuotas de una misma factura, en orden.
  for (const l of [...d.lineas].sort((a, b) => a.clave.localeCompare(b.clave, "es", { numeric: true }))) {
    const x = vigentes.find((v) => v.clave === l.clave) ?? actuales.find((v) => v.clave === l.clave);
    if (!x) throw new ErrorContable("Uno de los pagos marcados ya no está por pagar. Vuelve a Por pagar.");
    if (l.monto <= 0n) throw new ErrorContable(`Escribe cuánto se paga de «${x.titulo}».`);
    if (x.tipo !== "deuda" && l.monto > x.monto) throw new ErrorContable(`De «${x.titulo}» quedan ${verMonto(x.monto)}: no se puede pagar más.`);
    total += l.monto;
    if (x.tipo === "compra") {
      const r = await pagarDesdePresupuesto(tx, empresaId, usuarioId, x.compraId!, {
        origenId: d.origenId, fecha: d.fecha, formaPago: d.formaPago, referencia: d.referencia, monto: l.monto,
      });
      const [p] = await tx<{ asiento_id: string | null }[]>`SELECT asiento_id FROM pagos WHERE numero = ${r.numero}`;
      if (p?.asiento_id) asientos.push(p.asiento_id);
      continue;
    }
    let salida: { id: string };
    if (x.tipo === "gasto") {
      const [g] = await tx<{ monto: string }[]>`SELECT monto::text FROM gastos_pendientes WHERE id = ${x.gastoId!} AND estado = 'pendiente' FOR UPDATE`;
      if (!g) throw new ErrorContable(`«${x.titulo}» ya no está pendiente.`);
      const entero = aCentavos(g.monto);
      let pagar = x.gastoId!;
      if (l.monto < entero) {
        // Lo que se paga se separa en otra línea; la original se queda con lo que falta.
        const [copia] = await tx<{ id: string }[]>`
          INSERT INTO gastos_pendientes (empresa_id, tipo, fecha, categoria, descripcion, monto, cuenta_destino_id, unidad_id, creado_por, grupo, cuota, cuotas)
          SELECT empresa_id, tipo, fecha, categoria, descripcion, ${deCentavos(l.monto)}, cuenta_destino_id, unidad_id, ${usuarioId}, grupo, cuota, cuotas
            FROM gastos_pendientes WHERE id = ${x.gastoId!} RETURNING id`;
        await tx`UPDATE gastos_pendientes SET monto = ${deCentavos(entero - l.monto)} WHERE id = ${x.gastoId!}`;
        pagar = copia.id;
      }
      salida = await marcarPagado(tx, empresaId, usuarioId, pagar, { origenId: d.origenId, fecha: d.fecha, referencia: nota });
    } else if (x.tipo === "deuda") {
      salida = await registrarSalida(tx, empresaId, usuarioId, {
        tipo: "deuda", fecha: d.fecha, origenId: d.origenId, destinoId: "", monto: l.monto, interes: l.interes, deudaId: x.clave.split(":")[1], referencia: nota,
      });
    } else {
      const meta = d.metas.find((m) => m.id === x.clave.split(":")[1])!;
      const destino = meta.cuentaId ?? (await cuentasParaSalida(tx)).efectivo.find((c) => c.id !== d.origenId && /ahorro/i.test(c.nombre))?.id;
      if (!destino) throw new ErrorContable(`La meta «${meta.nombre}» no tiene cuenta de ahorro. Ponle una en Ahorro y metas.`);
      salida = await registrarSalida(tx, empresaId, usuarioId, {
        tipo: "ahorro", fecha: d.fecha, origenId: d.origenId, destinoId: destino, monto: l.monto, metaId: meta.id, referencia: nota,
      });
    }
    const [s] = await tx<{ asiento_id: string }[]>`SELECT asiento_id FROM salidas WHERE id = ${salida.id}`;
    asientos.push(s.asiento_id);
  }
  if (d.archivo) await adjuntar(tx, empresaId, usuarioId, "asiento", asientos, d.archivo);
  return { pagos: d.lineas.length, total };
}

export type NuevaDeuda = Omit<FacturaRapida, "pago" | "vence" | "pendienteId"> & {
  categoria: string; cuotas: { fecha: string; monto: bigint }[];
};

// Con NCF es una compra (va al 606) con su calendario; sin NCF, un gasto pendiente por cada cuota.
export async function registrarDeuda(tx: Tx, empresaId: string, usuarioId: string, d: NuevaDeuda): Promise<{ ncf: string | null; cuotas: number }> {
  if (!d.cuotas.length) throw new ErrorContable("Pon al menos una fecha de pago.");
  if (d.cuotas.length > 120) throw new ErrorContable("Son demasiadas cuotas: hasta 120.");
  if (d.cuotas.some((c) => c.monto <= 0n)) throw new ErrorContable("Todas las cuotas llevan monto.");
  const suma = d.cuotas.reduce((a, c) => a + c.monto, 0n);
  if (suma !== d.total) throw new ErrorContable(`Las cuotas suman ${verMonto(suma)} y el total es ${verMonto(d.total)}.`);
  const cuotas = [...d.cuotas].sort((a, b) => a.fecha.localeCompare(b.fecha));
  const n = cuotas.length;
  if (d.ncf.trim()) {
    const r = await registrarFacturaRapida(tx, empresaId, usuarioId, { ...d, pago: null, vence: cuotas[n - 1].fecha, pendienteId: null });
    // También con una sola cuota: así «Por pagar» usa la fecha elegida.
    for (const c of cuotas) await tx`INSERT INTO cuotas_compra (empresa_id, compra_id, fecha, monto) VALUES (${empresaId}, ${r.compraId}, ${c.fecha}, ${deCentavos(c.monto)})`;
    return { ncf: r.ncf, cuotas: n };
  }
  let nombre = d.nombre.trim();
  if (d.proveedorId) {
    const [p] = await tx<{ nombre: string }[]>`SELECT nombre FROM proveedores WHERE id = ${d.proveedorId}`;
    if (!p) throw new ErrorContable("El proveedor no existe.");
    nombre = p.nombre;
  }
  const descripcion = [nombre, d.concepto.trim()].filter(Boolean).join(": ").slice(0, 300);
  if (!descripcion) throw new ErrorContable("Escribe a quién se le debe o por qué.");
  const grupo = n > 1 ? randomUUID() : null;
  for (const [i, c] of cuotas.entries()) {
    const id = await agregarPendiente(tx, empresaId, usuarioId, { tipo: "oficina", fecha: c.fecha, categoria: d.categoria, descripcion, monto: c.monto, cuentaId: d.cuentaId });
    if (grupo) await tx`UPDATE gastos_pendientes SET grupo = ${grupo}, cuota = ${i + 1}, cuotas = ${n} WHERE id = ${id}`;
  }
  return { ncf: null, cuotas: n };
}
