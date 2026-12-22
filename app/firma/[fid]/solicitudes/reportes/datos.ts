import "server-only";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { conEmpresa, db } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { ESTADOS_SOLICITUD } from "@/lib/formularios";
import { aCentavos, deCentavos, hoyISO } from "@/lib/montos";

export type Filtros = { desde?: string; hasta?: string; cliente?: string; estado?: string; de?: string; tipo?: string; cobro?: string; pago?: string };
export type FilaReporte = {
  id: string; empresaId: string; cliente: string; solicitud: string; tipo: string; responsable: string | null; estado: string; recibida: string; cerrada: string | null;
  cobro: "iguala" | "pago" | ""; total: string | null; saldo: string | null;
};

const fecha = (v: string | undefined, si: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v ?? "") && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v! : si);
export const GRUPOS = [["recibidas", "Recibidas"], ["proceso", "En proceso"], ["realizadas", "Realizadas"], ["descartadas", "Descartadas"], ["canceladas", "Canceladas"]] as const;
const enGrupo = (g: string, s: FilaReporte) => (g === "proceso" ? !["entregada", "descartada", "cancelada"].includes(s.estado)
  : g === "realizadas" ? s.estado === "entregada" : g === "descartadas" ? s.estado === "descartada" : g === "canceladas" ? s.estado === "cancelada" : true);

// Las solicitudes que llegaron o se cerraron en el rango, con su factura (si la tiene) para saber si está pagada.
export async function reporteDeSolicitudes(fid: string, q: Filtros) {
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const desde = fecha(q.desde, `${hoy.slice(0, 7)}-01`), hasta = fecha(q.hasta, hoy);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`;
  const crudas = (await Promise.all(clientes.filter((c) => !q.cliente || c.id === q.cliente).map(async (c) => (await conEmpresa(c.id, (tx) => tx<{
    id: string; solicitud: string; responsable_id: string | null; responsable: string | null; estado: string; recibida: string; cerrada: string | null; cobro: string | null; factura_id: string | null;
  }[]>`
    SELECT s.id, COALESCE(NULLIF(s.servicio, ''), left(s.descripcion, 100)) AS solicitud, s.responsable_id, u.nombre AS responsable, s.estado, s.cobro, s.factura_id,
           to_char(s.creado AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS recibida,
           to_char(COALESCE(s.entregada_en, CASE WHEN s.estado IN ('descartada', 'cancelada') THEN s.creado END) AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS cerrada
      FROM solicitudes s LEFT JOIN usuarios u ON u.id = s.responsable_id
     WHERE (s.creado AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${desde}::date AND ${hasta}::date
        OR (s.entregada_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${desde}::date AND ${hasta}::date
     ORDER BY s.creado DESC`)).map((s) => ({ c, s })))) ).flat();

  const ids = crudas.map(({ s }) => s.factura_id).filter((x): x is string => !!x);
  const facturas = f?.propia && ids.length ? await conEmpresa(f.propia, (tx) => tx<{ id: string; total: string; saldo: string | null }[]>`
    SELECT f.id, f.total::text, s.saldo::text FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id WHERE f.id IN ${tx(ids)} AND NOT f.anulada`) : [];
  const porId = new Map(facturas.map((x) => [x.id, x]));

  const filas: FilaReporte[] = crudas
    .filter(({ s }) => (!q.de || s.responsable_id === q.de) && (!q.tipo || s.solicitud === q.tipo))
    .map(({ c, s }) => {
      const fa = s.factura_id ? porId.get(s.factura_id) : undefined;
      return {
        id: s.id, empresaId: c.id, cliente: c.nombre, solicitud: s.solicitud, tipo: s.solicitud, responsable: s.responsable, estado: s.estado, recibida: s.recibida, cerrada: s.cerrada,
        cobro: s.cobro === "iguala" ? "iguala" as const : s.cobro === "aparte" || fa ? "pago" as const : "" as const,
        total: fa?.total ?? null, saldo: fa ? fa.saldo ?? fa.total : null,
      };
    })
    .filter((s) => (!q.cobro || s.cobro === q.cobro) && (!q.pago || (q.pago === "saldo" ? Number(s.saldo ?? 0) > 0 : s.saldo !== null && Number(s.saldo) <= 0)));
  const cuentas = Object.fromEntries(GRUPOS.map(([g]) => [g, filas.filter((s) => enGrupo(g, s)).length])) as Record<string, number>;
  const visibles = q.estado ? filas.filter((s) => enGrupo(q.estado!, s)) : filas;
  const totales = {
    total: deCentavos(visibles.reduce((t, s) => t + aCentavos(s.total ?? "0"), 0n)),
    saldo: deCentavos(visibles.reduce((t, s) => t + aCentavos(s.saldo ?? "0"), 0n)),
  };
  return {
    firma, usuario, desde, hasta, clientes, equipo: await equipoDe(fid), tipos: [...new Set(crudas.map(({ s }) => s.solicitud))].sort((a, b) => a.localeCompare(b)),
    cuentas, visibles, totales, estadoTexto: (e: string) => ESTADOS_SOLICITUD[e],
  };
}
