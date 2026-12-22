import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { verFecha } from "@/lib/montos";
import { INSTITUCIONES, TONO_TRAMITE } from "@/lib/tramites";
import { PestanasTramites } from "../pestanas";
import { GRUPOS, reporteDeTramites, type Filtros } from "./datos";

export const metadata = { title: "Reportes de trámites · Empire Tax & Legal" };

export default async function ReportesDeTramites({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Filtros> }) {
  const { fid } = await params;
  const q = await searchParams;
  const d = await reporteDeTramites(fid, q);
  const base = `/firma/${fid}/tramites/reportes`;
  const filtros = Object.fromEntries(Object.entries({ ...q, desde: d.desde, hasta: d.hasta }).filter(([, v]) => v)) as Record<string, string>;
  const direccion = (ver: string) => `${base}?${new URLSearchParams(Object.entries({ ...filtros, ver }).filter(([, v]) => v))}`;

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Trámites", href: `/firma/${fid}/tramites` }, { texto: "Reportes" }]} titulo="Reportes de trámites"
      acciones={<a className="ui-boton" href={`${base}/archivo?${new URLSearchParams(filtros)}`}>Descargar Excel</a>}>
      <PestanasTramites fid={fid} actual="reportes" administrador={d.firma.administrador} />
      <form className="ui-filtros" method="get">
        <RangoFechas desde={d.desde} hasta={d.hasta} />
        <label>Cliente<select name="cliente" defaultValue={q.cliente ?? ""}><option value="">Todos</option>{d.clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label>Institución<select name="ante" defaultValue={q.ante ?? ""}><option value="">Todas</option>{Object.entries(INSTITUCIONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Trámite<select name="tipo" defaultValue={q.tipo ?? ""}><option value="">Todos</option>{d.tipos.map((t) => <option key={t} value={t}>{t}</option>)}</select></label>
        <label>Responsable<select name="de" defaultValue={q.de ?? ""}><option value="">Todos</option>{d.equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <button type="submit" className="ui-boton">Ver</button>
        <Link className="ui-boton" href={base}>Quitar filtros</Link>
      </form>
      <Cifras>
        {GRUPOS.map(([g, nombre]) => <Cifra key={g} etiqueta={nombre} valor={d.cuentas[g]} href={direccion(q.ver === g ? "" : g)} activa={q.ver === g} tono={g === "vencidos" && d.cuentas[g] ? "peligro" : "neutro"} />)}
      </Cifras>
      {d.visibles.length === 0 ? (
        <div className="ui-panel"><Vacio icono="info" titulo="No hay trámites en ese rango" /></div>
      ) : (
        <div className="ui-panel">
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Trámite</th><th>Inicio</th><th>Entrega</th><th>Estado</th><th>Responsable</th></tr></thead>
              <tbody>
                {d.visibles.map((t) => (
                  <tr key={t.id}>
                    <td>{t.cliente}</td>
                    <td><Link href={`/firma/${fid}/tramites/${t.empresaId}/${t.id}`}>{t.tramite}</Link>{d.ante(t.institucion) && <div className="sub" style={{ margin: 0 }}>{d.ante(t.institucion)}</div>}</td>
                    <td>{verFecha(t.inicio)}</td>
                    <td>{verFecha(t.plazo)}</td>
                    <td><Chip tono={TONO_TRAMITE[t.etapa]}>{d.estado(t.etapa)}</Chip>{t.cerrado && <div className="sub" style={{ margin: 0 }}>{verFecha(t.cerrado)}</div>}</td>
                    <td>{t.responsable ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th colSpan={6}>Total: {d.visibles.length}</th></tr></tfoot>
            </table>
          </div>
        </div>
      )}
    </Pagina>
  );
}
