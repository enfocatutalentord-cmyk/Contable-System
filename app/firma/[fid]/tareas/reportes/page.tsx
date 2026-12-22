import { notFound } from "next/navigation";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { Descargar } from "@/app/descargar";
import { soloCliente } from "@/lib/acceso";
import { clientesDeFirma } from "@/lib/firma";
import { verFecha } from "@/lib/montos";
import { CATEGORIAS_TAREA } from "@/lib/tareas";
import { contar, porGrupo, type Conteo } from "@/lib/tareas-reporte";
import { PestanasTareas } from "../comun";
import { consultaReporte, type FiltrosReporte } from "./consulta";

export const metadata = { title: "Reporte de tareas · Empire Tax & Legal" };

export default async function ReporteTareas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<FiltrosReporte> }) {
  const { fid } = await params;
  const { firma, usuario, equipo, hoy, desde, hasta, persona, cliente, tipo, filas } = await consultaReporte(fid, await searchParams);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia && c.activa);
  const c = contar(filas, hoy);
  const q = new URLSearchParams({ desde, hasta, persona, cliente, tipo }).toString();
  return (
    <Pagina
      migas={[{ texto: "Firma" }, { texto: "Tareas del mes", href: `/firma/${fid}/tareas` }, { texto: "Reportes" }]}
      titulo="Reporte de tareas"
      descripcion={`Las tareas que vencían del ${verFecha(desde)} al ${verFecha(hasta)}.`}
      aLaVista
      acciones={filas.length ? <Descargar href={`/firma/${fid}/tareas/reportes/archivo?${q}`} /> : undefined}
    >
      <PestanasTareas fid={fid} actual="reportes" administrador={firma.administrador} />
      <form method="get" className="ui-filtros" aria-label="Filtros">
        <RangoFechas desde={desde} hasta={hasta} />
        {firma.administrador && (
          <label>Persona
            <select name="persona" defaultValue={persona}>
              <option value="">Todo el equipo</option>
              {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
        )}
        <label>Cliente
          <select name="cliente" defaultValue={cliente}>
            <option value="">Todos</option>
            {clientes.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
          </select>
        </label>
        <label>Tipo de tarea
          <select name="tipo" defaultValue={tipo}>
            <option value="">Todos</option>
            {Object.entries(CATEGORIAS_TAREA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button className="ui-boton" type="submit">Ver</button>
      </form>
      <Cifras>
        <Cifra etiqueta="Tareas" valor={c.total} />
        <Cifra etiqueta="Hechas a tiempo" valor={c.a_tiempo} tono={c.a_tiempo ? "ok" : "neutro"} />
        <Cifra etiqueta="Hechas tarde" valor={c.tarde} tono={c.tarde ? "aviso" : "neutro"} />
        <Cifra etiqueta="Atrasadas" valor={c.atrasada} tono={c.atrasada ? "peligro" : "neutro"} />
      </Cifras>
      {filas.length === 0 ? <div className="ui-panel"><Vacio icono="check" titulo="No hay tareas en esas fechas" /></div> : (
        <div className="ui-pila">
          <Tabla titulo="Por persona" grupos={porGrupo(filas, (t) => t.responsable ?? "Sin responsable", hoy)} />
          <Tabla titulo="Por cliente" grupos={porGrupo(filas, (t) => t.cliente ?? "La firma", hoy)} />
        </div>
      )}
    </Pagina>
  );
}

function Tabla({ titulo, grupos }: { titulo: string; grupos: [string, Conteo][] }) {
  return (
    <Panel titulo={titulo}>
      <div className="ui-tabla"><table>
        <thead><tr><th>{titulo.replace("Por ", "")}</th><th className="num">Tareas</th><th className="num">A tiempo</th><th className="num">Tarde</th><th className="num">Atrasadas</th><th className="num">Por vencer</th></tr></thead>
        <tbody>{grupos.map(([n, c]) => <tr key={n}><td>{n}</td><td className="num">{c.total}</td><td className="num">{c.a_tiempo}</td><td className="num">{c.tarde}</td><td className="num">{c.atrasada}</td><td className="num">{c.por_vencer}</td></tr>)}</tbody>
      </table></div>
    </Panel>
  );
}
