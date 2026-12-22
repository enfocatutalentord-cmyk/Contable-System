import Link from "next/link";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { PestanasClientes } from "../comun";
import { reporteDeClientes } from "./consulta";

export const metadata = { title: "Reportes de clientes · Empire Tax & Legal" };

export default async function ReportesClientes({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { fid } = await params;
  const r = await reporteDeClientes(fid, await searchParams);
  const ruta = `/firma/${fid}/clientes/reportes`;
  const consulta = new URLSearchParams({ ver: r.ver, desde: r.desde, hasta: r.hasta }).toString();
  return (
    <Pagina
      migas={[{ texto: "Clientes", href: `/firma/${fid}/clientes` }, { texto: "Reportes" }]}
      titulo="Reportes de clientes"
      acciones={<>
        <a className="ui-boton" href={`${ruta}/archivo?${consulta}&formato=excel`}>Excel</a>
        <a className="ui-boton" href={`${ruta}/archivo?${consulta}&formato=pdf`} target="_blank" rel="noreferrer">PDF</a>
      </>}
    >
      <PestanasClientes fid={fid} actual="reportes" admin={r.firma.administrador} />
      <nav className="ui-pastillas" aria-label="Reporte" style={{ marginBottom: 12 }}>
        {r.reportes.map(([k, t]) => <Link key={k} className="ui-pastilla" href={`${ruta}?ver=${k}`} aria-current={r.ver === k ? "true" : undefined}>{t}</Link>)}
      </nav>
      {r.ver === "nuevos" && (
        <form className="ui-filtros" aria-label="Fechas">
          <input type="hidden" name="ver" value={r.ver} />
          <RangoFechas desde={r.desde} hasta={r.hasta} />
          <button className="ui-boton">Ver</button>
        </form>
      )}
      <p className="sub">{r.filas.length} cliente{r.filas.length === 1 ? "" : "s"}</p>
      {r.filas.length === 0 ? <div className="ui-panel"><Vacio icono="usuarios" titulo="No hay clientes en este reporte" /></div> : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cliente</th><th>RNC</th><th>{r.columna}</th><th>Responsable</th></tr></thead>
            <tbody>
              {r.filas.map((f) => <tr key={f.id}><td><Link href={`/e/${f.id}`}>{f.nombre}</Link></td><td>{f.rnc}</td><td>{f.dato || "—"}</td><td>{f.responsable || "—"}</td></tr>)}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
