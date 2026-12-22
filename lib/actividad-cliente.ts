import type { Tx } from "./db.ts";

// Rediseño, entrega 9: la bitácora, los documentos subidos y las citas de un cliente en una sola línea de tiempo.

export const FILTROS_ACTIVIDAD: [string, string][] = [
  ["tareas", "Tareas del mes"], ["solicitudes", "Solicitudes"], ["tramites", "Trámites"], ["envios", "Envíos"], ["documentos", "Documentos"], ["citas", "Citas"], ["otras", "Otras"],
];
const GRUPO_DE: Record<string, string> = {
  solicitud: "solicitudes", solicitud_entrega: "solicitudes", nota_solicitud: "solicitudes", tramite: "tramites", tramite_cierre: "tramites",
  nota_tramite: "tramites", paso_tramite: "tramites", mensaje: "envios", correo: "envios", firma: "envios", firma_rechazo: "envios",
};

export type Movimiento = { clave: string; fecha: string; grupo: string; que: string; quien: string | null; enlace: string | null };

// Corre en conEmpresa (la del cliente).
export async function actividadDelCliente(tx: Tx, d: { desde: string; hasta: string; conDocumentos: boolean }): Promise<Movimiento[]> {
  const gestiones = await tx<{ id: string; fecha: string; origen: string; que: string; quien: string | null }[]>`
    SELECT g.id, to_char(g.fecha, 'YYYY-MM-DD') AS fecha, g.origen, g.descripcion AS que, u.nombre AS quien
      FROM gestiones g LEFT JOIN usuarios u ON u.id = g.responsable_id
     WHERE g.fecha BETWEEN ${d.desde}::date AND ${d.hasta}::date ORDER BY g.creado DESC`;
  const documentos = d.conDocumentos ? await tx<{ id: string; empresa: string; fecha: string; que: string; quien: string | null }[]>`
    SELECT x.id, x.empresa_id AS empresa, to_char(x.subido_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha, x.nombre AS que, u.nombre AS quien
      FROM documentos x LEFT JOIN usuarios u ON u.id = x.subido_por
     WHERE x.entidad = 'expediente' AND NOT x.eliminado AND (x.subido_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${d.desde}::date AND ${d.hasta}::date
     ORDER BY x.subido_en DESC` : [];
  const citas = await tx<{ id: string; fecha: string; que: string; estado: string }[]>`
    SELECT id, to_char(fecha, 'YYYY-MM-DD') AS fecha, titulo AS que, estado FROM citas WHERE fecha BETWEEN ${d.desde}::date AND ${d.hasta}::date ORDER BY fecha DESC, hora DESC`;
  return [
    ...gestiones.map((g): Movimiento => {
      const fija = g.que.startsWith("Tarea del cronograma: ");
      return { clave: `g${g.id}`, fecha: g.fecha, grupo: fija ? "tareas" : GRUPO_DE[g.origen] ?? "otras", que: fija ? g.que.slice("Tarea del cronograma: ".length) : g.que, quien: g.quien, enlace: null };
    }),
    ...documentos.map((x): Movimiento => ({ clave: `d${x.id}`, fecha: x.fecha, grupo: "documentos", que: x.que, quien: x.quien, enlace: `/e/${x.empresa}/documentos/${x.id}` })),
    ...citas.map((c): Movimiento => ({ clave: `c${c.id}`, fecha: c.fecha, grupo: "citas", que: `${c.que}${c.estado === "programada" ? "" : ` (${c.estado})`}`, quien: null, enlace: null })),
  ].sort((a, b) => b.fecha.localeCompare(a.fecha));
}
