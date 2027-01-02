import Link from "next/link";
import { Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { edicionesDe } from "@/lib/talleres";
import { ESTADOS, estadoVisible } from "@/lib/talleres-calculo";
import { empireDe, SinEmpire } from "../comun";
import { Asistencia, Certificados, Encuestas, Materiales, Tareas } from "./partes";

export const metadata = { title: "Asistencia, tareas y certificados · Empire Tax & Legal" };

const PARTES = { asistencia: "Asistencia", tareas: "Tareas y trabajos", encuestas: "Encuestas", certificados: "Certificados", materiales: "Materiales" } as const;

export default async function Aula({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ edicion?: string; parte?: string; dia?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const empresaId = await empireDe(fid);
  const titulo = "Asistencia, tareas y certificados";
  if (!empresaId) return <SinEmpire migas={[{ texto: "Laboratorio de Imperios" }, { texto: titulo }]} titulo={titulo} />;
  const ediciones = await conEmpresa(empresaId, (tx) => edicionesDe(tx));
  const base = `/firma/${fid}/talleres`;
  const hoy = hoyISO();
  const e = sp.edicion && esUuid(sp.edicion) ? ediciones.find((x) => x.id === sp.edicion) : undefined;

  if (!e) {
    return (
      <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: titulo }]} titulo={titulo} descripcion="Elige la fecha del taller.">
        {ediciones.length === 0 ? (
          <div className="ui-panel"><Vacio titulo="Todavía no hay fechas programadas" accion={<Link className="ui-boton primario" href={`${base}/programar`}>Programar fecha</Link>} /></div>
        ) : (
          <div className="tarjetas-banco">
            {ediciones.map((x) => {
              const estado = estadoVisible(x.estado, x.fechas, hoy);
              return (
                <Link key={x.id} href={`${base}/asistencia?edicion=${x.id}`} className="ui-panel tarjeta-taller">
                  <div className="cuerpo">
                    <h2>{x.taller}</h2>
                    <p><Chip tono={estado === "abierto" ? "ok" : estado === "en_curso" ? "info" : "neutro"}>{ESTADOS[estado]}</Chip> {x.nombre}{x.fechas[0] ? ` · ${verFecha(x.fechas[0])}` : ""}</p>
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </Pagina>
    );
  }

  const parte = sp.parte && sp.parte in PARTES ? (sp.parte as keyof typeof PARTES) : "asistencia";
  const propios = { fid, empresaId, edicion: e, base };
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: titulo, href: `${base}/asistencia` }, { texto: `${e.taller} · ${e.nombre}` }]}
      titulo={`${e.taller} · ${e.nombre}`} aLaVista descripcion={e.fechas.map(verFecha).join(", ")}
      acciones={<Link className="ui-boton" href={`${base}/asistencia`}>Cambiar de fecha</Link>}>
      <nav className="ui-pastillas" aria-label="Partes" style={{ marginBottom: 14 }}>
        {Object.entries(PARTES).map(([k, v]) => <Link key={k} className="ui-pastilla" aria-current={parte === k ? "true" : undefined} href={`${base}/asistencia?edicion=${e.id}&parte=${k}`}>{v}</Link>)}
      </nav>
      {parte === "asistencia" && <Asistencia {...propios} dia={sp.dia} />}
      {parte === "tareas" && <Tareas {...propios} />}
      {parte === "encuestas" && <Encuestas {...propios} />}
      {parte === "certificados" && <Certificados {...propios} />}
      {parte === "materiales" && <Materiales {...propios} />}
    </Pagina>
  );
}
