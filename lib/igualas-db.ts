import { arranqueDeEmpresa } from "./arranque.ts";
import { ErrorContable } from "./asientos.ts";
import type { Tx } from "./db";
import {
  aumentoQueToca, avisosAcuerdo, conAumento, fechaFacturacion, fechaPago, igualaDelMes, montoEn, nombrePeriodo, periodoDe, siguienteFecha,
  sumarDias, ultimoCierre, type AcuerdoCalculo, type AvisoIguala, type CambioMonto,
} from "./igualas.ts";
import { aCentavos } from "./montos.ts";
import { cargoDelCliente, conCargo } from "./cargo-aplicacion.ts";
import { dondeEmiteEcf, emisorEcf, emitir, guardarBorradorFactura, type LineaEntrada, type TipoFactura, tocaEcf } from "./ventas.ts";

// Bloque 2, entrega 2b, y reconstrucción 3a: lo que toca la base. Las igualas, la mensualidad del sistema y las recurrentes se preparan como
// borradores (decisión de Patricia del 4-nov-2026), con el comprobante habitual del cliente; toman su NCF cuando alguien las revisa y emite.

export type Acuerdo = AcuerdoCalculo & {
  id: string; cliente_id: string; cliente: string; servicio_id: string; servicio: string; deuda: string | null;
  servicios_incluidos: string[]; notas: string | null; activo: boolean; confirmados: string[]; // aniversarios con el aumento ya aplicado
  dia_pago: number; cambios: CambioMonto[]; creado: string;
  cliente_no_fijo: boolean; // su ficha dice «esporádico» o «por trabajo»: solo los fijos generan iguala
  cliente_inactivo: boolean; // la empresa del cliente está inactiva o retirada en la firma: no se le factura la iguala
  cliente_suspendido: boolean; // suspendido por falta de pago (3b): tampoco
};

export const listarAcuerdos = (tx: Tx, soloActivos = false) => tx<Acuerdo[]>`
  SELECT a.id, a.cliente_id, c.nombre AS cliente, a.tipo, a.servicio_id, s.nombre AS servicio, a.monto::text, a.tarifa_especial::text,
         to_char(a.tarifa_hasta, 'YYYY-MM-DD') AS tarifa_hasta, a.deuda::text, a.cuota::text, to_char(a.deuda_hasta, 'YYYY-MM-DD') AS deuda_hasta,
         to_char(a.inicio, 'YYYY-MM-DD') AS inicio, a.dia_facturacion, a.servicios_incluidos, a.notas, a.activo, a.dia_pago, a.cambios,
         to_char(a.creado AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS creado,
         cliente_inactivo_en_firma(a.cliente_id) AS cliente_inactivo,
         EXISTS (SELECT 1 FROM suspensiones z WHERE z.cliente_id = a.cliente_id AND z.levantada IS NULL) AS cliente_suspendido,
         (c.empresa_vinculada_id IS NOT NULL AND COALESCE(c.tipo_cliente IN ('esporadico', 'por_trabajo'), false)) AS cliente_no_fijo,
         COALESCE((SELECT array_agg(to_char(x.aniversario, 'YYYY-MM-DD')) FROM aumentos_iguala x WHERE x.acuerdo_id = a.id), '{}') AS confirmados
    FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id JOIN servicios s ON s.id = a.servicio_id
   WHERE (NOT ${soloActivos} OR a.activo)
   ORDER BY a.activo DESC, c.nombre`;

// ───── Mensualidad del sistema ─────

export const SERVICIO_SISTEMA = "Pago de sistema contable";

export type ServicioSistema = { id: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null; unidad_id: string | null };

// El servicio del catálogo «Pago de sistema contable»: si ya hay uno con ese nombre se usa; si no, se crea con ITBIS de 18 % y precio 0.
export async function servicioDeSistema(tx: Tx, empresaId: string, hoy: string): Promise<ServicioSistema> {
  const buscar = () => tx<ServicioSistema[]>`
    SELECT id, precio::text, impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE pago_sistema`;
  const [ya] = await buscar();
  if (ya) return ya;
  const marcado = await tx`
    UPDATE servicios SET pago_sistema = true
     WHERE id = (SELECT id FROM servicios WHERE lower(btrim(nombre)) = lower(${SERVICIO_SISTEMA}) ORDER BY activo DESC LIMIT 1)`;
  if (!marcado.count) {
    const [itbis] = await tx<{ id: string }[]>`
      SELECT id FROM impuestos WHERE tipo = 'itbis' AND tasa = 18 AND activo AND vigente_desde <= ${hoy} AND (vigente_hasta IS NULL OR vigente_hasta >= ${hoy})
       ORDER BY vigente_desde DESC LIMIT 1`;
    const [unidad] = await tx<{ id: string }[]>`SELECT id FROM unidades_negocio WHERE nombre = 'Sistema' AND activa LIMIT 1`;
    await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id, unidad_id, pago_sistema)
             VALUES (${empresaId}, ${SERVICIO_SISTEMA}, 0, ${itbis?.id ?? null}, ${unidad?.id ?? null}, true)`;
  }
  const [nuevo] = await buscar();
  return nuevo;
}

export type Mensualidad = {
  id: string; cliente_id: string; cliente: string; monto: string; desde: string; dia_facturacion: number; dia_pago: number; activa: boolean;
  creado: string; cliente_inactivo: boolean; cliente_suspendido: boolean;
};

export const listarMensualidades = (tx: Tx, soloActivas = false) => tx<Mensualidad[]>`
  SELECT m.id, m.cliente_id, c.nombre AS cliente, m.monto::text, to_char(m.desde, 'YYYY-MM-DD') AS desde, m.dia_facturacion, m.dia_pago, m.activa,
         to_char(m.creado AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS creado, cliente_inactivo_en_firma(m.cliente_id) AS cliente_inactivo,
         EXISTS (SELECT 1 FROM suspensiones z WHERE z.cliente_id = m.cliente_id AND z.levantada IS NULL) AS cliente_suspendido
    FROM mensualidades_sistema m JOIN clientes c ON c.id = m.cliente_id
   WHERE (NOT ${soloActivas} OR m.activa)
   ORDER BY m.activa DESC, c.nombre`;

// Una por cliente: guardar otra vez cambia la que había.
export async function guardarMensualidad(tx: Tx, d: {
  empresaId: string; clienteId: string; monto: string; desde: string; diaFacturacion: number; diaPago: number; activa: boolean; hoy: string;
}) {
  await servicioDeSistema(tx, d.empresaId, d.hoy);
  await tx`
    INSERT INTO mensualidades_sistema (empresa_id, cliente_id, monto, desde, dia_facturacion, dia_pago, activa)
    VALUES (${d.empresaId}, ${d.clienteId}, ${d.monto}, ${d.desde}, ${d.diaFacturacion}, ${d.diaPago}, ${d.activa})
    ON CONFLICT (empresa_id, cliente_id) DO UPDATE
      SET monto = EXCLUDED.monto, desde = EXCLUDED.desde, dia_facturacion = EXCLUDED.dia_facturacion, dia_pago = EXCLUDED.dia_pago, activa = EXCLUDED.activa`;
}

// ───── El aumento anual ─────

// Aplica el aumento de un aniversario y deja el rastro. Cambia también el acuerdo que se tiene en memoria.
async function aplicarAumento(tx: Tx, empresaId: string, a: Acuerdo, aniversario: string) {
  const { desde, anterior, nuevo } = conAumento(a, aniversario);
  const puesto = await tx`
    INSERT INTO aumentos_iguala (empresa_id, acuerdo_id, aniversario, monto_anterior, monto_nuevo, automatico)
    VALUES (${empresaId}, ${a.id}, ${aniversario}, ${anterior}, ${nuevo}, true) ON CONFLICT (acuerdo_id, aniversario) DO NOTHING`;
  a.confirmados.push(aniversario);
  if (!puesto.count) return;
  // Si ya rige un cambio programado, el monto nuevo entra como otro cambio; los programados para después se respetan.
  if (a.cambios.some((c) => c.periodo <= desde)) {
    a.cambios = [...a.cambios.filter((c) => c.periodo !== desde), { periodo: desde, monto: nuevo }].sort((x, y) => x.periodo.localeCompare(y.periodo));
    await tx`UPDATE acuerdos_cliente SET cambios = ${tx.json(a.cambios)} WHERE id = ${a.id}`;
  } else {
    a.monto = nuevo;
    await tx`UPDATE acuerdos_cliente SET monto = ${nuevo} WHERE id = ${a.id}`;
  }
}

// ───── Preparar el mes ─────

export type ClienteFactura = { activo: boolean; rnc: string | null; ncf_predeterminado: TipoFactura | null; dias_credito: number; tipo_ingreso: string };
export const tipoHabitual = (c: ClienteFactura): TipoFactura => c.ncf_predeterminado ?? (c.rnc ? "B01" : "B02");
const vence = (fecha: string, dias: number) => sumarDias(fecha, dias);

export type Preparacion = { creadas: number; yaEstaban: number; gratis: string[]; errores: string[]; inactivos: string[]; noFijos?: string[]; suspendidos?: string[] };

type Pendiente = {
  clienteId: string; cliente: string; fecha: string; diaPago: number; nota: string | null;
  iguala: { acuerdoId: string; servicioId: string; lineas: { descripcion: string; precio: bigint }[] } | null;
  mensualidad: Mensualidad | null;
};

// Un borrador con la iguala, la mensualidad del sistema o las dos.
async function borradorDelMes(tx: Tx, d: { empresaId: string; usuarioId: string; periodo: string; hoy: string }, p: Pendiente) {
  const [c] = await tx<ClienteFactura[]>`SELECT activo, rnc, ncf_predeterminado, dias_credito, tipo_ingreso FROM clientes WHERE id = ${p.clienteId}`;
  if (!c?.activo) throw new ErrorContable("el cliente está inactivo");
  const lineas: LineaEntrada[] = [];
  let cargo: string | null = null;
  if (p.iguala) {
    const [s] = await tx<{ impuesto_id: string | null; impuesto_adicional_id: string | null; unidad_id: string | null }[]>`
      SELECT impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE id = ${p.iguala.servicioId}`;
    if (!s?.impuesto_id) throw new ErrorContable("el servicio de la iguala no tiene ITBIS (o exento)");
    cargo = await cargoDelCliente(tx, p.clienteId); // P3b: el cliente que usa la aplicación paga su iguala con el cargo incluido
    for (const l of p.iguala.lineas) lineas.push({
      servicioId: p.iguala.servicioId, descripcion: l.descripcion, cantidad: 10000n, precio: cargo ? conCargo(l.precio, cargo) : l.precio,
      impuestoIds: [s.impuesto_id, ...(s.impuesto_adicional_id ? [s.impuesto_adicional_id] : [])], unidadId: s.unidad_id,
    });
  }
  if (p.mensualidad) {
    const s = await servicioDeSistema(tx, d.empresaId, d.hoy);
    if (!s.impuesto_id) throw new ErrorContable(`el servicio «${SERVICIO_SISTEMA}» no tiene ITBIS (o exento): ponlo en el catálogo`);
    // El monto de la mensualidad es el que se escribió: no se le suma el cargo por la aplicación.
    lineas.push({
      servicioId: s.id, descripcion: `${SERVICIO_SISTEMA} de ${nombrePeriodo(d.periodo)}`, cantidad: 10000n, precio: aCentavos(p.mensualidad.monto),
      impuestoIds: [s.impuesto_id, ...(s.impuesto_adicional_id ? [s.impuesto_adicional_id] : [])], unidadId: s.unidad_id,
    });
  }
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId: p.clienteId, tipo: tipoHabitual(c), fecha: p.fecha,
    vence: fechaPago(d.periodo, p.diaPago), moneda: "DOP", tasa: 10000n, notas: p.nota, lineas, tipoIngreso: c.tipo_ingreso, cargoAppPct: cargo,
  });
  await tx`UPDATE facturas SET acuerdo_id = ${p.iguala?.acuerdoId ?? null}, mensualidad_id = ${p.mensualidad?.id ?? null}, periodo = ${d.periodo}
            WHERE id = ${facturaId}`;
}

// Prepara los borradores del período. Con `soloHastaHoy`, solo los de clientes cuyo día de facturación ya llegó. `soloSi` limita más (se usa
// para recuperar un día que se perdió). Cada factura va aparte: si una falla, las demás siguen.
export async function prepararIgualas(tx: Tx, d: {
  empresaId: string; usuarioId: string; periodo: string; hoy: string; soloHastaHoy: boolean; soloSi?: (fecha: string, creado: string) => boolean;
}): Promise<Preparacion> {
  const r: Preparacion = { creadas: 0, yaEstaban: 0, gratis: [], errores: [], inactivos: [], noFijos: [] };
  const arranque = await arranqueDeEmpresa(tx);
  const toca = (fecha: string, creado: string) => (!d.soloHastaHoy || fecha <= d.hoy) && (d.soloSi?.(fecha, creado) ?? true);
  const mensualidades = new Map((await listarMensualidades(tx, true)).filter((m) => periodoDe(m.desde) <= d.periodo).map((m) => [m.cliente_id, m]));
  const cobradas = new Set((await tx<{ id: string }[]>`
    SELECT mensualidad_id AS id FROM facturas WHERE mensualidad_id IS NOT NULL AND periodo = ${d.periodo} AND NOT anulada`).map((x) => x.id));
  // Las mensualidades que no salen solas: ya van (o irán) en la factura de la iguala.
  const conIguala = new Set<string>();
  const diaDeIguala = new Map<string, number>();

  const crear = async (p: Pendiente) => {
    try {
      await tx.savepoint((sp) => borradorDelMes(sp, d, p));
      r.creadas++;
    } catch (e) {
      r.errores.push(`${p.cliente}: ${e instanceof Error ? e.message : "no se pudo preparar"}`);
    }
  };

  for (const a of await listarAcuerdos(tx, true)) {
    const parado = a.cliente_inactivo || a.cliente_no_fijo || a.cliente_suspendido;
    if (!parado) {
      const aniversario = aumentoQueToca(a, { hoy: d.hoy, periodo: d.periodo, aplicados: a.confirmados, arranque });
      if (aniversario) await aplicarAumento(tx, d.empresaId, a, aniversario);
    }
    const fecha = fechaFacturacion(d.periodo, a.dia_facturacion);
    const mes = igualaDelMes(a, d.periodo);
    const [ya] = await tx`SELECT 1 FROM facturas WHERE acuerdo_id = ${a.id} AND periodo = ${d.periodo} AND NOT anulada`;
    if (mes && !a.cliente_no_fijo) diaDeIguala.set(a.cliente_id, a.dia_facturacion);
    if (ya) { r.yaEstaban++; continue; }
    if (!mes) continue;
    if (!toca(fecha, a.creado)) {
      if (!parado && mes.total > 0n) conIguala.add(a.cliente_id); // esperará su día junto con la iguala
      continue;
    }
    if (a.cliente_inactivo) { r.inactivos.push(a.cliente); continue; }
    if (a.cliente_no_fijo) { r.noFijos!.push(a.cliente); continue; }
    if (a.cliente_suspendido) { (r.suspendidos ??= []).push(a.cliente); continue; }
    if (mes.total === 0n) { r.gratis.push(a.cliente); continue; }
    const m = mensualidades.get(a.cliente_id);
    conIguala.add(a.cliente_id);
    await crear({
      clienteId: a.cliente_id, cliente: a.cliente, fecha: mes.fecha, diaPago: a.dia_pago, nota: mes.nota,
      iguala: { acuerdoId: a.id, servicioId: a.servicio_id, lineas: mes.lineas },
      mensualidad: m && !cobradas.has(m.id) ? m : null,
    });
  }

  // La mensualidad de quien no tiene iguala este mes (o cuya iguala ya se había facturado sin ella) va en su propia factura.
  for (const m of mensualidades.values()) {
    if (conIguala.has(m.cliente_id) || cobradas.has(m.id)) continue;
    const fecha = fechaFacturacion(d.periodo, diaDeIguala.get(m.cliente_id) ?? m.dia_facturacion);
    if (!toca(fecha, m.creado)) continue;
    if (m.cliente_inactivo) { if (!r.inactivos.includes(m.cliente)) r.inactivos.push(m.cliente); continue; }
    if (m.cliente_suspendido) { if (!r.suspendidos?.includes(m.cliente)) (r.suspendidos ??= []).push(m.cliente); continue; }
    await crear({ clienteId: m.cliente_id, cliente: m.cliente, fecha, diaPago: m.dia_pago, nota: null, iguala: null, mensualidad: m });
  }
  return r;
}

export type FilaMes = {
  fecha: string | null; tipo_ncf: string | null; // de la factura, para saber si le toca como e-CF
  acuerdo_id: string | null; mensualidad_id: string | null; // sin acuerdo: la factura es solo la mensualidad del sistema
  cliente: string; tipo: string | null; factura_id: string | null; estado: string | null; ncf: string | null; total: string | null;
  notas: string | null; cargo_app_pct: string | null; // P3b: la iguala ya lleva el cargo por la aplicación
  cliente_id: string; saldo: string | null; detalle: string | null; // las líneas de la factura, para revisarla
  verificada_por: string | null; // quién la verificó, si lo verificado sigue siendo lo que dice la factura
  cobro_enviado: string | null; // fecha del último cobro enviado por WhatsApp
};

// El mes: cada acuerdo activo con su borrador o factura, y las mensualidades del sistema que van solas.
export const igualasDelPeriodo = (tx: Tx, periodo: string) => tx<FilaMes[]>`
  WITH filas AS (
    SELECT a.id AS acuerdo_id, NULL::uuid AS mensualidad_id, a.cliente_id, a.tipo, f.id AS factura_id
      FROM acuerdos_cliente a
      LEFT JOIN facturas f ON f.acuerdo_id = a.id AND f.periodo = ${periodo} AND NOT f.anulada
     WHERE a.activo OR f.id IS NOT NULL
    UNION ALL
    SELECT NULL, m.id, m.cliente_id, NULL, f.id
      FROM mensualidades_sistema m
      LEFT JOIN facturas f ON f.mensualidad_id = m.id AND f.periodo = ${periodo} AND NOT f.anulada
     WHERE (f.id IS NOT NULL AND f.acuerdo_id IS NULL)
        OR (f.id IS NULL AND m.activa AND to_char(m.desde, 'YYYYMM') <= ${periodo}
            AND NOT EXISTS (SELECT 1 FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
                             WHERE a.cliente_id = m.cliente_id AND a.activo AND to_char(a.inicio, 'YYYYMM') <= ${periodo}
                               AND NOT (c.empresa_vinculada_id IS NOT NULL AND COALESCE(c.tipo_cliente IN ('esporadico', 'por_trabajo'), false))
                               AND NOT EXISTS (SELECT 1 FROM facturas x WHERE x.acuerdo_id = a.id AND x.periodo = ${periodo} AND NOT x.anulada)))
  )
  SELECT x.acuerdo_id, x.mensualidad_id, c.nombre AS cliente, x.tipo, f.id AS factura_id, f.estado, f.ncf, f.total::text, f.notas, f.cargo_app_pct::text,
         c.id AS cliente_id, s.saldo::text, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.tipo_ncf,
         (SELECT string_agg(l.descripcion, ' + ' ORDER BY l.orden) FROM lineas_factura l WHERE l.factura_id = f.id) AS detalle,
         (SELECT u.nombre FROM verificaciones_iguala v JOIN usuarios u ON u.id = v.verificada_por WHERE v.factura_id = f.id AND v.total = f.total) AS verificada_por,
         (SELECT to_char(max(m.enviado_en) AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') FROM mensajes_enviados m
           WHERE m.ref_tipo = 'factura' AND m.ref_id = f.id) AS cobro_enviado
    FROM filas x JOIN clientes c ON c.id = x.cliente_id
    LEFT JOIN facturas f ON f.id = x.factura_id
    LEFT JOIN saldos_factura s ON s.factura_id = f.id
   ORDER BY c.nombre, x.acuerdo_id NULLS LAST`;

// La secretaria revisa el monto y lo demás antes de enviar: queda quién y cuándo, y el total que vio.
export async function verificarIguala(tx: Tx, d: { empresaId: string; usuarioId: string; facturaId: string }) {
  const r = await tx`
    INSERT INTO verificaciones_iguala (factura_id, empresa_id, total, verificada_por)
    SELECT id, empresa_id, total, ${d.usuarioId} FROM facturas
     WHERE id = ${d.facturaId} AND (acuerdo_id IS NOT NULL OR mensualidad_id IS NOT NULL) AND NOT anulada
    ON CONFLICT (factura_id) DO UPDATE SET total = EXCLUDED.total, verificada_por = EXCLUDED.verificada_por, verificada_en = now()`;
  if (r.count === 0) throw new ErrorContable("Esa factura no es una iguala vigente.");
}

// Un clic: la persona que revisó el borrador lo emite (ahí toma su NCF) y queda verificado para enviarse. Si la empresa ya emite factura
// electrónica, el clic no gasta un comprobante B: la iguala se emite fuera y se registra con su e-NCF desde la factura.
export async function revisarYEmitir(tx: Tx, d: { empresaId: string; usuarioId: string; facturaId: string }) {
  const [f] = await tx<{ fecha: string; tipo_ncf: string; ncf_externo: string | null }[]>`
    SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, tipo_ncf, ncf_externo FROM facturas WHERE id = ${d.facturaId}`;
  const ecf = await emisorEcf(tx, d.empresaId);
  if (f && !f.ncf_externo && tocaEcf(ecf, f.fecha, f.tipo_ncf)) {
    throw new ErrorContable(`Ya se emite factura electrónica: emítela en ${dondeEmiteEcf(ecf)} y regístrala con su e-NCF desde la factura`);
  }
  await emitir(tx, d);
  await verificarIguala(tx, d);
}

// La e-CF de una iguala: registrarla con su e-NCF es la revisión, así que queda verificada. En las demás facturas no hace nada.
export async function verificarSiEsIguala(tx: Tx, d: { empresaId: string; usuarioId: string; facturaId: string }): Promise<boolean> {
  const [f] = await tx<{ iguala: boolean }[]>`
    SELECT (acuerdo_id IS NOT NULL OR mensualidad_id IS NOT NULL) AS iguala FROM facturas WHERE id = ${d.facturaId}`;
  if (!f?.iguala) return false;
  await verificarIguala(tx, d);
  return true;
}

// ¿Se puede enviar? Una factura que no es de iguala siempre; la de iguala o mensualidad, solo si está verificada con el total que tiene hoy.
export async function puedeEnviarse(tx: Tx, facturaId: string): Promise<boolean> {
  const [f] = await tx<{ ok: boolean }[]>`
    SELECT (f.acuerdo_id IS NULL AND f.mensualidad_id IS NULL)
           OR EXISTS (SELECT 1 FROM verificaciones_iguala v WHERE v.factura_id = f.id AND v.total = f.total) AS ok
      FROM facturas f WHERE f.id = ${facturaId}`;
  return f?.ok ?? true;
}
export const SIN_VERIFICAR = "Esta iguala todavía no está verificada: verifícala en Igualas antes de enviarla.";

export function avisosDe(acuerdos: Acuerdo[], hoy: string, arranque: string | null = null): (AvisoIguala & { acuerdo: Acuerdo })[] {
  return acuerdos.filter((a) => a.activo && !a.cliente_inactivo && !a.cliente_no_fijo)
    .flatMap((a) => avisosAcuerdo(a, hoy, a.confirmados, arranque).map((x) => ({ ...x, acuerdo: a })));
}

// ───── IR-2 aparte de la iguala ─────

export type Ir2PorCobrar = { clienteId: string; cliente: string; ejercicio: string; cierre: string; vence: string; iguala: string };

// Clientes fijos (sociedades) cuyo ejercicio ya cerró y a los que todavía no se marcó el cobro del IR-2, desde la fecha de arranque.
export async function ir2PorCobrar(tx: Tx, acuerdos: Acuerdo[], hoy: string, arranque: string | null): Promise<Ir2PorCobrar[]> {
  const lista: Ir2PorCobrar[] = [];
  const hechos = new Set((await tx<{ k: string }[]>`SELECT cliente_id || ':' || ejercicio AS k FROM cobros_ir2`).map((x) => x.k));
  for (const a of acuerdos) {
    if (!a.activo || a.cliente_inactivo || a.cliente_no_fijo) continue;
    const [{ mes }] = await tx<{ mes: number | null }[]>`SELECT cierre_ir2_de_cliente(${a.cliente_id}) AS mes`;
    if (!mes) continue;
    const cierre = ultimoCierre(mes, hoy);
    const limite = sumarDias(cierre, 120);
    const ejercicio = periodoDe(cierre);
    if (a.inicio > cierre || (arranque && limite < arranque) || hechos.has(`${a.cliente_id}:${ejercicio}`)) continue;
    lista.push({ clienteId: a.cliente_id, cliente: a.cliente, ejercicio, cierre, vence: limite, iguala: montoEn(a, periodoDe(hoy)) });
  }
  return lista;
}

export async function marcarIr2Cobrado(tx: Tx, d: { empresaId: string; usuarioId: string; clienteId: string; ejercicio: string }) {
  await tx`INSERT INTO cobros_ir2 (empresa_id, cliente_id, ejercicio, marcado_por)
           VALUES (${d.empresaId}, ${d.clienteId}, ${d.ejercicio}, ${d.usuarioId}) ON CONFLICT (cliente_id, ejercicio) DO NOTHING`;
}

// ───── Facturas recurrentes ─────

export type LineaPlantilla = { servicioId: string | null; descripcion: string; cantidad: string; precio: string; impuestoIds: string[]; unidadId: string | null };
export type Recurrente = {
  id: string; cliente_id: string; cliente: string; nombre: string; frecuencia: string; proxima: string | null; hasta: string | null;
  tipo_ncf: TipoFactura | null; lineas: LineaPlantilla[]; notas: string | null; activa: boolean; total: string; cliente_inactivo: boolean;
};

export const listarRecurrentes = (tx: Tx) => tx<Recurrente[]>`
  SELECT r.id, r.cliente_id, c.nombre AS cliente, r.nombre, r.frecuencia, to_char(r.proxima, 'YYYY-MM-DD') AS proxima,
         to_char(r.hasta, 'YYYY-MM-DD') AS hasta, r.tipo_ncf, r.lineas, r.notas, r.activa, cliente_inactivo_en_firma(r.cliente_id) AS cliente_inactivo,
         (SELECT COALESCE(sum((l->>'cantidad')::numeric * (l->>'precio')::numeric), 0)::numeric(18,2)::text FROM jsonb_array_elements(r.lineas) l) AS total
    FROM facturas_recurrentes r JOIN clientes c ON c.id = r.cliente_id
   ORDER BY r.activa DESC, r.proxima NULLS LAST, c.nombre`;

// La plantilla toma las líneas de una factura (cualquier estado; no cambia la factura).
export async function crearRecurrenteDesdeFactura(tx: Tx, d: {
  empresaId: string; facturaId: string; nombre: string; frecuencia: string; proxima: string | null; hasta: string | null;
}): Promise<string> {
  const [f] = await tx<{ cliente_id: string; tipo_ncf: string; notas: string | null; moneda: string }[]>`
    SELECT cliente_id, tipo_ncf, notas, moneda FROM facturas WHERE id = ${d.facturaId}`;
  if (!f || f.tipo_ncf === "B04" || f.tipo_ncf === "E34") throw new ErrorContable("La factura no existe");
  if (f.moneda !== "DOP") throw new ErrorContable("Por ahora las facturas recurrentes son en pesos");
  const lineas = await tx<LineaPlantilla[]>`
    SELECT l.servicio_id AS "servicioId", l.descripcion, l.cantidad::text AS cantidad, l.precio::text AS precio, l.unidad_id AS "unidadId",
           ARRAY(SELECT il.impuesto_id::text FROM impuestos_linea_factura il WHERE il.linea_id = l.id ORDER BY il.tipo NOT IN ('itbis', 'exento')) AS "impuestoIds"
      FROM lineas_factura l WHERE l.factura_id = ${d.facturaId} ORDER BY l.orden`;
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO facturas_recurrentes (empresa_id, cliente_id, nombre, frecuencia, proxima, hasta, tipo_ncf, lineas, notas)
    VALUES (${d.empresaId}, ${f.cliente_id}, ${d.nombre}, ${d.frecuencia}, ${d.frecuencia === "a_solicitud" ? null : d.proxima}, ${d.hasta},
            ${f.tipo_ncf}, ${tx.json(lineas as never)}, ${f.notas}) RETURNING id`;
  return id;
}

// Cantidad guardada como texto (numeric con 4 decimales) a diezmilésimas, sin pasar por números de coma flotante.
const cantidadDe = (t: string) => {
  const [e, dec = ""] = t.split(".");
  return BigInt(e) * 10000n + BigInt((dec + "0000").slice(0, 4));
};

const clienteInactivo = async (tx: Tx, clienteId: string) =>
  (await tx<{ x: boolean }[]>`SELECT cliente_inactivo_en_firma(${clienteId}) AS x`)[0].x;

async function borradorDePlantilla(tx: Tx, r: Recurrente, d: { empresaId: string; usuarioId: string }, fecha: string, periodo: string) {
  const [c] = await tx<ClienteFactura[]>`SELECT activo, rnc, ncf_predeterminado, dias_credito, tipo_ingreso FROM clientes WHERE id = ${r.cliente_id}`;
  if (!c?.activo) throw new ErrorContable("el cliente está inactivo");
  if (await clienteInactivo(tx, r.cliente_id)) throw new ErrorContable("el cliente está inactivo en la firma");
  const facturaId = await guardarBorradorFactura(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, clienteId: r.cliente_id, tipo: r.tipo_ncf ?? tipoHabitual(c), fecha,
    vence: vence(fecha, c.dias_credito), moneda: "DOP", tasa: 10000n, notas: r.notas, tipoIngreso: c.tipo_ingreso,
    lineas: r.lineas.map((l) => ({
      servicioId: l.servicioId, descripcion: l.descripcion, cantidad: cantidadDe(l.cantidad),
      precio: aCentavos(l.precio), impuestoIds: l.impuestoIds, unidadId: l.unidadId,
    })),
  });
  await tx`UPDATE facturas SET recurrente_id = ${r.id}, periodo = ${periodo} WHERE id = ${facturaId}`;
  return facturaId;
}

// Prepara los borradores de las plantillas que ya tocan (hasta 12 atrasadas por plantilla) y mueve su próxima fecha.
export async function prepararRecurrentes(tx: Tx, d: { empresaId: string; usuarioId: string; hoy: string }): Promise<Preparacion> {
  const r: Preparacion = { creadas: 0, yaEstaban: 0, gratis: [], errores: [], inactivos: [] };
  for (const p of await listarRecurrentes(tx)) {
    if (!p.activa || p.frecuencia === "a_solicitud" || !p.proxima) continue;
    let proxima = p.proxima;
    const dia = Number(p.proxima.slice(8));
    // Cliente inactivo: no se factura y la fecha avanza, para que al reactivarlo no salgan de golpe los meses en que no se le atendió.
    if (await clienteInactivo(tx, p.cliente_id)) {
      if (proxima <= d.hoy) r.inactivos.push(p.nombre);
      for (let n = 0; n < 600 && proxima <= d.hoy; n++) proxima = siguienteFecha(proxima, p.frecuencia, dia);
      if (proxima !== p.proxima) await tx`UPDATE facturas_recurrentes SET proxima = ${proxima} WHERE id = ${p.id}`;
      continue;
    }
    for (let n = 0; n < 12 && proxima <= d.hoy && (!p.hasta || proxima <= p.hasta); n++) {
      try {
        await tx.savepoint(async (sp) => {
          const [ya] = await sp`SELECT 1 FROM facturas WHERE recurrente_id = ${p.id} AND periodo = ${proxima} AND NOT anulada`;
          if (ya) r.yaEstaban++;
          else { await borradorDePlantilla(sp, p, d, proxima, proxima); r.creadas++; }
        });
      } catch (e) {
        r.errores.push(`${p.nombre}: ${e instanceof Error ? e.message : "no se pudo preparar"}`);
        break;
      }
      proxima = siguienteFecha(proxima, p.frecuencia, dia);
    }
    if (proxima !== p.proxima) await tx`UPDATE facturas_recurrentes SET proxima = ${proxima} WHERE id = ${p.id}`;
  }
  return r;
}

// Una plantilla «a solicitud» (o cualquiera) prepara su borrador al momento, con la fecha de hoy.
export async function prepararRecurrenteAhora(tx: Tx, d: { empresaId: string; usuarioId: string; recurrenteId: string; hoy: string }): Promise<string> {
  const [p] = (await listarRecurrentes(tx)).filter((x) => x.id === d.recurrenteId);
  if (!p?.activa) throw new ErrorContable("La plantilla no existe o está en pausa");
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM facturas WHERE recurrente_id = ${p.id} AND periodo LIKE ${d.hoy + "%"}`;
  return borradorDePlantilla(tx, p, d, d.hoy, n ? `${d.hoy}#${n + 1}` : `${d.hoy}#1`);
}

export const tituloPeriodo = nombrePeriodo;
