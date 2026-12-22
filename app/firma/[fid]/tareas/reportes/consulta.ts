import { accesoFirma, esUuid } from "@/lib/acceso";
import { equipoDe } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { CATEGORIAS_TAREA } from "@/lib/tareas";
import { conUsuario } from "@/lib/db";
import { tareasEntre } from "@/lib/tareas-reporte";

export type FiltrosReporte = { desde?: string; hasta?: string; persona?: string; cliente?: string; tipo?: string };
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

// La pantalla y la descarga usan la misma consulta. Quien no administra ve solo lo suyo.
export async function consultaReporte(fid: string, sp: FiltrosReporte) {
  const { firma, usuario } = await accesoFirma(fid, false);
  const hoy = hoyISO();
  const desde = FECHA.test(sp.desde ?? "") ? sp.desde! : `${hoy.slice(0, 7)}-01`;
  const hasta = FECHA.test(sp.hasta ?? "") ? sp.hasta! : new Date(Date.UTC(Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const equipo = await equipoDe(fid);
  const persona = firma.administrador ? (equipo.some((p) => p.id === sp.persona) ? sp.persona! : "") : usuario.id;
  const cliente = sp.cliente && esUuid(sp.cliente) ? sp.cliente : "";
  const tipo = sp.tipo && sp.tipo in CATEGORIAS_TAREA ? sp.tipo : "";
  const filas = await conUsuario(usuario.id, (tx) => tareasEntre(tx, fid, desde, hasta, { persona: persona || null, cliente: cliente || null, categoria: tipo || null }));
  return { firma, usuario, equipo, hoy, desde, hasta, persona, cliente, tipo, filas };
}
