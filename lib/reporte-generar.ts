import type { Tx } from "./db";
import { armarReporte, huellaReporte } from "./reporte-mensual.ts";

// Guarda el reporte del mes tal como está (queda «Listo»). Devuelve false si ya estaba generado o enviado. Corre en conEmpresa.
export async function generarReporte(tx: Tx, empresaId: string, periodo: string, usuarioId: string, hoy: string): Promise<boolean> {
  await tx`INSERT INTO reportes_mensuales (empresa_id, periodo) VALUES (${empresaId}, ${periodo}) ON CONFLICT (empresa_id, periodo) DO NOTHING`;
  const [r] = await tx<{ id: string; estado: string }[]>`SELECT id, estado FROM reportes_mensuales WHERE periodo = ${periodo} FOR UPDATE`;
  if (r.estado === "aprobado" || r.estado === "enviado") return false;
  const datos = await armarReporte(tx, empresaId, periodo, hoy);
  await tx`UPDATE reportes_mensuales SET estado = 'aprobado', datos = ${tx.json(datos)}, huella = ${huellaReporte(datos)},
             aprobado_por = ${usuarioId}, aprobado_en = now(), revisado_por = COALESCE(revisado_por, ${usuarioId}), revisado_en = COALESCE(revisado_en, now())
           WHERE id = ${r.id}`;
  return true;
}
