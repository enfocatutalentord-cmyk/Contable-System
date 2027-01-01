import Link from "next/link";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verMonto } from "@/lib/montos";
import { edicionesDe, talleresDe } from "@/lib/talleres";
import { esReporteTaller, REPORTES_TALLER, tablaDeTaller } from "@/lib/talleres-reportes";
import { empireDe, SinEmpire } from "../comun";
import { leerFiltroTaller } from "./consulta";

export const metadata = { title: "Reportes de talleres · Empire Tax & Legal" };

export default async function Reportes({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const empresaId = await empireDe(fid);
  const titulo = "Reportes";
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: titulo }];
  if (!empresaId) return <SinEmpire migas={migas} titulo={titulo} />;
  const base = `/firma/${fid}/talleres/reportes`;
  const r = sp.r && esReporteTaller(sp.r) ? sp.r : null;

  if (!r) {
    return (
      <Pagina migas={migas} titulo={titulo}>
        <div className="tarjetas-banco">
          {Object.entries(REPORTES_TALLER).map(([clave, nombre]) => (
            <Link key={clave} href={`${base}?r=${clave}`} className="ui-panel tarjeta-taller"><div className="cuerpo"><h2>{nombre}</h2></div></Link>
          ))}
        </div>
      </Pagina>
    );
  }

  const filtro = leerFiltroTaller(sp);
  const d = await conEmpresa(empresaId, async (tx) => ({
    talleres: await talleresDe(tx), ediciones: await edicionesDe(tx), tabla: await tablaDeTaller(tx, r, filtro, hoyISO()),
  }));
  const consulta = new URLSearchParams({ r, ...(filtro.tallerId && { taller: filtro.tallerId }), ...(filtro.edicionId && { edicion: filtro.edicionId }), ...(filtro.desde && { desde: filtro.desde }), ...(filtro.hasta && { hasta: filtro.hasta }) }).toString();
  const texto = (v: unknown, n?: boolean) => (v === null || v === "" ? "" : n && typeof v === "string" ? verMonto(v) : String(v));
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: titulo, href: base }, { texto: REPORTES_TALLER[r] }]} titulo={REPORTES_TALLER[r]}
      acciones={<><a className="ui-boton" href={`${base}/archivo?${consulta}&formato=xlsx`}>Excel</a><a className="ui-boton" href={`${base}/archivo?${consulta}&formato=pdf`} target="_blank">PDF</a></>}>
      <form className="fila" action={base}>
        <input type="hidden" name="r" value={r} />
        <label>Taller<select name="taller" defaultValue={filtro.tallerId ?? ""}><option value="">Todos</option>{d.talleres.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select></label>
        <label>Edición<select name="edicion" defaultValue={filtro.edicionId ?? ""}><option value="">Todas</option>{d.ediciones.map((e) => <option key={e.id} value={e.id}>{e.taller} · {e.nombre}</option>)}</select></label>
        <label>Desde<input type="date" name="desde" defaultValue={filtro.desde ?? ""} /></label>
        <label>Hasta<input type="date" name="hasta" defaultValue={filtro.hasta ?? ""} /></label>
        <button className="ui-boton">Ver</button>
      </form>
      {d.tabla.filas.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="No hay nada con esos filtros" /></div>
      ) : (
        <div className="ui-tabla tabla-apilada">
          <table>
            <thead><tr>{d.tabla.columnas.map((c) => <th key={c.titulo} className={c.num ? "num" : undefined}>{c.titulo}</th>)}</tr></thead>
            <tbody>
              {d.tabla.filas.map((f, i) => <tr key={i}>{f.map((v, j) => <td key={j} data-titulo={d.tabla.columnas[j].titulo} className={d.tabla.columnas[j].num ? "num" : undefined}>{texto(v, d.tabla.columnas[j].num)}</td>)}</tr>)}
            </tbody>
            {d.tabla.totales && <tfoot><tr>{d.tabla.totales.map((v, j) => <td key={j} data-titulo={d.tabla.columnas[j].titulo} className={d.tabla.columnas[j].num ? "num" : undefined}>{v === null || v === "" ? null : <strong>{texto(v, d.tabla.columnas[j].num)}</strong>}</td>)}</tr></tfoot>}
          </table>
        </div>
      )}
    </Pagina>
  );
}
