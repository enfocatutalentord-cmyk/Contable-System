import type { Tx } from "./db";

// Fecha de arranque de la firma (rediseño por menú, entrega A): desde cuándo se trabaja en el sistema. Lo periódico que vencía antes
// (declaraciones, tareas, reporte del mes) no se avisa. Sin fecha no se corta nada.
export const antesDelArranque = (vence: string, arranque: string | null) => !!arranque && vence < arranque;

// La de la firma de la empresa en curso (corre en conEmpresa).
export async function arranqueDeEmpresa(tx: Tx): Promise<string | null> {
  const [{ arranque }] = await tx<{ arranque: string | null }[]>`SELECT to_char(arranque_firma(), 'YYYY-MM-DD') AS arranque`;
  return arranque;
}
