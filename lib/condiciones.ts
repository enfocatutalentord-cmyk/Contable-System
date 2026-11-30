import { ErrorContable } from "./asientos.ts";
import type { Tx } from "./db";
import { DIA_MAXIMO, DIA_MINIMO, SERVICIOS_INCLUIDOS } from "./igualas.ts";
import { aCentavos, deCentavos, leerMonto } from "./montos.ts";

// Las condiciones de un cliente al crearlo (rediseño por menú, entrega B): su iguala, el día en que se le factura (del 25 al 30), los
// servicios que incluye y si usa la aplicación. Todo es opcional; sin monto no se crea la iguala.
export type Condiciones = {
  iguala: { monto: string; servicioId: string; dia: number; inicio: string; incluidos: string[] } | null;
  usaAplicacion: boolean;
};

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const esUuid = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export function leerCondiciones(fd: FormData, hoy: string): Condiciones | string {
  const usaAplicacion = fd.get("cond_usa_aplicacion") === "on";
  const montoTxt = texto(fd, "cond_monto");
  if (!montoTxt) return { iguala: null, usaAplicacion };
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
  return { iguala: { monto: deCentavos(aCentavos(monto)), servicioId, dia, inicio, incluidos }, usaAplicacion };
}

// Corre en una transacción de dos empresas (conEmpresas): `en` cambia la empresa activa. Primero la ficha del cliente nuevo y después su
// iguala en la empresa que factura, donde la base ya lo dejó como cliente de facturación.
export async function guardarCondiciones(tx: Tx, en: (empresaId: string) => Promise<unknown>, d: {
  clienteEmpresaId: string; propiaId: string | null; condiciones: Condiciones;
}) {
  const { iguala, usaAplicacion } = d.condiciones;
  if (!iguala && !usaAplicacion) return;
  await en(d.clienteEmpresaId);
  await tx`UPDATE empresas SET usa_aplicacion = ${usaAplicacion},
             tipo_cliente = COALESCE(${iguala ? "iguala" : null}, tipo_cliente),
             dia_facturacion = COALESCE(${iguala?.dia ?? null}, dia_facturacion),
             fecha_inicio_contrato = COALESCE(fecha_inicio_contrato, ${iguala?.inicio ?? null})
           WHERE id = ${d.clienteEmpresaId}`;
  if (!iguala) return;
  if (!d.propiaId) throw new ErrorContable("Primero hay que elegir la empresa que factura (Contabilidad) para guardar la iguala.");
  await en(d.propiaId);
  const [c] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${d.clienteEmpresaId}`;
  if (!c) throw new ErrorContable("El cliente todavía no está en la facturación: guarda su ficha y crea la iguala en Igualas.");
  const [s] = await tx<{ ok: boolean }[]>`SELECT true AS ok FROM servicios WHERE id = ${iguala.servicioId} AND activo`;
  if (!s) throw new ErrorContable("El servicio elegido no está en la lista de precios.");
  await tx`
    INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion, servicios_incluidos)
    VALUES (${d.propiaId}, ${c.id}, 'normal', ${iguala.servicioId}, ${iguala.monto}, ${iguala.inicio}, ${iguala.dia}, ${iguala.incluidos})`;
}
