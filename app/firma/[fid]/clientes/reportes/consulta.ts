import { notFound } from "next/navigation";
import { accesoFirma, pestanasDePropia, soloCliente } from "@/lib/acceso";
import { CATEGORIAS } from "@/lib/ficha";
import { clientesDeFirma, textoRnc } from "@/lib/firma";
import { cobrosPorCliente, enEstado, fichasIncompletas } from "@/lib/lista-clientes";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puedeVer } from "@/lib/pestanas";

const REPORTES_CLIENTES: [string, string][] = [
  ["nuevos", "Nuevos"], ["inactivos", "Inactivos"], ["iguala", "De iguala"], ["saldo", "Con saldo pendiente"], ["incompleta", "Ficha incompleta"],
];
const esDia = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

export async function reporteDeClientes(fid: string, sp: Record<string, string | undefined>) {
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const propia = firma.empresa_propia_id;
  const vePestanas = propia ? await pestanasDePropia(propia, usuario.id, firma.administrador) : false;
  const veMontos = !!propia && vePestanas !== false && puedeVer(vePestanas, "/cxc");
  const reportes = REPORTES_CLIENTES.filter(([k]) => k !== "saldo" || veMontos);
  const ver = reportes.find(([k]) => k === sp.ver)?.[0] ?? "nuevos";
  const desde = esDia(sp.desde) ? sp.desde! : `${hoy.slice(0, 4)}-01-01`;
  const hasta = esDia(sp.hasta) ? sp.hasta! : hoy;

  const todos = (await clientesDeFirma(fid, usuario.id, firma.administrador, true)).filter((c) => !c.propia);
  const activos = todos.filter((c) => enEstado(c, "activos") || enEstado(c, "cero"));
  const cobros = veMontos ? await cobrosPorCliente(propia!, hoy) : null;
  const faltas = ver === "incompleta" ? await fichasIncompletas(fid) : null;

  type Fila = { id: string; nombre: string; rnc: string; dato: string; responsable: string };
  const fila = (c: (typeof todos)[number], dato: string): Fila => ({ id: c.id, nombre: c.nombre, rnc: textoRnc(c), dato, responsable: c.responsable ?? "" });
  let filas: Fila[] = [], columna = "";
  if (ver === "nuevos") {
    columna = "Cliente desde";
    filas = todos.map((c) => [c, c.fecha_inicio_contrato ?? c.creada] as const)
      .filter(([c, f]) => c.estado_cliente !== "prospecto" && f >= desde && f <= hasta)
      .sort((a, b) => b[1].localeCompare(a[1])).map(([c, f]) => fila(c, verFecha(f)));
  } else if (ver === "inactivos") {
    columna = "Categoría";
    filas = todos.filter((c) => enEstado(c, "inactivos")).map((c) => fila(c, c.categoria ? CATEGORIAS[c.categoria] : ""));
  } else if (ver === "iguala") {
    columna = veMontos ? "Iguala al mes" : "Categoría";
    filas = activos.filter((c) => c.tipo_cliente === "iguala" && c.estado_cliente !== "prospecto").map((c) => {
      const x = cobros?.get(c.id);
      return fila(c, veMontos ? (x?.iguala ? `RD$${verMonto(x.iguala)}` : "Sin iguala puesta") : c.categoria ? CATEGORIAS[c.categoria] : "");
    });
  } else if (ver === "saldo") {
    columna = "Debe";
    filas = todos.map((c) => [c, aCentavos(cobros?.get(c.id)?.saldo ?? "0")] as const).filter(([, s]) => s > 0n)
      .sort((a, b) => (b[1] > a[1] ? 1 : -1)).map(([c]) => fila(c, `RD$${verMonto(cobros!.get(c.id)!.saldo)}`));
  } else {
    columna = "Qué le falta";
    filas = activos.filter((c) => c.estado_cliente !== "prospecto" && faltas!.get(c.id)?.length).map((c) => fila(c, faltas!.get(c.id)!.join(", ")));
  }
  return { firma, usuario, ver, desde, hasta, reportes, columna, filas, titulo: reportes.find(([k]) => k === ver)![1] };
}
