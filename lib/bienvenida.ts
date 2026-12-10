import { db } from "./db.ts";

// Reconstrucción 10c: la bienvenida del cliente nuevo. La firma escribe qué documentos pide (uno por línea) y cada cliente ve los
// que le tocan según su etapa y su tipo de negocio.

export const PARA = {
  todos: "A todos los clientes nuevos",
  prospecto: "Además, a quien todavía no ha firmado",
  fisica: "Además, a una persona física (negocio propio)",
  juridica: "Además, a una empresa (SRL u otra sociedad)",
} as const;
export type Para = keyof typeof PARA;
export const DIAS_DE_BIENVENIDA = 60;

export const lineas = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);

export async function listasDe(firmaId: string): Promise<Partial<Record<Para, string>>> {
  const f = await db()<{ para: Para; lista: string }[]>`SELECT para, lista FROM bienvenida_documentos WHERE firma_id = ${firmaId}`;
  return Object.fromEntries(f.map((x) => [x.para, x.lista]));
}

export async function guardarListas(firmaId: string, listas: Partial<Record<Para, string>>) {
  for (const para of Object.keys(PARA) as Para[]) {
    const lista = lineas(listas[para] ?? "").join("\n").slice(0, 3000);
    if (!lista) await db()`DELETE FROM bienvenida_documentos WHERE firma_id = ${firmaId} AND para = ${para}`;
    else await db()`INSERT INTO bienvenida_documentos (firma_id, para, lista) VALUES (${firmaId}, ${para}, ${lista})
                    ON CONFLICT (firma_id, para) DO UPDATE SET lista = EXCLUDED.lista`;
  }
}

// Lo que ve un cliente: nada si ya pasó su etapa de nuevo (60 días desde que empezó).
export async function documentosDeBienvenida(firmaId: string, empresaId: string, hoy: string): Promise<string[]> {
  const [e] = await db()<{ prospecto: boolean; persona: string | null; desde: string }[]>`
    SELECT estado_cliente = 'prospecto' AS prospecto, tipo_persona AS persona,
           to_char(COALESCE(fecha_inicio_contrato, (creada AT TIME ZONE 'America/Santo_Domingo')::date), 'YYYY-MM-DD') AS desde
      FROM empresas WHERE id = ${empresaId} AND firma_id = ${firmaId}`;
  if (!e || (!e.prospecto && (Date.parse(hoy) - Date.parse(e.desde)) / 86400000 > DIAS_DE_BIENVENIDA)) return [];
  const listas = await listasDe(firmaId);
  const tocan: Para[] = ["todos", ...(e.prospecto ? ["prospecto" as const] : []), e.persona === "fisica" ? "fisica" : "juridica"];
  return [...new Set(tocan.flatMap((p) => lineas(listas[p] ?? "")))];
}
