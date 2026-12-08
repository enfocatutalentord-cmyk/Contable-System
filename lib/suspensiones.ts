import { ErrorContable } from "./asientos.ts";
import { arranqueDeEmpresa } from "./arranque.ts";
import { cargoDelCliente, conCargo } from "./cargo-aplicacion.ts";
import { db, mensajeError, type Tx } from "./db.ts";
import { montoEn, periodoDe } from "./igualas.ts";
import { listarAcuerdos, tipoHabitual, type ClienteFactura } from "./igualas-db.ts";
import { aCentavos, deCentavos, verFecha, verMonto } from "./montos.ts";
import { guardarBorradorFactura } from "./ventas.ts";

// Reconstrucción, entrega 3b: suspensión por falta de pago. Todo corre dentro de la empresa que factura (Empire).

export const VENCIDAS_PARA_SUSPENDER = 3;
export const PORCIENTO_ACTIVACION = 10n;
export const SERVICIO_ACTIVACION = "Cargo de activación";

// Quién autoriza (levanta la suspensión o abre un trabajo a un suspendido): la administradora que ve el negocio, como en los descuentos.
export async function esQuienAutoriza(firmaId: string, usuarioId: string): Promise<boolean> {
  const [mf] = await db()<{ autoriza: boolean }[]>`
    SELECT administrador AND NOT sin_negocio AS autoriza FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId}`;
  return !!mf?.autoriza;
}

// Las empresas de la firma que hoy están suspendidas, con la fecha desde cuando lo están. Sirve para marcarlas en las listas.
export async function empresasSuspendidas(firmaId: string): Promise<Map<string, string>> {
  const filas = await db()<{ id: string; desde: string }[]>`
    SELECT s.cliente_empresa_id AS id, to_char(s.desde, 'YYYY-MM-DD') AS desde
      FROM suspensiones s JOIN firmas f ON f.empresa_propia_id = s.empresa_id
     WHERE f.id = ${firmaId} AND s.levantada IS NULL AND s.cliente_empresa_id IS NOT NULL`;
  return new Map(filas.map((x) => [x.id, x.desde]));
}

export type Suspension = {
  id: string; cliente_id: string; cliente: string; empresa_vinculada: string | null; desde: string; detalle: string;
  levantada: string | null; como: "pago" | "autorizacion" | null; levantada_por: string | null; motivo: string | null;
  cargo_id: string | null; cargo_estado: string | null; cargo_ncf: string | null; cargo_total: string | null; cargo_saldo: string | null;
  debe: string; // todo lo que el cliente tiene pendiente hoy en facturas
};

// Las suspensiones, de la más nueva a la más vieja. Con `abiertas`, solo las que siguen.
export const listarSuspensiones = (tx: Tx, d: { clienteId?: string; abiertas?: boolean } = {}) => tx<Suspension[]>`
  SELECT s.id, s.cliente_id, c.nombre AS cliente, c.empresa_vinculada_id AS empresa_vinculada, to_char(s.desde, 'YYYY-MM-DD') AS desde, s.detalle,
         to_char(s.levantada, 'YYYY-MM-DD') AS levantada, s.como, u.nombre AS levantada_por, s.motivo,
         f.id AS cargo_id, f.estado AS cargo_estado, f.ncf AS cargo_ncf, f.total::text AS cargo_total, x.saldo::text AS cargo_saldo,
         COALESCE((SELECT sum(y.saldo) FROM facturas z JOIN saldos_factura y ON y.factura_id = z.id
                    WHERE z.cliente_id = s.cliente_id AND NOT z.anulada AND y.saldo > 0), 0)::text AS debe
    FROM suspensiones s
    JOIN clientes c ON c.id = s.cliente_id
    LEFT JOIN facturas f ON f.id = s.factura_cargo_id AND NOT f.anulada
    LEFT JOIN saldos_factura x ON x.factura_id = f.id
    LEFT JOIN usuarios u ON u.id = s.levantada_por
   WHERE s.empresa_id = empresa_actual() AND (${d.clienteId ?? null}::uuid IS NULL OR s.cliente_id = ${d.clienteId ?? null}::uuid)
     AND (NOT ${d.abiertas ?? false} OR s.levantada IS NULL)
   ORDER BY s.levantada IS NOT NULL, s.desde DESC, c.nombre`;

type Servicio = { id: string; impuesto_id: string | null; impuesto_adicional_id: string | null; unidad_id: string | null };

// El servicio del catálogo con el que se factura el cargo: si ya hay uno con ese nombre se usa; si no, se crea con ITBIS de 18 %.
async function servicioDeActivacion(tx: Tx, empresaId: string, hoy: string): Promise<Servicio> {
  const buscar = () => tx<Servicio[]>`SELECT id, impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE cargo_activacion`;
  const [ya] = await buscar();
  if (ya) return ya;
  const marcado = await tx`
    UPDATE servicios SET cargo_activacion = true
     WHERE id = (SELECT id FROM servicios WHERE lower(btrim(nombre)) = lower(${SERVICIO_ACTIVACION}) ORDER BY activo DESC LIMIT 1)`;
  if (!marcado.count) {
    const [itbis] = await tx<{ id: string }[]>`
      SELECT id FROM impuestos WHERE tipo = 'itbis' AND tasa = 18 AND activo AND vigente_desde <= ${hoy} AND (vigente_hasta IS NULL OR vigente_hasta >= ${hoy})
       ORDER BY vigente_desde DESC LIMIT 1`;
    await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id, cargo_activacion)
             VALUES (${empresaId}, ${SERVICIO_ACTIVACION}, 0, ${itbis?.id ?? null}, true)`;
  }
  const [nuevo] = await buscar();
  return nuevo;
}

// La iguala del cliente hoy, sin ITBIS: la del acuerdo (con el cargo por la aplicación si lo paga) y, si ya no hay acuerdo, la de su
// última factura de iguala.
async function igualaDelCliente(tx: Tx, clienteId: string, hoy: string): Promise<bigint> {
  const acuerdo = (await listarAcuerdos(tx)).find((a) => a.cliente_id === clienteId && a.activo);
  if (acuerdo) {
    const monto = aCentavos(montoEn(acuerdo, periodoDe(hoy)));
    const pct = await cargoDelCliente(tx, clienteId);
    if (monto > 0n) return pct ? conCargo(monto, pct) : monto;
  }
  const [f] = await tx<{ subtotal: string }[]>`
    SELECT subtotal::text FROM facturas WHERE cliente_id = ${clienteId} AND acuerdo_id IS NOT NULL AND estado = 'emitida' AND NOT anulada
     ORDER BY fecha DESC LIMIT 1`;
  return f ? aCentavos(f.subtotal) : 0n;
}

// La factura del cargo de activación, en borrador como las igualas: toma su NCF cuando alguien la revisa y la emite.
export async function crearCargoDeActivacion(tx: Tx, d: { empresaId: string; usuarioId: string; suspensionId: string; hoy: string }): Promise<string> {
  const [s] = await tx<{ cliente_id: string; cargo: string | null }[]>`
    SELECT s.cliente_id, f.id AS cargo FROM suspensiones s LEFT JOIN facturas f ON f.id = s.factura_cargo_id AND NOT f.anulada
     WHERE s.id = ${d.suspensionId} AND s.levantada IS NULL FOR UPDATE OF s`;
  if (!s) throw new ErrorContable("Esa suspensión ya no está abierta.");
  if (s.cargo) throw new ErrorContable("El cargo de activación ya está hecho.");
  const iguala = await igualaDelCliente(tx, s.cliente_id, d.hoy);
  const monto = (iguala * PORCIENTO_ACTIVACION + 50n) / 100n;
  if (monto <= 0n) throw new ErrorContable("no se sabe cuánto es su iguala para calcular el cargo de activación");
  const [c] = await tx<ClienteFactura[]>`SELECT activo, rnc, ncf_predeterminado, dias_credito, tipo_ingreso FROM clientes WHERE id = ${s.cliente_id}`;
  const servicio = await servicioDeActivacion(tx, d.empresaId, d.hoy);
  if (!servicio.impuesto_id) throw new ErrorContable(`el servicio «${SERVICIO_ACTIVACION}» no tiene ITBIS (o exento): ponlo en el catálogo`);
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId: s.cliente_id, tipo: tipoHabitual(c), fecha: d.hoy, vence: d.hoy,
    moneda: "DOP", tasa: 10000n, notas: "Para quitar la suspensión se paga todo lo pendiente junto con este cargo.", tipoIngreso: c.tipo_ingreso,
    lineas: [{
      servicioId: servicio.id, descripcion: `${SERVICIO_ACTIVACION} (${PORCIENTO_ACTIVACION} % de la iguala de RD$${verMonto(deCentavos(iguala))})`,
      cantidad: 10000n, precio: monto, unidadId: servicio.unidad_id,
      impuestoIds: [servicio.impuesto_id, ...(servicio.impuesto_adicional_id ? [servicio.impuesto_adicional_id] : [])],
    }],
  });
  await tx`UPDATE suspensiones SET factura_cargo_id = ${facturaId} WHERE id = ${d.suspensionId}`;
  return facturaId;
}

export type Revision = { suspendidos: string[]; levantados: string[]; errores: string[] };

// Corre cada día antes de preparar las igualas: quita las que ya se pagaron y suspende a quien llegó a la tercera factura de iguala
// vencida. No cuentan las de antes del arranque del sistema. Después de un levantamiento autorizado, solo se vuelve a suspender cuando
// vence otra factura de iguala (las de antes ya se habían tenido en cuenta al autorizar).
export async function revisarSuspensiones(tx: Tx, d: { empresaId: string; usuarioId: string; hoy: string }): Promise<Revision> {
  const r: Revision = { suspendidos: [], levantados: [], errores: [] };
  for (const s of await listarSuspensiones(tx, { abiertas: true })) {
    const [{ levantada }] = await tx<{ levantada: boolean }[]>`SELECT levantar_si_pago(${s.id}) AS levantada`;
    if (levantada) r.levantados.push(s.cliente);
  }
  const arranque = await arranqueDeEmpresa(tx);
  const candidatos = await tx<{ cliente_id: string; cliente: string; vinculada: string | null; facturas: string[]; saldo: string; ultima: string }[]>`
    SELECT c.id AS cliente_id, c.nombre AS cliente, c.empresa_vinculada_id AS vinculada,
           array_agg(f.ncf || ' (venció el ' || to_char(f.vence, 'DD/MM/YYYY') || ')' ORDER BY f.vence) AS facturas,
           sum(x.saldo * f.tasa)::numeric(18,2)::text AS saldo, to_char(max(f.vence), 'YYYY-MM-DD') AS ultima
      FROM facturas f JOIN saldos_factura x ON x.factura_id = f.id JOIN clientes c ON c.id = f.cliente_id
     WHERE f.acuerdo_id IS NOT NULL AND f.estado = 'emitida' AND NOT f.anulada AND x.saldo > 0 AND f.vence < ${d.hoy}::date
       AND (${arranque}::date IS NULL OR f.fecha >= ${arranque}::date)
       AND c.activo AND NOT cliente_inactivo_en_firma(c.id)
       AND NOT EXISTS (SELECT 1 FROM suspensiones s WHERE s.cliente_id = c.id AND s.levantada IS NULL)
     GROUP BY c.id, c.nombre, c.empresa_vinculada_id
    HAVING count(*) >= ${VENCIDAS_PARA_SUSPENDER}
     ORDER BY c.nombre`;
  for (const k of candidatos) {
    const [autorizada] = await tx<{ levantada: string }[]>`
      SELECT to_char(levantada, 'YYYY-MM-DD') AS levantada FROM suspensiones
       WHERE cliente_id = ${k.cliente_id} AND como = 'autorizacion' ORDER BY levantada DESC LIMIT 1`;
    if (autorizada && k.ultima < autorizada.levantada) continue;
    const detalle = `${k.facturas.length} facturas de iguala vencidas por RD$${verMonto(k.saldo)}: ${k.facturas.join(", ")}`;
    const [{ id }] = await tx<{ id: string }[]>`
      INSERT INTO suspensiones (empresa_id, cliente_id, cliente_empresa_id, desde, detalle)
      VALUES (${d.empresaId}, ${k.cliente_id}, ${k.vinculada}, ${d.hoy}, ${detalle}) RETURNING id`;
    r.suspendidos.push(k.cliente);
    try {
      await tx.savepoint((sp) => crearCargoDeActivacion(sp, { ...d, suspensionId: id }));
    } catch (e) {
      r.errores.push(`${k.cliente}: quedó suspendido, pero falta su cargo de activación (${e instanceof ErrorContable ? e.message : mensajeError(e)})`);
    }
  }
  return r;
}

// Quien autoriza quita la suspensión sin esperar el pago, dejando escrito por qué. La deuda y el cargo de activación no se tocan.
export async function levantarSuspension(tx: Tx, d: { usuarioId: string; suspensionId: string; motivo: string; hoy: string }) {
  const motivo = d.motivo.trim();
  if (motivo.length < 5) throw new ErrorContable("Escribe por qué se quita la suspensión.");
  if (motivo.length > 500) throw new ErrorContable("El motivo puede tener hasta 500 letras.");
  const r = await tx`
    UPDATE suspensiones SET levantada = ${d.hoy}, como = 'autorizacion', levantada_por = ${d.usuarioId}, motivo = ${motivo}
     WHERE id = ${d.suspensionId} AND levantada IS NULL`;
  if (r.count === 0) throw new ErrorContable("Esa suspensión ya no está abierta.");
}

// En una frase, en qué va una suspensión abierta.
export function queFalta(s: Suspension): string {
  const debe = aCentavos(s.debe);
  if (!s.cargo_id) return "falta hacer el cargo de activación";
  if (s.cargo_estado === "borrador") return "el cargo de activación está en borrador: revísalo y emítelo";
  return `se quita sola cuando pague RD$${verMonto(deCentavos(debe))} (incluye el cargo de activación)`;
}

export const resumenSuspension = (s: Suspension) =>
  s.levantada
    ? `Suspendido del ${verFecha(s.desde)} al ${verFecha(s.levantada)} · ${s.como === "pago" ? "se quitó al pagar" : `la quitó ${s.levantada_por ?? "quien autoriza"}: ${s.motivo}`}`
    : `Suspendido desde el ${verFecha(s.desde)} · ${queFalta(s)}`;

export type AvisoSuspension = { suspensionId: string; clienteId: string; cliente: string; desde: string; texto: string };

// La alerta de cada suspensión abierta: la ven quienes cobran (Patricia y la secretaria).
export async function avisosDeSuspension(tx: Tx): Promise<AvisoSuspension[]> {
  return (await listarSuspensiones(tx, { abiertas: true })).map((s) => ({
    suspensionId: s.id, clienteId: s.cliente_id, cliente: s.cliente, desde: s.desde, texto: `Suspendido por falta de pago: ${queFalta(s)}`,
  }));
}
