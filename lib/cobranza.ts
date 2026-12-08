import { pendientesAl } from "./cxc.ts";
import type { Tx } from "./db.ts";
import { esPeriodo, periodoDe } from "./igualas.ts";
import { aCentavos } from "./montos.ts";

// Reconstrucción, entrega 2b: la lista de cobros, las notas de cobro con su fecha de seguimiento y el historial de pago de cada cliente.
// Todo corre dentro de la empresa que factura (Empire) y es interno: no sale en el reporte ni en la aplicación del cliente.

export class ErrorCobranza extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

export const SITUACIONES = { suspendido: "Suspendido", pendiente: "Pendiente", promesa: "Con promesa de pago", al_dia: "Al día" } as const;
export type Situacion = keyof typeof SITUACIONES;
export const ESTADOS_PROMESA = { vigente: "Por cumplir", cumplida: "Cumplida", incumplida: "Incumplida", cambiada: "Se cambió antes" } as const;
export type EstadoPromesa = keyof typeof ESTADOS_PROMESA;
// Los mensajes de WhatsApp con los que se cobra (enviar la factura o confirmar el pago no es cobrar).
const MENSAJES_DE_COBRO = ["cobro_iguala", "pago_atrasado"];

export type DatosNota = { nota: string; seguimiento: string | null; promesa: boolean };

export function leerNota(fd: FormData, hoy: string): DatosNota | string {
  const nota = String(fd.get("nota") ?? "").trim();
  if (!nota) return "Escribe lo que dijo el cliente.";
  if (nota.length > 2000) return "La nota puede tener hasta 2,000 letras.";
  const seguimiento = String(fd.get("seguimiento") ?? "").trim() || null;
  if (seguimiento && !/^\d{4}-\d{2}-\d{2}$/.test(seguimiento)) return "La fecha de seguimiento no es válida.";
  if (seguimiento && seguimiento < hoy) return "La fecha de seguimiento no puede ser un día que ya pasó.";
  const promesa = fd.get("promesa") === "1";
  if (promesa && !seguimiento) return "Si prometió pagar, pon la fecha en que dijo que paga.";
  return { nota, seguimiento, promesa };
}

export type Nota = {
  id: string; cliente_id: string; fecha: string; nota: string; seguimiento: string | null; promesa: boolean; hecha: boolean; creado: Date; autor: string | null;
};
// Un pago del cliente: la fecha del dinero y cuándo se registró en el sistema.
export type Pago = { cliente_id: string; fecha: string; registrado: Date; monto: bigint; detalle: string };

// Cumplida: después de la nota se registró un pago con fecha hasta el día prometido. Cambiada: antes de ese día se anotó otra cosa.
// Incumplida: pasó el día sin pago.
export function estadoPromesa(
  p: { fecha: string; seguimiento: string; creado: Date }, pagos: { fecha: string; registrado: Date }[], notasDespues: { fecha: string }[], hoy: string,
): EstadoPromesa {
  if (pagos.some((x) => x.registrado >= p.creado && x.fecha >= p.fecha && x.fecha <= p.seguimiento)) return "cumplida";
  if (notasDespues.some((n) => n.fecha < p.seguimiento)) return "cambiada";
  return p.seguimiento < hoy ? "incumplida" : "vigente";
}

// Un seguimiento sigue pendiente hasta que se anota algo nuevo, o hasta que el cliente paga todo lo que debía.
export function sigueAbierto(n: Pick<Nota, "seguimiento" | "hecha" | "creado">, saldo: bigint, pagos: { registrado: Date }[]): boolean {
  return !!n.seguimiento && !n.hecha && !(saldo === 0n && pagos.some((p) => p.registrado >= n.creado));
}

const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
// Cuántos días tarda en pagar, en promedio, contados desde la fecha de la factura.
export function promedioDias(pagadas: { fecha: string; pagada: string }[]): number | null {
  if (!pagadas.length) return null;
  return Math.round(pagadas.reduce((s, f) => s + Math.max(0, diasEntre(f.fecha, f.pagada)), 0) / pagadas.length);
}

const notasDe = (tx: Tx, clienteId: string | null) => tx<Nota[]>`
  SELECT n.id, n.cliente_id, to_char(n.fecha, 'YYYY-MM-DD') AS fecha, n.nota, to_char(n.seguimiento, 'YYYY-MM-DD') AS seguimiento, n.promesa,
         n.hecha_en IS NOT NULL AS hecha, n.creado, u.nombre AS autor
    FROM notas_cobro n LEFT JOIN usuarios u ON u.id = n.creado_por
   WHERE n.empresa_id = empresa_actual() AND (${clienteId}::uuid IS NULL OR n.cliente_id = ${clienteId}::uuid)
   ORDER BY n.creado, n.id`;

// Cobros de facturas (en pesos, a la tasa de cada factura) y cargos de impuestos ya cobrados.
async function pagosDe(tx: Tx, clienteId: string | null): Promise<Pago[]> {
  const filas = await tx<(Omit<Pago, "monto"> & { monto: string })[]>`
    SELECT co.cliente_id, to_char(co.fecha, 'YYYY-MM-DD') AS fecha, co.creado AS registrado, sum(round(a.monto * f.tasa, 2))::text AS monto,
           'Recibo ' || co.numero || ' · ' || string_agg(f.ncf, ', ' ORDER BY f.ncf) AS detalle
      FROM cobros co JOIN aplicaciones_cobro a ON a.cobro_id = co.id JOIN facturas f ON f.id = a.factura_id
     WHERE co.empresa_id = empresa_actual() AND NOT co.anulado AND (${clienteId}::uuid IS NULL OR co.cliente_id = ${clienteId}::uuid)
     GROUP BY co.id
    UNION ALL
    SELECT g.cliente_id, to_char(g.cobrado_en, 'YYYY-MM-DD'), (g.cobrado_en + 1)::timestamptz, g.monto::text, 'Impuesto adelantado · ' || g.concepto
      FROM cargos_cliente g
     WHERE g.empresa_id = empresa_actual() AND g.estado = 'cobrado' AND (${clienteId}::uuid IS NULL OR g.cliente_id = ${clienteId}::uuid)
     ORDER BY 2, 3`;
  return filas.map((p) => ({ ...p, monto: aCentavos(p.monto) }));
}

export type Deuda = { saldo: bigint; diasAtraso: number; meses: { periodo: string; saldo: bigint }[] };
const SIN_DEUDA: Deuda = { saldo: 0n, diasAtraso: 0, meses: [] };

// Lo que debe cada cliente, repartido por el mes de cada factura (el de la iguala, si lo es) y de cada impuesto adelantado.
async function deudas(tx: Tx, hoy: string, clienteId?: string): Promise<Map<string, Deuda>> {
  const pendientes = await pendientesAl(tx, hoy, clienteId);
  const periodos = new Map(pendientes.length ? (await tx<{ id: string; periodo: string | null }[]>`
    SELECT id, periodo FROM facturas WHERE id = ANY (${pendientes.map((f) => f.id)}::uuid[])`).map((f) => [f.id, f.periodo]) : []);
  const cargos = await tx<{ cliente_id: string; fecha: string; monto: string }[]>`
    SELECT cliente_id, to_char(fecha, 'YYYY-MM-DD') AS fecha, monto::text FROM cargos_cliente
     WHERE empresa_id = empresa_actual() AND estado = 'pendiente' AND (${clienteId ?? null}::uuid IS NULL OR cliente_id = ${clienteId ?? null}::uuid)`;
  const por = new Map<string, { saldo: bigint; diasAtraso: number; meses: Map<string, bigint> }>();
  const sumar = (cliente: string, periodo: string, saldo: bigint, dias: number) => {
    const d = por.get(cliente) ?? { saldo: 0n, diasAtraso: 0, meses: new Map<string, bigint>() };
    d.saldo += saldo;
    d.diasAtraso = Math.max(d.diasAtraso, dias);
    d.meses.set(periodo, (d.meses.get(periodo) ?? 0n) + saldo);
    por.set(cliente, d);
  };
  for (const f of pendientes) {
    const periodo = periodos.get(f.id); // las recurrentes guardan ahí una fecha: para ellas vale el mes de la factura
    sumar(f.cliente_id, periodo && esPeriodo(periodo) ? periodo : periodoDe(f.fecha), f.saldoPesos, f.dias);
  }
  for (const c of cargos) sumar(c.cliente_id, periodoDe(c.fecha), aCentavos(c.monto), 0);
  return new Map([...por].map(([k, d]) => [k, { saldo: d.saldo, diasAtraso: d.diasAtraso, meses: [...d.meses].sort().map(([periodo, saldo]) => ({ periodo, saldo })) }]));
}

export type FilaCobro = Deuda & {
  clienteId: string; cliente: string; empresaVinculada: string | null; inactivo: boolean; situacion: Situacion;
  pagado: bigint; ultimoPago: string | null; ultimaNota: Nota | null; seguimiento: Nota | null; paraHoy: boolean;
};

const porCliente = <T extends { cliente_id: string }>(filas: T[]) => {
  const m = new Map<string, T[]>();
  for (const f of filas) m.set(f.cliente_id, [...(m.get(f.cliente_id) ?? []), f]);
  return m;
};

// Todos los clientes que se cobran: los que deben, los que ya se facturaron o tienen notas y los activos de la firma. Primero a quién toca
// llamar hoy, después quien debe desde hace más tiempo.
export async function listaDeCobros(tx: Tx, hoy: string, clienteId?: string): Promise<FilaCobro[]> {
  const solo = clienteId ?? null;
  const clientes = await tx<{ id: string; nombre: string; vinculada: string | null; inactivo: boolean; facturado: boolean; suspendido: boolean }[]>`
    SELECT c.id, c.nombre, c.empresa_vinculada_id AS vinculada, (NOT c.activo OR cliente_inactivo_en_firma(c.id)) AS inactivo,
           EXISTS (SELECT 1 FROM suspensiones z WHERE z.cliente_id = c.id AND z.levantada IS NULL) AS suspendido,
           EXISTS (SELECT 1 FROM facturas f WHERE f.cliente_id = c.id AND f.estado = 'emitida' AND NOT f.anulada) AS facturado
      FROM clientes c WHERE c.empresa_id = empresa_actual() AND (${solo}::uuid IS NULL OR c.id = ${solo}::uuid)`;
  const debe = await deudas(tx, hoy, clienteId);
  const notas = porCliente(await notasDe(tx, solo));
  const pagos = porCliente(await pagosDe(tx, solo));
  const filas: FilaCobro[] = [];
  for (const c of clientes) {
    const d = debe.get(c.id) ?? SIN_DEUDA;
    const suyas = notas.get(c.id) ?? [];
    const suyos = pagos.get(c.id) ?? [];
    if (!solo && d.saldo === 0n && !c.suspendido && !suyas.length && !c.facturado && !(c.vinculada && !c.inactivo)) continue;
    const seguimiento = [...suyas].reverse().find((n) => sigueAbierto(n, d.saldo, suyos)) ?? null;
    const prometido = !!seguimiento?.promesa && seguimiento.seguimiento! >= hoy;
    filas.push({
      ...d, clienteId: c.id, cliente: c.nombre, empresaVinculada: c.vinculada, inactivo: c.inactivo,
      situacion: c.suspendido ? "suspendido" : d.saldo === 0n ? "al_dia" : prometido ? "promesa" : "pendiente",
      pagado: suyos.reduce((s, p) => s + p.monto, 0n), ultimoPago: suyos.at(-1)?.fecha ?? null,
      ultimaNota: suyas.at(-1) ?? null, seguimiento, paraHoy: !!seguimiento && seguimiento.seguimiento! <= hoy,
    });
  }
  const orden = { suspendido: 0, pendiente: 1, promesa: 2, al_dia: 3 };
  return filas.sort((a, b) => Number(b.paraHoy) - Number(a.paraHoy) || orden[a.situacion] - orden[b.situacion]
    || b.diasAtraso - a.diasAtraso || a.cliente.localeCompare(b.cliente));
}

// Anotar lo que dijo el cliente. El seguimiento que estaba pendiente queda hecho; si hay fecha nueva, ese es el que sigue.
export async function anotarCobro(tx: Tx, d: { empresaId: string; usuarioId: string; clienteId: string; hoy: string } & DatosNota): Promise<string> {
  const [c] = await tx`SELECT 1 FROM clientes WHERE id = ${d.clienteId} AND empresa_id = ${d.empresaId}`;
  if (!c) throw new ErrorCobranza("Ese cliente no está en la facturación.");
  await tx`UPDATE notas_cobro SET hecha_en = now(), hecha_por = ${d.usuarioId}
            WHERE empresa_id = ${d.empresaId} AND cliente_id = ${d.clienteId} AND seguimiento IS NOT NULL AND hecha_en IS NULL`;
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO notas_cobro (empresa_id, cliente_id, fecha, nota, seguimiento, promesa, creado_por)
    VALUES (${d.empresaId}, ${d.clienteId}, ${d.hoy}, ${d.nota}, ${d.seguimiento}, ${d.promesa}, ${d.usuarioId}) RETURNING id`;
  return id;
}

export type Seguimiento = {
  id: string; clienteId: string; cliente: string; empresaVinculada: string | null; nota: string; fecha: string; promesa: boolean; abierto: boolean; creadoPor: string;
};

// Seguimientos con fecha entre `desde` y `hasta`; los pendientes de antes de `desde` también salen, para que no se pierdan.
export async function seguimientos(tx: Tx, hoy: string, desde: string, hasta: string): Promise<Seguimiento[]> {
  const notas = await tx<(Nota & { cliente: string; vinculada: string | null; creado_por: string })[]>`
    SELECT n.id, n.cliente_id, n.nota, to_char(n.seguimiento, 'YYYY-MM-DD') AS seguimiento, n.promesa, n.hecha_en IS NOT NULL AS hecha, n.creado,
           c.nombre AS cliente, c.empresa_vinculada_id AS vinculada, n.creado_por
      FROM notas_cobro n JOIN clientes c ON c.id = n.cliente_id
     WHERE n.empresa_id = empresa_actual() AND n.seguimiento <= ${hasta} AND (n.seguimiento >= ${desde} OR n.hecha_en IS NULL)
     ORDER BY n.seguimiento, c.nombre`;
  if (!notas.length) return [];
  const debe = await deudas(tx, hoy);
  const pagos = porCliente(await pagosDe(tx, null));
  return notas
    .map((n) => ({
      id: n.id, clienteId: n.cliente_id, cliente: n.cliente, empresaVinculada: n.vinculada, nota: n.nota, fecha: n.seguimiento!, promesa: n.promesa, creadoPor: n.creado_por,
      abierto: sigueAbierto(n, debe.get(n.cliente_id)?.saldo ?? 0n, pagos.get(n.cliente_id) ?? []),
    }))
    .filter((s) => s.abierto || s.fecha >= desde);
}

export type FacturaHistorial = { id: string; ncf: string; fecha: string; total: bigint; saldo: bigint; pagada: string | null; dias: number | null; veces: number };
export type Movimiento = { fecha: string; momento: Date; tipo: "nota" | "mensaje" | "pago"; texto: string; autor: string | null; seguimiento: string | null; promesa: EstadoPromesa | null; monto: bigint | null };
export type Historial = {
  facturas: FacturaHistorial[]; movimientos: Movimiento[]; promedio: number | null;
  promesas: { cumplidas: number; incumplidas: number; vigentes: number };
};

// Cómo paga un cliente: cuántos días tarda, cuántas veces se le cobró cada factura (días distintos con una nota o un mensaje de cobro
// mientras estaba pendiente), cuántas promesas incumplió y todo lo que ha pasado, de lo más nuevo a lo más viejo.
export async function historialDePago(tx: Tx, clienteId: string, hoy: string): Promise<Historial> {
  const notas = await notasDe(tx, clienteId);
  const pagos = await pagosDe(tx, clienteId);
  const facturas = await tx<{ id: string; ncf: string; fecha: string; total: string; saldo: string; ultimo: string | null }[]>`
    SELECT f.id, f.ncf, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, round(f.total * f.tasa, 2)::text AS total,
           round(COALESCE(s.saldo, 0) * f.tasa, 2)::text AS saldo,
           (SELECT to_char(max(co.fecha), 'YYYY-MM-DD') FROM aplicaciones_cobro a JOIN cobros co ON co.id = a.cobro_id
             WHERE a.factura_id = f.id AND NOT co.anulado) AS ultimo
      FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id
     WHERE f.empresa_id = empresa_actual() AND f.cliente_id = ${clienteId} AND f.estado = 'emitida' AND NOT f.anulada
       AND f.tipo_ncf NOT IN ('B04', 'E34')
     ORDER BY f.fecha DESC, f.ncf DESC`;
  const mensajes = await tx<{ factura: string; fecha: string; momento: Date; nombre: string; ncf: string; autor: string | null }[]>`
    SELECT m.ref_id AS factura, to_char(m.enviado_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha, m.enviado_en AS momento,
           m.nombre, f.ncf, u.nombre AS autor
      FROM mensajes_enviados m JOIN facturas f ON f.id = m.ref_id LEFT JOIN usuarios u ON u.id = m.enviado_por
     WHERE m.empresa_id = empresa_actual() AND m.ref_tipo = 'factura' AND m.clave = ANY (${MENSAJES_DE_COBRO}) AND f.cliente_id = ${clienteId}`;

  const lista: FacturaHistorial[] = facturas.map((f) => {
    const saldo = aCentavos(f.saldo);
    const pagada = saldo <= 0n ? f.ultimo : null; // saldada solo con nota de crédito: no hubo pago
    const fin = pagada ?? hoy;
    const dias = [...notas.map((n) => n.fecha), ...mensajes.filter((m) => m.factura === f.id).map((m) => m.fecha)];
    return {
      id: f.id, ncf: f.ncf, fecha: f.fecha, total: aCentavos(f.total), saldo, pagada,
      dias: pagada ? Math.max(0, diasEntre(f.fecha, pagada)) : null, veces: new Set(dias.filter((d) => d >= f.fecha && d <= fin)).size,
    };
  });

  const promesas = { cumplidas: 0, incumplidas: 0, vigentes: 0 };
  const movimientos: Movimiento[] = notas.map((n, i) => {
    const estado = n.promesa ? estadoPromesa({ fecha: n.fecha, seguimiento: n.seguimiento!, creado: n.creado }, pagos, notas.slice(i + 1), hoy) : null;
    if (estado === "cumplida") promesas.cumplidas++;
    if (estado === "incumplida") promesas.incumplidas++;
    if (estado === "vigente") promesas.vigentes++;
    return { fecha: n.fecha, momento: n.creado, tipo: "nota", texto: n.nota, autor: n.autor, seguimiento: n.seguimiento, promesa: estado, monto: null };
  });
  for (const m of mensajes) movimientos.push({ fecha: m.fecha, momento: m.momento, tipo: "mensaje", texto: `${m.nombre} · ${m.ncf}`, autor: m.autor, seguimiento: null, promesa: null, monto: null });
  for (const p of pagos) movimientos.push({ fecha: p.fecha, momento: p.registrado, tipo: "pago", texto: p.detalle, autor: null, seguimiento: null, promesa: null, monto: p.monto });
  movimientos.sort((a, b) => b.fecha.localeCompare(a.fecha) || b.momento.getTime() - a.momento.getTime());

  return {
    facturas: lista, movimientos, promesas,
    promedio: promedioDias(lista.flatMap((f) => (f.pagada ? [{ fecha: f.fecha, pagada: f.pagada }] : []))),
  };
}
