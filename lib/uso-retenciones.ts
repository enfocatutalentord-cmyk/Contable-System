import type { Tx } from "./db.ts";

// ¿Las pantallas de cobro de esta empresa piden las retenciones? Solo Empire las puede apagar (punto 11 del 12-dic); en las demás
// hacen falta siempre.
export async function usaRetenciones(tx: Tx, empresaId: string, empire: boolean): Promise<boolean> {
  if (!empire) return true;
  const [e] = await tx<{ usa: boolean }[]>`SELECT usa_retenciones AS usa FROM empresas WHERE id = ${empresaId}`;
  return !!e?.usa;
}
