import { redondearDiv } from "./calculos.ts";
import type { Tx } from "./db.ts";
import { cuentaBajo } from "./empresa-propia.ts";
import { aCentavos, deCentavos, leerMonto, verMonto } from "./montos.ts";
import { reglasDe } from "./talleres.ts";
import { emisorEcf, emitir, guardarBorradorFactura, registrarCobro, tocaEcf } from "./ventas.ts";

// Laboratorio de Imperios (fase 3, entrega 15): interesados, inscripciones y abonos. Todo corre en la empresa que factura. Cada reserva o
// abono sale con su factura y su cobro (que es el movimiento del banco y el asiento). «Reservó» e «inscrito» salen de lo pagado: no se
// ponen a mano.

export class ErrorInscripcion extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}
const mal = (m: string) => new ErrorInscripcion(m);

export const ESTADOS_INTERESADO = { nuevo: "Nuevo", contactado: "Contactado", reservo: "Reservó", inscrito: "Inscrito", no_interesado: "No interesado" } as const;
export type EstadoInteresado = keyof typeof ESTADOS_INTERESADO;
export const TONO_INTERESADO = { nuevo: "info", contactado: "espera", reservo: "aviso", inscrito: "ok", no_interesado: "neutro" } as const;
export const FORMAS_TALLER: Record<string, string> = { transferencia: "Transferencia", efectivo: "Efectivo", cheque: "Cheque", tarjeta: "Tarjeta", otro: "Otra" };
export const COMPROBANTES_TALLER: Record<string, string> = { B02: "Factura de consumo (B02)", B01: "Crédito fiscal (B01)", SC: "Sin comprobante fiscal" };

const txt = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

function documento(fd: FormData, campo: string, nombre: string): string | null {
  const v = txt(fd, campo).replace(/[-\s]/g, "");
  if (!v) return null;
  if (!/^(\d{9}|\d{11})$/.test(v)) throw mal(`${nombre} tiene 9 u 11 números.`);
  return v;
}

// ───────────── La persona ─────────────

function datosPersona(fd: FormData) {
  const nombre = txt(fd, "nombre").slice(0, 120);
  if (nombre.length < 2) throw mal("Escribe el nombre.");
  return {
    nombre, telefono: txt(fd, "telefono").slice(0, 30) || null, email: txt(fd, "email").slice(0, 160) || null,
    cedula: documento(fd, "cedula", "La cédula o el RNC"),
  };
}

// La misma persona no se repite: se reconoce por la cédula, o por el teléfono junto con el nombre.
async function contactoPara(tx: Tx, empresaId: string, p: ReturnType<typeof datosPersona>): Promise<string> {
  const [ya] = await tx<{ id: string }[]>`
    SELECT id FROM taller_contactos
     WHERE (${p.cedula}::text IS NOT NULL AND cedula = ${p.cedula})
        OR (${p.telefono}::text IS NOT NULL AND regexp_replace(telefono, '\\D', '', 'g') = regexp_replace(${p.telefono}::text, '\\D', '', 'g') AND lower(nombre) = lower(${p.nombre}))
     ORDER BY creado LIMIT 1`;
  if (ya) {
    await tx`UPDATE taller_contactos SET telefono = COALESCE(${p.telefono}, telefono), email = COALESCE(${p.email}, email), cedula = COALESCE(cedula, ${p.cedula}) WHERE id = ${ya.id}`;
    return ya.id;
  }
  const [{ id }] = await tx<{ id: string }[]>`INSERT INTO taller_contactos ${tx({ empresa_id: empresaId, ...p })} RETURNING id`;
  return id;
}

export async function guardarPersona(tx: Tx, contactoId: string, fd: FormData) {
  const p = datosPersona(fd);
  const negocio = {
    tiene_negocio: fd.get("tiene_negocio") === "on", negocio_nombre: txt(fd, "negocio_nombre").slice(0, 120) || null,
    negocio_rnc: documento(fd, "negocio_rnc", "El RNC del negocio"),
  };
  const r = await tx`UPDATE taller_contactos SET ${tx({ ...p, ...negocio })} WHERE id = ${contactoId}`;
  if (r.count === 0) throw mal("Esa persona ya no existe.");
}

// ───────────── Inscripciones ─────────────

export type Inscripcion = {
  id: string; contacto_id: string; nombre: string; telefono: string | null; email: string | null; cedula: string | null;
  taller_id: string | null; taller: string | null; edicion_id: string | null; edicion: string | null; edicion_estado: string | null; pide: string | null;
  modalidad: string | null; motivo: string | null; origen: string; precio: string; empresa_nombre: string | null; empresa_rnc: string | null;
  estado: EstadoInteresado; pagado: string; facturas: number; creado: string;
};

// Lo pagado es lo cobrado (sin recibos anulados) a las facturas vigentes de la inscripción.
export async function inscripcionesDe(tx: Tx, f: { id?: string | null; edicionId?: string | null; contactoId?: string | null } = {}): Promise<Inscripcion[]> {
  const filas = await tx<(Omit<Inscripcion, "estado"> & { guardado: "nuevo" | "contactado" | "no_interesado" })[]>`
    SELECT i.id, i.contacto_id, c.nombre, c.telefono, c.email, c.cedula, i.taller_id, t.nombre AS taller, i.edicion_id, e.nombre AS edicion,
           e.estado AS edicion_estado, i.pide, i.modalidad, i.motivo, i.origen, i.precio::text, i.empresa_nombre, i.empresa_rnc, i.estado AS guardado,
           to_char(i.creado, 'YYYY-MM-DD') AS creado,
           COALESCE((SELECT sum(a.monto) FROM taller_pagos p JOIN facturas f ON f.id = p.factura_id AND NOT f.anulada
                       JOIN aplicaciones_cobro a ON a.factura_id = f.id JOIN cobros k ON k.id = a.cobro_id AND NOT k.anulado
                      WHERE p.inscripcion_id = i.id), 0)::text AS pagado,
           (SELECT count(*)::int FROM taller_pagos p JOIN facturas f ON f.id = p.factura_id AND NOT f.anulada WHERE p.inscripcion_id = i.id) AS facturas
      FROM taller_inscripciones i
      JOIN taller_contactos c ON c.id = i.contacto_id
      LEFT JOIN talleres t ON t.id = i.taller_id
      LEFT JOIN taller_ediciones e ON e.id = i.edicion_id
     WHERE (${f.id ?? null}::uuid IS NULL OR i.id = ${f.id ?? null}::uuid)
       AND (${f.edicionId ?? null}::uuid IS NULL OR i.edicion_id = ${f.edicionId ?? null}::uuid)
       AND (${f.contactoId ?? null}::uuid IS NULL OR i.contacto_id = ${f.contactoId ?? null}::uuid)
     ORDER BY i.creado DESC, c.nombre`;
  return filas.map(({ guardado, ...r }) => {
    const pagado = aCentavos(r.pagado);
    return { ...r, estado: pagado <= 0n ? guardado : pagado >= aCentavos(r.precio) ? "inscrito" : "reservo" };
  });
}

// «+ Registrar interesado» (y el primer paso de «+ Inscribir»).
export async function registrarInteresado(tx: Tx, empresaId: string, usuarioId: string | null, fd: FormData): Promise<string> {
  const persona = datosPersona(fd);
  const tallerId = txt(fd, "taller") || null;
  const edicionId = txt(fd, "edicion") || null;
  const pide = txt(fd, "pide").slice(0, 300) || null;
  const modalidad = ["virtual", "presencial", "personalizado"].includes(txt(fd, "modalidad")) ? txt(fd, "modalidad") : null;
  const edicion = edicionId ? await edicionAbierta(tx, edicionId) : null;
  if (!edicion && !tallerId && !pide) throw mal("Elige el taller, o escribe qué taller pide.");
  const empresaNombre = txt(fd, "empresa_nombre").slice(0, 120) || null;
  const contactoId = await contactoPara(tx, empresaId, persona);
  const [repetida] = await tx<{ id: string }[]>`
    SELECT id FROM taller_inscripciones WHERE contacto_id = ${contactoId}
       AND ${edicion ? tx`edicion_id = ${edicionId}` : tx`edicion_id IS NULL AND taller_id IS NOT DISTINCT FROM ${tallerId}::uuid AND estado <> 'no_interesado'`} LIMIT 1`;
  if (repetida) throw mal(`${persona.nombre} ya está en la lista para ese taller.`);
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO taller_inscripciones ${tx({
      empresa_id: empresaId, contacto_id: contactoId, taller_id: edicion?.taller_id ?? tallerId, edicion_id: edicionId, pide,
      modalidad: modalidad ?? edicion?.modalidad ?? null, precio: edicion?.precio ?? "0.00", empresa_nombre: empresaNombre,
      empresa_rnc: empresaNombre ? documento(fd, "empresa_rnc", "El RNC de la empresa") : null, creado_por: usuarioId,
    })} RETURNING id`;
  return id;
}

type EdicionAbierta = { taller_id: string; taller: string; estado: string; cupo: number; reserva: string; precio: string; modalidad: string | null };

async function edicionAbierta(tx: Tx, id: string): Promise<EdicionAbierta> {
  const [e] = await tx<EdicionAbierta[]>`
    SELECT e.taller_id, t.nombre AS taller, e.estado, e.cupo, e.reserva::text, e.precio::text, e.modalidad
      FROM taller_ediciones e JOIN talleres t ON t.id = e.taller_id WHERE e.id = ${id} FOR UPDATE OF e`;
  if (!e) throw mal("Esa fecha del taller ya no existe.");
  if (e.estado === "cancelado") throw mal("Esa fecha está cancelada: elige otra.");
  return e;
}

// Cuántos ocupan cupo: los que ya pagaron algo.
export async function ocupados(tx: Tx, edicionId: string): Promise<number> {
  return (await inscripcionesDe(tx, { edicionId })).filter((i) => i.estado === "reservo" || i.estado === "inscrito").length;
}

async function bloquear(tx: Tx, id: string): Promise<Inscripcion> {
  await tx`SELECT 1 FROM taller_inscripciones WHERE id = ${id} FOR UPDATE`;
  const [i] = await inscripcionesDe(tx, { id });
  if (!i) throw mal("Esa inscripción ya no existe.");
  return i;
}

export async function marcarContactado(tx: Tx, id: string) {
  await tx`UPDATE taller_inscripciones SET estado = 'contactado' WHERE id = ${id} AND estado = 'nuevo'`;
}

export async function marcarNoInteresado(tx: Tx, id: string, motivo: string) {
  const i = await bloquear(tx, id);
  if (aCentavos(i.pagado) > 0n) throw mal("Ya tiene pagos: si se retira, se anulan sus recibos y facturas desde Facturación.");
  if (!motivo.trim()) throw mal("Escribe por qué no le interesa.");
  await tx`UPDATE taller_inscripciones SET estado = 'no_interesado', motivo = ${motivo.trim().slice(0, 300)} WHERE id = ${id}`;
}

export async function volverAInteresado(tx: Tx, id: string) {
  await tx`UPDATE taller_inscripciones SET estado = 'contactado', motivo = NULL WHERE id = ${id} AND estado = 'no_interesado'`;
}

export async function quitarInscripcion(tx: Tx, id: string) {
  const [p] = await tx`SELECT 1 FROM taller_pagos WHERE inscripcion_id = ${id} LIMIT 1`;
  if (p) throw mal("Tiene facturas: no se quita.");
  await tx`DELETE FROM taller_inscripciones WHERE id = ${id}`;
}

// ───────────── Reserva y abonos ─────────────

export type DatosAbono = {
  empresaId: string; usuarioId: string; inscripcionId: string; edicionId: string | null; precio: string; monto: string; fecha: string;
  forma: string; cuentaId: string; referencia: string | null; comprobante: string; aLaEmpresa: boolean;
};

export const cuentasDeBanco = (tx: Tx) => tx<{ id: string; nombre: string }[]>`
  SELECT c.id, c.nombre FROM cuentas c
   WHERE c.de_detalle AND c.activa AND (c.codigo LIKE '1101%' OR EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id))
     AND NOT EXISTS (SELECT 1 FROM cuentas_bancarias b WHERE b.cuenta_id = c.id AND b.moneda <> 'DOP')
   ORDER BY c.codigo`;

export async function hayComprobante(tx: Tx, tipo: string, fecha: string): Promise<boolean> {
  return (await tx`SELECT 1 FROM secuencias_ncf WHERE tipo = ${tipo} AND activa AND siguiente <= hasta AND vence >= ${fecha} LIMIT 1`).length > 0;
}

// A quién se le factura en Empire: la empresa, si lo pide; si no, la persona. Se busca por RNC o cédula antes de crear otro cliente.
async function clienteParaFacturar(tx: Tx, d: DatosAbono, i: Inscripcion): Promise<string> {
  const empresa = d.aLaEmpresa;
  if (empresa && !i.empresa_nombre) throw mal("Escribe primero el nombre de la empresa en la inscripción.");
  const documentoCliente = empresa ? i.empresa_rnc : i.cedula;
  const [c] = await tx<{ cliente_id: string | null }[]>`SELECT cliente_id FROM taller_contactos WHERE id = ${i.contacto_id}`;
  if (!empresa && c.cliente_id) {
    const [ya] = await tx<{ id: string; rnc: string | null }[]>`SELECT id, rnc FROM clientes WHERE id = ${c.cliente_id} AND activo`;
    if (ya) {
      if (!ya.rnc && documentoCliente) await tx`UPDATE clientes SET rnc = ${documentoCliente}, tipo_identificacion = ${documentoCliente.length === 9 ? "rnc" : "cedula"} WHERE id = ${ya.id}`;
      return ya.id;
    }
  }
  const nombre = empresa ? i.empresa_nombre! : i.nombre;
  const [existe] = documentoCliente
    ? await tx<{ id: string }[]>`SELECT id FROM clientes WHERE rnc = ${documentoCliente} AND activo ORDER BY creado LIMIT 1`
    : empresa ? await tx<{ id: string }[]>`SELECT id FROM clientes WHERE rnc IS NULL AND lower(nombre) = lower(${nombre}) AND activo ORDER BY creado LIMIT 1` : [];
  let id = existe?.id;
  if (!id) {
    [{ id }] = await tx<{ id: string }[]>`
      INSERT INTO clientes ${tx({
        empresa_id: d.empresaId, nombre, rnc: documentoCliente, tipo_identificacion: documentoCliente ? (documentoCliente.length === 9 ? "rnc" : "cedula") : null,
        telefono: i.telefono, email: i.email,
      })} RETURNING id`;
  }
  if (!empresa) await tx`UPDATE taller_contactos SET cliente_id = ${id} WHERE id = ${i.contacto_id}`;
  return id;
}

// «Registrar reserva» y «+ Abono»: factura emitida, cobro (banco y asiento) y el pago ligado a la inscripción, todo o nada.
export async function cobrarTaller(tx: Tx, d: DatosAbono): Promise<{ ncf: string; recibo: number; saldo: string }> {
  let i = await bloquear(tx, d.inscripcionId);
  const pagado = aCentavos(i.pagado);
  const edicionId = pagado > 0n ? i.edicion_id : d.edicionId ?? i.edicion_id;
  if (!edicionId) throw mal("Elige la fecha del taller.");
  const e = await edicionAbierta(tx, edicionId);
  const escrito = leerMonto(d.precio);
  if (d.precio.trim() && escrito === null) throw mal("El precio no es un número válido.");
  // El precio queda fijo desde el primer pago.
  const precio = pagado > 0n ? aCentavos(i.precio) : aCentavos(d.precio.trim() ? escrito! : edicionId === i.edicion_id && aCentavos(i.precio) > 0n ? i.precio : e.precio);
  if (precio <= 0n) throw mal("Escribe el precio: esta fecha no tiene precio puesto.");
  const montoTexto = leerMonto(d.monto);
  const monto = montoTexto ? aCentavos(montoTexto) : 0n;
  if (monto <= 0n) throw mal("Escribe cuánto pagó.");
  const falta = precio - pagado;
  if (monto > falta) throw mal(falta > 0n ? `Le faltan RD$${verMonto(deCentavos(falta))}: el abono no puede pasar de ahí.` : "Ya está pagado completo.");
  const reserva = aCentavos(e.reserva) < precio ? aCentavos(e.reserva) : precio;
  if (pagado === 0n && monto < reserva) throw mal(`La reserva de este taller es de RD$${verMonto(deCentavos(reserva))}.`);
  if (pagado === 0n && e.cupo > 0 && (await ocupados(tx, edicionId)) >= e.cupo) throw mal("Esa fecha ya tiene el cupo lleno.");
  if (!(d.forma in FORMAS_TALLER)) throw mal("Elige la forma de pago.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) throw mal("Escribe la fecha del pago.");
  if (!(d.comprobante in COMPROBANTES_TALLER)) throw mal("Elige el comprobante.");
  const tipo = d.comprobante as "B01" | "B02" | "SC";
  if (tocaEcf(await emisorEcf(tx, d.empresaId), d.fecha, tipo)) throw mal("Empire ya emite facturas electrónicas: el cobro de talleres todavía no las emite desde aquí.");
  if (edicionId !== i.edicion_id) {
    const [otra] = await tx`SELECT 1 FROM taller_inscripciones WHERE contacto_id = ${i.contacto_id} AND edicion_id = ${edicionId} AND id <> ${i.id}`;
    if (otra) throw mal("Esa persona ya está anotada en esa fecha.");
  }
  await tx`UPDATE taller_inscripciones SET edicion_id = ${edicionId}, taller_id = ${e.taller_id}, precio = ${deCentavos(precio)}, estado = CASE WHEN estado = 'no_interesado' THEN 'contactado' ELSE estado END WHERE id = ${i.id}`;
  i = (await inscripcionesDe(tx, { id: i.id }))[0];

  const clienteId = await clienteParaFacturar(tx, d, i);
  const exento = (await reglasDe(tx)).itbis === "exento";
  const [impuesto] = await tx<{ id: string; tasa: string }[]>`
    SELECT id, tasa::text FROM impuestos WHERE activo AND tipo = ${exento ? "exento" : "itbis"} AND vigente_desde <= ${d.fecha} AND (vigente_hasta IS NULL OR vigente_hasta >= ${d.fecha})
     ORDER BY tasa DESC LIMIT 1`;
  if (!impuesto) throw mal(exento ? "Empire no tiene configurado el Exento." : "Empire no tiene configurado el ITBIS.");
  // Lo pagado es el total de la factura: la base se saca por dentro y el ITBIS es lo que falta hasta el total.
  const tasa = BigInt(Math.round(Number(impuesto.tasa) * 100));
  const base = redondearDiv(monto * 10000n, 10000n + tasa);
  const cuentaIngreso = await cuentaBajo(tx, d.empresaId, "4101", "Ingresos – Talleres", []);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId, tipo, fecha: d.fecha, vence: d.fecha, moneda: "DOP", tasa: 10000n,
    notas: `${monto === falta ? (pagado > 0n ? "Saldo" : "Pago completo") : pagado > 0n ? "Abono" : "Reserva"} de taller. Participante: ${i.nombre}`.slice(0, 500),
    lineas: [{
      servicioId: null, descripcion: `${monto === falta && pagado === 0n ? "Taller" : pagado > 0n ? "Abono al taller" : "Reserva del taller"} «${e.taller}» · ${i.nombre}`.slice(0, 200),
      cantidad: 10000n, precio: base, impuestoIds: [impuesto.id], itbisExacto: exento ? undefined : monto - base, cuentaIngresoId: cuentaIngreso ?? undefined,
    }],
  });
  const [{ total }] = await tx<{ total: string }[]>`SELECT total::text FROM facturas WHERE id = ${facturaId}`;
  if (aCentavos(total) !== monto) throw mal("La factura no cuadra con lo pagado: avisa a soporte.");
  const { ncf } = await emitir(tx, { empresaId: d.empresaId, usuarioId: d.usuarioId, facturaId });
  const recibo = await registrarCobro(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId, fecha: d.fecha, moneda: "DOP", tasa: 10000n, cuentaDestinoId: d.cuentaId,
    formaPago: d.forma, referencia: d.referencia, notas: `Taller «${e.taller}» · ${i.nombre}`.slice(0, 500), recibido: monto, retenciones: [],
    aplicaciones: [{ facturaId, monto }],
  });
  await tx`INSERT INTO taller_pagos (empresa_id, inscripcion_id, factura_id) VALUES (${d.empresaId}, ${i.id}, ${facturaId})`;
  return { ncf, recibo, saldo: deCentavos(falta - monto) };
}

export type Pago = { factura_id: string; ncf: string | null; fecha: string; total: string; anulada: boolean; recibo: number | null; participante: string; inscripcion_id: string };

export const pagosDe = (tx: Tx, f: { inscripcionId?: string | null; edicionId?: string | null } = {}) => tx<Pago[]>`
  SELECT p.factura_id, f.ncf, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.total::text, f.anulada, p.inscripcion_id, c.nombre AS participante,
         (SELECT max(k.numero) FROM aplicaciones_cobro a JOIN cobros k ON k.id = a.cobro_id AND NOT k.anulado WHERE a.factura_id = f.id) AS recibo
    FROM taller_pagos p JOIN facturas f ON f.id = p.factura_id
    JOIN taller_inscripciones i ON i.id = p.inscripcion_id JOIN taller_contactos c ON c.id = i.contacto_id
   WHERE (${f.inscripcionId ?? null}::uuid IS NULL OR p.inscripcion_id = ${f.inscripcionId ?? null}::uuid)
     AND (${f.edicionId ?? null}::uuid IS NULL OR i.edicion_id = ${f.edicionId ?? null}::uuid)
   ORDER BY f.fecha, f.ncf`;

// ───────────── Estudiantes y empresas ─────────────

export type Contacto = {
  id: string; nombre: string; telefono: string | null; email: string | null; cedula: string | null; tiene_negocio: boolean;
  negocio_nombre: string | null; negocio_rnc: string | null; firma_cliente_id: string | null;
};

export async function contactoDe(tx: Tx, id: string): Promise<Contacto | null> {
  const [c] = await tx<Contacto[]>`
    SELECT id, nombre, telefono, email, cedula, tiene_negocio, negocio_nombre, negocio_rnc, firma_cliente_id FROM taller_contactos WHERE id = ${id}`;
  return c ?? null;
}

export const ligarClienteDeFirma = (tx: Tx, contactoId: string, empresaClienteId: string) =>
  tx`UPDATE taller_contactos SET firma_cliente_id = ${empresaClienteId}, tiene_negocio = true WHERE id = ${contactoId}`;

// Estudiante es quien pagó algo de algún taller.
export function estudiantesDe(inscripciones: Inscripcion[]) {
  const por = new Map<string, { id: string; nombre: string; telefono: string | null; talleres: string[] }>();
  for (const i of inscripciones) {
    if (i.estado !== "reservo" && i.estado !== "inscrito") continue;
    const e = por.get(i.contacto_id) ?? { id: i.contacto_id, nombre: i.nombre, telefono: i.telefono, talleres: [] };
    if (i.taller && !e.talleres.includes(i.taller)) e.talleres.push(i.taller);
    por.set(i.contacto_id, e);
  }
  return [...por.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

// Las empresas que han inscrito participantes, juntas por RNC (o por nombre si no lo dieron).
export function empresasDe(inscripciones: Inscripcion[]) {
  const por = new Map<string, { nombre: string; rnc: string | null; participantes: Inscripcion[]; pagado: bigint }>();
  for (const i of inscripciones) {
    if (!i.empresa_nombre || (i.estado !== "reservo" && i.estado !== "inscrito")) continue;
    const clave = i.empresa_rnc ?? i.empresa_nombre.toLowerCase();
    const e = por.get(clave) ?? { nombre: i.empresa_nombre, rnc: i.empresa_rnc, participantes: [], pagado: 0n };
    e.participantes.push(i);
    e.pagado += aCentavos(i.pagado);
    por.set(clave, e);
  }
  return [...por.values()].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}
