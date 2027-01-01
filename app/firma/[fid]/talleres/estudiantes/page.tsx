import Link from "next/link";
import { ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { deCentavos, verMonto } from "@/lib/montos";
import { empresasDe, estudiantesDe, inscripcionesDe } from "@/lib/talleres-inscripciones";
import { empireDe, SinEmpire } from "../comun";

export const metadata = { title: "Estudiantes y empresas · Empire Tax & Legal" };

export default async function Estudiantes({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const empresaId = await empireDe(fid);
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Estudiantes y empresas" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Estudiantes y empresas" />;
  const todas = await conEmpresa(empresaId, (tx) => inscripcionesDe(tx));
  const estudiantes = estudiantesDe(todas);
  const empresas = empresasDe(todas);
  const base = `/firma/${fid}/talleres`;
  return (
    <Pagina migas={migas} titulo="Estudiantes y empresas" descripcion="Quienes han pagado algún taller. Su historia queda guardada.">
      <div className="ui-pila">
        <Panel titulo="Estudiantes" total={estudiantes.length}>
          {estudiantes.length === 0 ? <Vacio titulo="Todavía no hay estudiantes" /> : (
            <ListaEstado>
              {estudiantes.map((e) => (
                <li key={e.id} className="t-neutro">
                  <Link className="ui-linea" href={`${base}/estudiantes/${e.id}`}>
                    <span className="nombre">{e.nombre}</span><span className="que">{e.talleres.join(", ")}</span><span className="fin">{e.telefono}</span>
                  </Link>
                </li>
              ))}
            </ListaEstado>
          )}
        </Panel>
        <Panel titulo="Empresas" total={empresas.length}>
          {empresas.length === 0 ? <p className="sub">Aparecen aquí cuando una empresa inscribe a alguien.</p> : empresas.map((e) => (
            <Panel key={e.rnc ?? e.nombre} titulo={e.nombre} total={`RD$ ${verMonto(deCentavos(e.pagado))}`}>
              <p className="sub">{e.rnc ? `RNC ${e.rnc}` : "Sin RNC"} · {e.participantes.length} {e.participantes.length === 1 ? "participante" : "participantes"}</p>
              <ul>
                {e.participantes.map((p) => (
                  <li key={p.id}><Link href={`${base}/interesados/${p.id}`}>{p.nombre}</Link> · {p.taller}{p.edicion ? ` · ${p.edicion}` : ""} · {p.facturas} {p.facturas === 1 ? "factura" : "facturas"}</li>
                ))}
              </ul>
            </Panel>
          ))}
        </Panel>
      </div>
    </Pagina>
  );
}
