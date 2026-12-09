import { db, type Tx } from "./db.ts";
import { esPeriodo } from "./igualas.ts";

// Reconstrucción 5c: «el reporte del mes se envía al cobrar». Si el del mes de la iguala ya está aprobado, va en el mismo enlace del cobro;
// si no, el cobro sale igual. El reporte vive en la empresa del cliente y la factura en la que factura.

export type ReporteDelCobro = { empresaId: string; reporteId: string; periodo: string };

export async function reporteDelCobro(propiaId: string, facturaId: string): Promise<ReporteDelCobro | null> {
  // Conexión dueña: cada tabla se filtra por su empresa.
  const [f] = await db()<{ empresa: string; periodo: string | null }[]>`
    SELECT c.empresa_vinculada_id AS empresa, f.periodo
      FROM facturas f JOIN clientes c ON c.id = f.cliente_id AND c.empresa_id = f.empresa_id
      JOIN empresas p ON p.id = f.empresa_id JOIN empresas e ON e.id = c.empresa_vinculada_id AND e.firma_id = p.firma_id
     WHERE f.id = ${facturaId} AND f.empresa_id = ${propiaId} AND (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL)`;
  if (!f?.periodo || !esPeriodo(f.periodo)) return null;
  const [r] = await db()<{ id: string }[]>`
    SELECT id FROM reportes_mensuales WHERE empresa_id = ${f.empresa} AND periodo = ${f.periodo} AND estado IN ('aprobado', 'enviado') AND datos IS NOT NULL`;
  return r ? { empresaId: f.empresa, reporteId: r.id, periodo: f.periodo } : null;
}

// Cambia, dentro de la misma transacción, a la empresa del cliente para tocar su reporte y vuelve.
async function enElCliente(tx: Tx, empresaId: string, fn: () => PromiseLike<unknown>) {
  const [{ antes }] = await tx<{ antes: string }[]>`SELECT current_setting('app.empresa_id', true) AS antes`;
  await tx`SELECT set_config('app.empresa_id', ${empresaId}, true)`;
  await fn();
  await tx`SELECT set_config('app.empresa_id', ${antes}, true)`;
}

export const marcarReporteEnviado = (tx: Tx, r: ReporteDelCobro) => enElCliente(tx, r.empresaId, () =>
  tx`UPDATE reportes_mensuales SET estado = 'enviado', enviado_en = now() WHERE id = ${r.reporteId} AND empresa_id = ${r.empresaId} AND estado = 'aprobado'`);

// Al deshacer el envío del cobro: vuelve a «aprobado» si el reporte no salió además por su cuenta.
export const devolverReporte = (tx: Tx, r: ReporteDelCobro) => enElCliente(tx, r.empresaId, () => tx`
  UPDATE reportes_mensuales SET estado = 'aprobado', enviado_en = NULL
   WHERE id = ${r.reporteId} AND empresa_id = ${r.empresaId} AND estado = 'enviado'
     AND NOT EXISTS (SELECT 1 FROM mensajes_enviados m WHERE m.empresa_id = ${r.empresaId} AND m.ref_tipo = 'reporte' AND m.ref_id = ${r.reporteId})`);
