import type { Tx } from "./db";
import type { Tabla } from "./exportar.ts";
import { verFecha } from "./montos.ts";

// Reportes de Tareas del mes (rediseño, entrega 8): de un rango de fechas, cuántas se hicieron a tiempo, cuántas tarde y cuántas faltan.

export type FilaTarea = { titulo: string; cliente: string | null; responsable: string | null; categoria: string; vence: string; hecha: string | null };
export type ResultadoTarea = "a_tiempo" | "tarde" | "atrasada" | "por_vencer";
export const RESULTADOS: Record<ResultadoTarea, string> = { a_tiempo: "Hecha a tiempo", tarde: "Hecha tarde", atrasada: "Atrasada", por_vencer: "Por vencer" };

export const resultadoDe = (t: Pick<FilaTarea, "vence" | "hecha">, hoy: string): ResultadoTarea =>
  t.hecha ? (t.hecha <= t.vence ? "a_tiempo" : "tarde") : t.vence < hoy ? "atrasada" : "por_vencer";

export const tareasEntre = (tx: Tx, firmaId: string, desde: string, hasta: string, f: { persona: string | null; cliente: string | null; categoria: string | null }) => tx<FilaTarea[]>`
  SELECT t.titulo, e.nombre AS cliente, r.nombre AS responsable, COALESCE(p.categoria, 'otras') AS categoria, to_char(t.hasta, 'YYYY-MM-DD') AS vence,
         to_char(t.hecha_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS hecha
    FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios r ON r.id = t.responsable_id LEFT JOIN plantillas_tarea p ON p.id = t.plantilla_id
   WHERE t.firma_id = ${firmaId} AND t.tipo = 'cronograma' AND NOT t.cancelada AND t.hasta BETWEEN ${desde}::date AND ${hasta}::date
     AND t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta)
     AND (${f.persona}::uuid IS NULL OR t.responsable_id = ${f.persona}::uuid)
     AND (${f.cliente}::uuid IS NULL OR t.empresa_id = ${f.cliente}::uuid)
     AND (${f.categoria}::text IS NULL OR COALESCE(p.categoria, 'otras') = ${f.categoria}::text)
   ORDER BY t.hasta, e.nombre NULLS FIRST, t.titulo`;

export type Conteo = Record<ResultadoTarea, number> & { total: number };
export function contar(filas: FilaTarea[], hoy: string): Conteo {
  const c: Conteo = { total: filas.length, a_tiempo: 0, tarde: 0, atrasada: 0, por_vencer: 0 };
  for (const t of filas) c[resultadoDe(t, hoy)]++;
  return c;
}

export function porGrupo(filas: FilaTarea[], grupo: (t: FilaTarea) => string, hoy: string): [string, Conteo][] {
  const m = new Map<string, FilaTarea[]>();
  for (const t of filas) m.set(grupo(t), [...(m.get(grupo(t)) ?? []), t]);
  return [...m].map(([k, v]): [string, Conteo] => [k, contar(v, hoy)]).sort((a, b) => a[0].localeCompare(b[0]));
}

export const tablaTareas = (filas: FilaTarea[], base: { empresa: string; detalle: string; generado: string }, hoy: string): Tabla => ({
  ...base, titulo: "Tareas del mes",
  columnas: [{ titulo: "Vence", ancho: 12 }, { titulo: "Tarea", ancho: 48 }, { titulo: "Cliente", ancho: 28 }, { titulo: "Responsable", ancho: 22 }, { titulo: "Cómo va", ancho: 16 }],
  filas: filas.map((t) => [verFecha(t.vence), t.titulo, t.cliente ?? "La firma", t.responsable ?? "Sin responsable", RESULTADOS[resultadoDe(t, hoy)]]),
});
