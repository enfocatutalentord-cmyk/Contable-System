import "server-only";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { ETAPAS, INSTITUCIONES, tramiteCerrado, type Etapa } from "@/lib/tramites";

export type Filtros = { desde?: string; hasta?: string; cliente?: string; de?: string; ante?: string; tipo?: string; ver?: string };
export type FilaReporte = {
  id: string; empresaId: string; cliente: string; tramite: string; institucion: string; responsable: string | null; etapa: Etapa; inicio: string; plazo: string; cerrado: string | null;
};

const fecha = (v: string | undefined, si: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v! : si);
export const GRUPOS = [["abiertos", "Abiertos"], ["vencidos", "Vencidos"], ["completados", "Completados"], ["cerrados", "Descartados y cancelados"]] as const;

// Los trámites que se trabajaron en el rango: los que empezaron o se cerraron en él, y los que siguen abiertos desde antes.
export async function reporteDeTramites(fid: string, q: Filtros) {
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const desde = fecha(q.desde, `${hoy.slice(0, 7)}-01`), hasta = fecha(q.hasta, hoy);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const todas: FilaReporte[] = (await Promise.all(clientes.filter((c) => !q.cliente || c.id === q.cliente).map(async (c) => (await conEmpresa(c.id, (tx) => tx<
    (Omit<FilaReporte, "empresaId" | "cliente"> & { responsable_id: string | null })[]>`
    SELECT t.id, t.tipo AS tramite, t.institucion, u.nombre AS responsable, t.responsable_id, t.etapa, to_char(t.fecha, 'YYYY-MM-DD') AS inicio,
           to_char(t.plazo, 'YYYY-MM-DD') AS plazo, to_char(t.cerrado_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS cerrado
      FROM tramites t LEFT JOIN usuarios u ON u.id = t.responsable_id
     WHERE t.fecha <= ${hasta}::date AND (t.estado = 'abierto' OR (t.cerrado_en AT TIME ZONE 'America/Santo_Domingo')::date >= ${desde}::date)
     ORDER BY t.fecha`)).map((t) => ({ ...t, empresaId: c.id, cliente: c.nombre }))))).flat()
    .filter((t) => (!q.de || (t as FilaReporte & { responsable_id: string | null }).responsable_id === q.de) && (!q.ante || t.institucion === q.ante));
  const tipos = [...new Set(todas.map((t) => t.tramite))].sort((a, b) => a.localeCompare(b));
  const filtradas = todas.filter((t) => !q.tipo || t.tramite === q.tipo).sort((a, b) => b.inicio.localeCompare(a.inicio));
  const enGrupo = (g: string, t: FilaReporte) => (g === "abiertos" ? !tramiteCerrado(t.etapa) : g === "vencidos" ? !tramiteCerrado(t.etapa) && t.plazo < hoy
    : g === "completados" ? t.etapa === "completado" : g === "cerrados" ? t.etapa === "descartado" || t.etapa === "cancelado" : true);
  return {
    firma, usuario, desde, hasta, clientes, equipo: await equipoDe(fid), tipos,
    cuentas: Object.fromEntries(GRUPOS.map(([g]) => [g, filtradas.filter((t) => enGrupo(g, t)).length])) as Record<string, number>,
    visibles: q.ver ? filtradas.filter((t) => enGrupo(q.ver!, t)) : filtradas,
    estado: (e: Etapa) => ETAPAS[e], ante: (i: string) => (i === "otra" ? "" : INSTITUCIONES[i] ?? i),
  };
}
