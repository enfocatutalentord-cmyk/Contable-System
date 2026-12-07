import { ErrorContable } from "./asientos.ts";
import { conEmpresa, type Tx } from "./db.ts";
import { DIA_DE_PAGO, DIA_MAXIMO, DIA_MINIMO, periodoDe, SERVICIOS_INCLUIDOS, sumarMeses } from "./igualas.ts";
import { guardarMensualidad } from "./igualas-db.ts";
import { aCentavos, deCentavos, hoyISO, leerMonto } from "./montos.ts";

// Las condiciones de un cliente (rediseño por menú, entrega B; reconstrucción, entrega 2a): su iguala, el día en que se le factura (del 25 al
// 30), hasta qué día paga, un cambio de monto programado, los servicios que incluye, si usa la aplicación y si paga el sistema (Vendario). Sin
// monto no se crea la iguala; la mensualidad del sistema puede ir sin iguala.
export type Condiciones = {
  iguala: { monto: string; servicioId: string; dia: number; inicio: string; incluidos: string[]; diaPago: number; cambio: { meses: number; monto: string } | null } | null;
  usaAplicacion: boolean;
  sistema?: string | null; // cargo mensual del sistema (Vendario), sin ITBIS
};

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const esUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function leerCondiciones(fd: FormData, hoy: string): Condiciones | string {
  const usaAplicacion = fd.get("cond_usa_aplicacion") === "on";
  const montoTxt = texto(fd, "cond_monto");
  const sistemaTxt = texto(fd, "cond_sistema_monto");
  let sistema: string | null = null;
  if (sistemaTxt) {
    const m = leerMonto(sistemaTxt);
    if (m === null || aCentavos(m) <= 0n) return "El cargo mensual del sistema no es un monto válido.";
    sistema = deCentavos(aCentavos(m));
  }
  const extra = sistema ? { sistema } : {};
  if (!montoTxt) return { iguala: null, usaAplicacion, ...extra };
  const monto = leerMonto(montoTxt);
  if (monto === null || aCentavos(monto) <= 0n) return "La iguala mensual no es un monto válido.";
  const servicioId = texto(fd, "cond_servicio");
  if (!esUuid(servicioId)) return "Elige el servicio que se factura en la iguala.";
  const dia = Number(texto(fd, "cond_dia") || DIA_MINIMO);
  if (!Number.isInteger(dia) || dia < DIA_MINIMO || dia > DIA_MAXIMO) return `Las igualas se facturan del ${DIA_MINIMO} al ${DIA_MAXIMO}.`;
  const inicio = texto(fd, "cond_inicio") || hoy;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(inicio) || Number.isNaN(Date.parse(`${inicio}T00:00:00Z`))) return "La fecha de inicio de la iguala no es válida.";
  const validos = new Set(SERVICIOS_INCLUIDOS.map(([k]) => k));
  const incluidos = fd.getAll("cond_incluidos").map(String).filter((k) => validos.has(k));
  const diaPago = Number(texto(fd, "cond_dia_pago") || DIA_DE_PAGO);
  if (!Number.isInteger(diaPago) || diaPago < 1 || diaPago > 30) return "El día de pago va del 1 al 30.";
  const mesesTxt = texto(fd, "cond_cambio_meses"), cambioTxt = texto(fd, "cond_cambio_monto");
  let cambio: { meses: number; monto: string } | null = null;
  if (mesesTxt || cambioTxt) {
    const meses = Number(mesesTxt), nuevo = leerMonto(cambioTxt);
    if (!Number.isInteger(meses) || meses < 1 || meses > 120) return "Para el cambio programado escribe después de cuántos meses (de 1 a 120).";
    if (nuevo === null || aCentavos(nuevo) <= 0n) return "Para el cambio programado escribe el monto nuevo.";
    cambio = { meses, monto: deCentavos(aCentavos(nuevo)) };
  }
  return { iguala: { monto: deCentavos(aCentavos(monto)), servicioId, dia, inicio, incluidos, diaPago, cambio }, usaAplicacion, ...extra };
}

// Corre en una transacción de dos empresas (conEmpresas): `en` cambia la empresa activa. Primero la ficha del cliente nuevo y después su
// iguala en la empresa que factura, donde la base ya lo dejó como cliente de facturación.
export async function guardarCondiciones(tx: Tx, en: (empresaId: string) => Promise<unknown>, d: {
  clienteEmpresaId: string; propiaId: string | null; condiciones: Condiciones;
}) {
  const { iguala, usaAplicacion, sistema } = d.condiciones;
  if (!iguala && !usaAplicacion && !sistema) return;
  await en(d.clienteEmpresaId);
  await tx`UPDATE empresas SET usa_aplicacion = ${usaAplicacion},
             tipo_cliente = COALESCE(${iguala ? "iguala" : null}, tipo_cliente),
             dia_facturacion = COALESCE(${iguala?.dia ?? null}, dia_facturacion),
             fecha_inicio_contrato = COALESCE(fecha_inicio_contrato, ${iguala?.inicio ?? null})
           WHERE id = ${d.clienteEmpresaId}`;
  if (!iguala && !sistema) return;
  if (!d.propiaId) throw new ErrorContable("Primero hay que elegir la empresa que factura (Contabilidad) para guardar la iguala.");
  await en(d.propiaId);
  const [c] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${d.clienteEmpresaId}`;
  if (!c) throw new ErrorContable("El cliente todavía no está en la facturación: guarda su ficha y crea la iguala en Igualas.");
  if (sistema) {
    const hoy = hoyISO();
    // Se cobra desde hoy, o desde que empieza el contrato si todavía no ha empezado.
    await guardarMensualidad(tx, {
      empresaId: d.propiaId, clienteId: c.id, monto: sistema, desde: iguala && iguala.inicio > hoy ? iguala.inicio : hoy,
      diaFacturacion: iguala?.dia ?? DIA_MINIMO, diaPago: iguala?.diaPago ?? DIA_DE_PAGO, activa: true, hoy,
    });
  }
  if (!iguala) return;
  const [s] = await tx<{ ok: boolean }[]>`SELECT true AS ok FROM servicios WHERE id = ${iguala.servicioId} AND activo`;
  if (!s) throw new ErrorContable("El servicio elegido no está en la lista de precios.");
  // «Los primeros 6 meses un monto»: el mes del inicio cuenta como el primero.
  const cambios = iguala.cambio ? [{ periodo: sumarMeses(periodoDe(iguala.inicio), iguala.cambio.meses), monto: iguala.cambio.monto }] : [];
  await tx`
    INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion, servicios_incluidos, dia_pago, cambios)
    VALUES (${d.propiaId}, ${c.id}, 'normal', ${iguala.servicioId}, ${iguala.monto}, ${iguala.inicio}, ${iguala.dia}, ${iguala.incluidos}, ${iguala.diaPago}, ${tx.json(cambios)})`;
}

// ¿Este cliente ya tiene una iguala activa en la empresa que factura?
export async function tieneIgualaActiva(propiaId: string | null, clienteEmpresaId: string): Promise<boolean> {
  if (!propiaId) return false;
  const filas = await conEmpresa(propiaId, (tx) => tx`
    SELECT 1 FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
     WHERE a.empresa_id = ${propiaId} AND c.empresa_vinculada_id = ${clienteEmpresaId} AND a.activo`);
  return filas.length > 0;
}

// «Pasar a fijo»: el esporádico o el de trabajo contrata la iguala y en ese momento se le ponen sus condiciones. Si ya tenía una iguala
// activa (se le había quitado el «fijo» en la ficha), basta con volver a marcarlo. Corre en conEmpresas.
export async function pasarAFijo(tx: Tx, en: (empresaId: string) => Promise<unknown>, d: {
  clienteEmpresaId: string; propiaId: string; condiciones: Condiciones | null; yaTieneIguala: boolean;
}) {
  if (d.yaTieneIguala) {
    await en(d.clienteEmpresaId);
    await tx`UPDATE empresas SET tipo_cliente = 'iguala' WHERE id = ${d.clienteEmpresaId}`;
    return;
  }
  if (!d.condiciones?.iguala) throw new ErrorContable("Escribe el monto de la iguala y elige el servicio.");
  await guardarCondiciones(tx, en, { clienteEmpresaId: d.clienteEmpresaId, propiaId: d.propiaId, condiciones: d.condiciones });
}
