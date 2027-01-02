import { db, conEmpresa, type Tx } from "./db.ts";
import { nombreSeguro } from "./documentos.ts";
import { porQueNo, turnos, type Ocupada } from "./horario-citas.ts";
import { horarioDe } from "./mi-agenda.ts";
import { aCentavos, deCentavos, verMonto } from "./montos.ts";
import { pendientesAl } from "./cxc.ts";
import { registrarPagoConVoucher, revisarVoucher, type Voucher } from "./pago-voucher.ts";
import { ponerEnlaceFirma } from "./firma-digital.ts";

// Fase 3, entrega 18b: lo que el cliente hace desde su aplicación además de lo que ya tenía: pedir una cita en los espacios libres,
// firmar lo que le mandaron, ver sus facturas con Empire y avisar que pagó.

export class ErrorPortal extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}
const mal = (m: string) => new ErrorPortal(m);

// ───── Citas ─────

export const DURACION_CITA = 60;
export const DIAS_PARA_PEDIR = 30;
export const MAX_CITAS_PEDIDAS = 2;
export const MODALIDADES_CLIENTE: Record<string, string> = { presencial: "En la oficina", virtual: "Virtual", llamada: "Por teléfono" };

const sumarDias = (fecha: string, n: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

export type DiaLibre = { fecha: string; horas: string[] };

// Los días con espacio desde mañana. Solo salen las horas: el cliente no ve las citas de los demás.
export async function espaciosLibres(firmaId: string, hoy: string): Promise<DiaLibre[]> {
  const h = await horarioDe(firmaId);
  if (!h.persona) return [];
  const desde = sumarDias(hoy, 1), hasta = sumarDias(hoy, DIAS_PARA_PEDIR);
  const citas = await db()<(Ocupada & { fecha: string })[]>`
    SELECT to_char(c.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.hora, 'HH24:MI') AS hora, c.duracion_min AS duracion FROM citas c JOIN empresas e ON e.id = c.empresa_id
     WHERE e.firma_id = ${firmaId} AND c.fecha BETWEEN ${desde}::date AND ${hasta}::date AND c.estado = 'programada' AND ${h.persona.id}::uuid = ANY (c.asistentes)`;
  const dias: DiaLibre[] = [];
  for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
    const horas = turnos(h.dias, f, DURACION_CITA, citas.filter((c) => c.fecha === f), h.bloqueos);
    if (horas.length) dias.push({ fecha: f, horas });
  }
  return dias;
}

export async function pedirCita(d: {
  firmaId: string; empresaId: string; usuarioId: string; nombre: string; hoy: string; fecha: string; hora: string; modalidad: string; motivo: string; telefono: string | null;
}): Promise<void> {
  const motivo = d.motivo.trim().slice(0, 300);
  if (!motivo) throw mal("Escribe para qué es la cita.");
  if (!(d.modalidad in MODALIDADES_CLIENTE)) throw mal("Elige cómo quieres la cita.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) || !/^\d{2}:\d{2}$/.test(d.hora) || d.fecha <= d.hoy || d.fecha > sumarDias(d.hoy, DIAS_PARA_PEDIR)) throw mal("Elige una hora de la lista.");
  const h = await horarioDe(d.firmaId);
  const persona = h.persona;
  if (!persona) throw mal("Todavía no se pueden pedir citas desde aquí. Escríbele a la firma.");
  await db().begin(async (tx) => {
    // Dos clientes no pueden quedarse con la misma hora: se hace uno a la vez.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`cita:${d.firmaId}`}))`;
    const ocupadas = await tx<Ocupada[]>`
      SELECT to_char(c.hora, 'HH24:MI') AS hora, c.duracion_min AS duracion FROM citas c JOIN empresas e ON e.id = c.empresa_id
       WHERE e.firma_id = ${d.firmaId} AND c.fecha = ${d.fecha} AND c.estado = 'programada' AND ${persona.id}::uuid = ANY (c.asistentes)`;
    const no = porQueNo(h.dias, d.fecha, d.hora, DURACION_CITA, ocupadas, h.bloqueos);
    if (no || !turnos(h.dias, d.fecha, DURACION_CITA, ocupadas, h.bloqueos).includes(d.hora)) throw mal("Esa hora ya no está libre. Elige otra.");
    await tx`SELECT set_config('app.empresa_id', ${d.empresaId}, true), set_config('app.usuario_id', ${d.usuarioId}, true)`;
    await tx`SET LOCAL ROLE contable_app`;
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM citas WHERE pedida_por_cliente AND estado = 'programada' AND fecha >= ${d.hoy}::date`;
    if (n >= MAX_CITAS_PEDIDAS) throw mal(`Ya tienes ${n} citas pedidas. Cancela una si quieres otra fecha.`);
    await tx`
      INSERT INTO citas (empresa_id, titulo, fecha, hora, duracion_min, modalidad, asistentes, notas, contacto_nombre, contacto_telefono, creado_por, pedida_por_cliente)
      VALUES (${d.empresaId}, ${`Pedida por el cliente: ${motivo}`.slice(0, 200)}, ${d.fecha}, ${d.hora}, ${DURACION_CITA}, ${d.modalidad}, ${[persona.id]}::uuid[],
              ${motivo}, ${d.nombre.slice(0, 120)}, ${d.telefono?.trim().slice(0, 40) || null}, ${d.usuarioId}, true)`;
  });
}

export type MiCita = { id: string; fecha: string; hora: string; modalidad: string; lugar: string | null; motivo: string | null; pedida: boolean };

// Las que vienen. De las que anotó la firma no se muestra el título ni las notas (son internas).
export const misCitas = (tx: Tx, hoy: string) => tx<MiCita[]>`
  SELECT id, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora, 'HH24:MI') AS hora, modalidad, lugar,
         CASE WHEN pedida_por_cliente THEN notas END AS motivo, pedida_por_cliente AS pedida
    FROM citas WHERE estado = 'programada' AND fecha >= ${hoy}::date ORDER BY fecha, hora`;

export async function cancelarMiCita(empresaId: string, citaId: string, hoy: string): Promise<void> {
  const c = await conEmpresa(empresaId, async (tx) => (await tx<{ fecha: string; hora: string; asistentes: string[]; creado_por: string }[]>`
    UPDATE citas SET estado = 'cancelada', motivo_cancelacion = 'Cancelada por el cliente', modificado = now()
     WHERE id = ${citaId} AND pedida_por_cliente AND estado = 'programada' AND fecha >= ${hoy}::date
    RETURNING to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora, 'HH24:MI') AS hora, asistentes::text[] AS asistentes, creado_por`)[0]);
  if (!c) throw mal("Esa cita ya no se puede cancelar desde aquí.");
  await db()`
    SELECT poner_aviso(e.firma_id, a, ${c.creado_por}::uuid, 'Un cliente canceló su cita', e.nombre || ${` · ${c.fecha.split("-").reverse().join("/")} ${c.hora}`},
                       '/firma/' || e.firma_id || '/mi-agenda?dia=' || ${c.fecha}::text)
      FROM empresas e, unnest(${c.asistentes}::uuid[]) a WHERE e.id = ${empresaId}`;
}

// ───── Firmas ─────

export type PorFirmar = { id: string; titulo: string; vence: string };
export type Firmado = { id: string; titulo: string; fecha: string; firmante: string | null };

// Solo lo que la firma ya le envió y sigue vigente.
export const porFirmar = (tx: Tx) => tx<PorFirmar[]>`
  SELECT id, titulo, to_char(vence AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS vence FROM solicitudes_firma
   WHERE estado IN ('pendiente', 'vista') AND token_hash IS NOT NULL AND vence > now() ORDER BY creado DESC`;

export const firmados = (tx: Tx) => tx<Firmado[]>`
  SELECT id, titulo, to_char(firmado_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha, firmante_nombre AS firmante
    FROM solicitudes_firma WHERE estado = 'firmada' ORDER BY firmado_en DESC LIMIT 24`;

// Abre la misma página de firma que llega por WhatsApp, sin alargar el plazo. El enlace anterior deja de servir.
export async function abrirParaFirmar(tx: Tx, d: { empresaId: string; solicitudId: string; usuarioId: string; token: string }) {
  const [s] = await tx<{ vence: Date }[]>`
    SELECT vence FROM solicitudes_firma WHERE id = ${d.solicitudId} AND estado IN ('pendiente', 'vista') AND token_hash IS NOT NULL AND vence > now() FOR UPDATE`;
  if (!s) throw mal("Ese documento ya no se puede firmar. Pídele a la firma que te lo envíe de nuevo.");
  await ponerEnlaceFirma(tx, d);
  await tx`UPDATE solicitudes_firma SET vence = ${s.vence} WHERE id = ${d.solicitudId}`;
}

// ───── Facturas y pagos ─────

export type Enlazado = { propia: string; clienteId: string };

// Dónde se le factura a esta empresa: la empresa que factura y su registro de cliente ahí.
export async function clienteEnEmpire(empresaId: string): Promise<Enlazado | null> {
  const [f] = await db()<{ propia: string | null }[]>`SELECT fi.empresa_propia_id AS propia FROM empresas e JOIN firmas fi ON fi.id = e.firma_id WHERE e.id = ${empresaId}`;
  if (!f?.propia || f.propia === empresaId) return null;
  const propia = f.propia;
  const c = await conEmpresa(propia, async (tx) => (await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_id = ${propia} AND empresa_vinculada_id = ${empresaId}`)[0]);
  return c ? { propia, clienteId: c.id } : null;
}

export type MiFactura = { id: string; ncf: string; fecha: string; total: string; saldo: string; detalle: string };
export type MiAviso = { id: string; monto: string; fecha: string; estado: string; motivo: string | null };

// Corre en conEmpresa de la empresa que factura. Siempre filtrado por el cliente.
export const misFacturas = (tx: Tx, e: Enlazado) => tx<MiFactura[]>`
  SELECT f.id, f.ncf, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.total::text, COALESCE(s.saldo, 0)::text AS saldo,
         COALESCE((SELECT string_agg(l.descripcion, ' · ' ORDER BY l.orden) FROM lineas_factura l WHERE l.factura_id = f.id), '') AS detalle
    FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id
   WHERE f.empresa_id = ${e.propia} AND f.cliente_id = ${e.clienteId} AND f.estado = 'emitida' AND NOT f.anulada AND f.tipo_ncf NOT IN ('B04', 'E34')
   ORDER BY (COALESCE(s.saldo, 0) > 0) DESC, f.fecha DESC LIMIT 60`;

export const misAvisosDePago = (tx: Tx, e: Enlazado) => tx<MiAviso[]>`
  SELECT id, monto::text, fecha::text, estado, motivo FROM pagos_avisados WHERE empresa_id = ${e.propia} AND cliente_id = ${e.clienteId} ORDER BY creado DESC LIMIT 12`;

export async function avisarPago(tx: Tx, e: Enlazado, d: { usuarioId: string; hoy: string; monto: bigint; fecha: string; referencia: string | null; voucher: Voucher | null }) {
  const tipo = revisarVoucher(d.voucher);
  if (d.monto <= 0n) throw mal("Escribe cuánto pagaste.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha) || d.fecha > d.hoy) throw mal("Revisa la fecha del pago.");
  const debe = (await pendientesAl(tx, "9999-12-31", e.clienteId)).filter((f) => f.moneda === "DOP").reduce((s, f) => s + f.saldo, 0n);
  if (d.monto > debe) throw mal(debe > 0n ? `Lo pendiente son RD$${verMonto(deCentavos(debe))}. Si pagaste de más, escríbele a la firma.` : "No tienes facturas pendientes.");
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM pagos_avisados WHERE cliente_id = ${e.clienteId} AND estado = 'pendiente'`;
  if (n >= 3) throw mal("Ya tienes comprobantes en revisión. Espera a que los confirmemos.");
  const v = d.voucher!;
  await tx`
    INSERT INTO pagos_avisados (empresa_id, cliente_id, monto, fecha, referencia, archivo, archivo_nombre, archivo_tipo, avisado_por)
    VALUES (${e.propia}, ${e.clienteId}, ${deCentavos(d.monto)}, ${d.fecha}, ${d.referencia?.trim().slice(0, 60) || null}, ${Buffer.from(v.bytes)},
            ${nombreSeguro(v.nombre)}, ${tipo}, ${d.usuarioId})`;
}

// ───── Del lado de la firma ─────

export type PagoPorConfirmar = { id: string; cliente: string; cliente_id: string; monto: string; fecha: string; referencia: string | null };

export const pagosPorConfirmar = (tx: Tx) => tx<PagoPorConfirmar[]>`
  SELECT a.id, c.nombre AS cliente, a.cliente_id, a.monto::text, a.fecha::text, a.referencia
    FROM pagos_avisados a JOIN clientes c ON c.id = a.cliente_id WHERE a.estado = 'pendiente' ORDER BY a.creado`;

// Registra el cobro (empezando por la factura más vieja) con el comprobante del cliente, o solo cierra el aviso.
export async function resolverPagoAvisado(tx: Tx, d: {
  empresaId: string; usuarioId: string; avisoId: string; que: "registrar" | "ya_registrado" | "rechazar"; forma?: string; cuentaId?: string | null; motivo?: string | null;
}): Promise<{ numero: number | null }> {
  const motivo = d.motivo?.trim().slice(0, 300) || null;
  if (d.que === "rechazar" && !motivo) throw mal("Escribe por qué no se puede confirmar: el cliente lo verá.");
  const [a] = await tx<{ cliente_id: string; monto: string; fecha: string; referencia: string | null; archivo: Buffer; archivo_nombre: string }[]>`
    UPDATE pagos_avisados SET estado = ${d.que === "rechazar" ? "rechazado" : "confirmado"}, motivo = ${d.que === "rechazar" ? motivo : null},
           resuelto_por = ${d.usuarioId}, resuelto_en = now()
     WHERE id = ${d.avisoId} AND estado = 'pendiente'
    RETURNING cliente_id, monto::text, fecha::text, referencia, archivo, archivo_nombre`;
  if (!a) throw mal("Ese aviso ya se resolvió.");
  if (d.que !== "registrar") return { numero: null };
  const pendientes = (await pendientesAl(tx, "9999-12-31", a.cliente_id)).filter((f) => f.moneda === "DOP");
  const bytes = new Uint8Array(a.archivo);
  const r = await registrarPagoConVoucher(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId: a.cliente_id, facturaIds: pendientes.map((f) => f.id), fecha: a.fecha, forma: d.forma!,
    recibido: aCentavos(a.monto), retenciones: [], cuentaDestinoId: d.cuentaId ?? null, referencia: a.referencia, voucher: { nombre: a.archivo_nombre, bytes },
  });
  return { numero: r.numero };
}

export async function comprobanteAvisado(tx: Tx, id: string): Promise<{ nombre: string; tipo: string; bytes: Uint8Array } | null> {
  const [a] = await tx<{ archivo_nombre: string; archivo_tipo: string; archivo: Buffer }[]>`SELECT archivo_nombre, archivo_tipo, archivo FROM pagos_avisados WHERE id = ${id}`;
  return a ? { nombre: a.archivo_nombre, tipo: a.archivo_tipo, bytes: new Uint8Array(a.archivo) } : null;
}
