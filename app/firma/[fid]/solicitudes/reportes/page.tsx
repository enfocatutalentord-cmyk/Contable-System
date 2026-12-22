import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { accesoEmpresa } from "@/lib/acceso";
import { listarRealizadas } from "@/lib/formularios";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { TONO_SOLICITUD } from "@/lib/solicitudes";
import { periodoRealizadas, SolicitudesRealizadas } from "@/app/solicitudes-realizadas";
import { PestanasSolicitudes } from "../pestanas";
import { GRUPOS, reporteDeSolicitudes, type Filtros } from "./datos";

export const metadata = { title: "Reportes de solicitudes · Empire Tax & Legal" };

export default async function ReportesDeSolicitudes({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Filtros & { dia?: string }> }) {
  const { fid } = await params;
  const q = await searchParams;
  const d = await reporteDeSolicitudes(fid, q);
  const base = `/firma/${fid}/solicitudes/reportes`;
  const filtros = Object.fromEntries(Object.entries({ ...q, desde: d.desde, hasta: d.hasta, dia: undefined }).filter(([, v]) => v)) as Record<string, string>;
  const direccion = (estado: string) => `${base}?${new URLSearchParams({ ...filtros, estado })}`;

  // Las completadas de un día o un mes, con su PDF y la corrección de la fecha (lo de antes, ahora aquí).
  const periodo = periodoRealizadas(q.dia);
  const realizadas = (await Promise.all(d.clientes.map(async (c) => {
    const lista = await conEmpresa(c.id, (tx) => listarRealizadas(tx, periodo.desde, periodo.hasta));
    if (!lista.length) return [];
    const { permisos } = await accesoEmpresa(c.id);
    return lista.map((s) => ({
      id: s.id, empresaId: c.id, cliente: c.nombre, titulo: s.servicio ? `${s.servicio}: ${s.descripcion}` : s.descripcion, entregada: s.entregada,
      edita: puede(permisos, "registrar"), pdf: puede(permisos, "exportar"),
    }));
  }))).flat().sort((a, b) => b.entregada.localeCompare(a.entregada));

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Solicitudes", href: `/firma/${fid}/solicitudes` }, { texto: "Reportes" }]} titulo="Reportes de solicitudes"
      acciones={<a className="ui-boton" href={`${base}/archivo?${new URLSearchParams(filtros)}`}>Descargar Excel</a>}>
      <PestanasSolicitudes fid={fid} actual="reportes" administrador={d.firma.administrador} />
      <form className="ui-filtros" method="get">
        <RangoFechas desde={d.desde} hasta={d.hasta} />
        <label>Cliente<select name="cliente" defaultValue={q.cliente ?? ""}><option value="">Todos</option>{d.clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label>Responsable<select name="de" defaultValue={q.de ?? ""}><option value="">Todos</option>{d.equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <label>Tipo<select name="tipo" defaultValue={q.tipo ?? ""}><option value="">Todos</option>{d.tipos.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>Cobro<select name="cobro" defaultValue={q.cobro ?? ""}><option value="">Todos</option><option value="iguala">Parte de la iguala</option><option value="pago">De pago</option></select></label>
        <label>Pago<select name="pago" defaultValue={q.pago ?? ""}><option value="">Todos</option><option value="pagada">Pagadas</option><option value="saldo">Con saldo</option></select></label>
        <button type="submit" className="ui-boton">Ver</button>
        <Link className="ui-boton" href={base}>Quitar filtros</Link>
      </form>
      <Cifras>
        {GRUPOS.map(([g, nombre]) => <Cifra key={g} etiqueta={nombre} valor={d.cuentas[g]} href={direccion(q.estado === g ? "" : g)} activa={q.estado === g} />)}
      </Cifras>
      <div className="ui-pila">
        {d.visibles.length === 0 ? (
          <div className="ui-panel"><Vacio icono="info" titulo="No hay solicitudes en ese rango" /></div>
        ) : (
          <div className="ui-panel">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th>Solicitud</th><th>Recibida</th><th>Estado</th><th>Responsable</th><th className="num">Facturado</th><th className="num">Saldo</th></tr></thead>
                <tbody>
                  {d.visibles.map((s) => (
                    <tr key={s.id}>
                      <td>{s.cliente}</td>
                      <td><Link href={`/e/${s.empresaId}/solicitudes/${s.id}`}>{s.solicitud}</Link>{s.cobro === "iguala" && <div className="sub" style={{ margin: 0 }}>Parte de la iguala</div>}</td>
                      <td>{verFecha(s.recibida)}</td>
                      <td><Chip tono={TONO_SOLICITUD[s.estado]}>{d.estadoTexto(s.estado)}</Chip></td>
                      <td>{s.responsable ?? "—"}</td>
                      <td className="num">{s.total ? verMonto(s.total) : "—"}</td>
                      <td className="num">{s.saldo ? verMonto(s.saldo) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th colSpan={5}>Total ({d.visibles.length})</th><th className="num">{verMonto(d.totales.total)}</th><th className="num">{verMonto(d.totales.saldo)}</th></tr></tfoot>
              </table>
            </div>
          </div>
        )}
        <SolicitudesRealizadas lista={realizadas} dia={periodo.dia} base={base} />
      </div>
    </Pagina>
  );
}
