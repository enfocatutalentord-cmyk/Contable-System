import Link from "next/link";
import { BotonImprimir } from "@/app/imprimir";
import { Pagina, Panel } from "@/app/ui/componentes";
import { fechaLarga } from "@/lib/agenda";
import { cobrosHechos, reporteDelDia, type FilaReporte } from "@/lib/agenda-auxiliar";
import { conEmpresa, conUsuario } from "@/lib/db";
import { entradasDeAgenda } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { base, cobrosDe, esDia } from "../datos";

export const metadata = { title: "Reporte del día · Empire Tax & Legal" };

// El reporte de un día, para verlo o imprimirlo. Cada quien el suyo; la administradora puede pedir el de otra persona.
export default async function Reporte({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ dia?: string; persona?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const b = await base(fid);
  const dia = esDia(sp.dia) && sp.dia! <= b.hoy ? sp.dia! : b.hoy;
  const persona = b.firma.administrador ? (b.personas.find((p) => p.id === sp.persona)?.id ?? b.usuario.id) : b.usuario.id;
  const nombre = b.personas.find((p) => p.id === persona)?.nombre ?? "";
  const r = await conUsuario(b.usuario.id, (tx) => reporteDelDia(tx, fid, persona, dia));
  const cobros = b.propia ? await conEmpresa(b.propia, async (tx) => [...await cobrosHechos(tx, persona, dia)]) : [];

  // Los de hoy cuadran con Mi agenda: también los pasos, entregas, solicitudes y cobros que siguen abiertos.
  const otros = dia !== b.hoy ? [] : [
    ...(await entradasDeAgenda({ firmaId: fid, persona, empresas: b.empresas, desde: dia, hasta: dia })).filter((x) => x.clase === "trabajo" || x.clase === "cita"),
    ...await cobrosDe(fid, b.propia, persona, b.hoy, dia, dia),
  ].filter((x) => !x.hecha && x.desde <= dia).map((x) => ({ id: x.id, titulo: x.clase === "cita" ? `Cita · ${x.titulo}` : x.titulo, cliente: x.cliente, comentario: null }));

  const filas = (titulo: string, lista: (FilaReporte & { extra?: string })[]) => (
    <Panel titulo={`${titulo} (${lista.length})`}>
      {lista.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nada.</p> : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {lista.map((f) => <li key={f.id}>{f.titulo}{f.cliente && ` · ${f.cliente}`}{f.extra && ` · ${f.extra}`}{f.comentario && <span className="sub"> · {f.comentario}</span>}</li>)}
        </ul>
      )}
    </Panel>
  );

  return (
    <Pagina
      migas={[{ texto: "Mi agenda", href: `/firma/${fid}/mi-agenda?dia=${dia}` }, { texto: "Reporte del día" }]}
      titulo={`Reporte del ${fechaLarga(dia)}`}
      descripcion={nombre}
      acciones={<><BotonImprimir className="ui-boton" /><Link className="ui-boton" href={`/firma/${fid}/mi-agenda?dia=${dia}`}>Volver</Link></>}
    >
      {b.firma.administrador && (
        <form method="get" className="ui-filtros no-imprimir" style={{ alignItems: "flex-end" }}>
          <label>Día<input type="date" name="dia" defaultValue={dia} max={b.hoy} /></label>
          <label>Persona<select name="persona" defaultValue={persona}>{b.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
          <button className="ui-boton">Ver</button>
        </form>
      )}
      <div className="ui-pila">
        {filas("Realizado", [...r.realizado, ...cobros])}
        {filas(dia === b.hoy ? "Pendiente" : "Quedó pendiente", [...r.pendiente, ...otros])}
        {filas("En espera", r.espera.map((f) => ({ ...f, extra: `hasta el ${verFecha(f.hasta)}` })))}
        {filas("Pasado a otro día", r.movido.map((f) => ({ ...f, extra: `del ${verFecha(f.de)} al ${verFecha(f.a)}` })))}
      </div>
    </Pagina>
  );
}
