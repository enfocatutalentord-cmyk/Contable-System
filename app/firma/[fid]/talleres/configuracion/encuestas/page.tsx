import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { talleresDe } from "@/lib/talleres";
import { encuestaDe, LETRAS, type Pregunta } from "@/lib/talleres-encuestas";
import { preguntaAccion, quitarPreguntaAccion, resultadoAccion, subirEncuestaAccion } from "../../../../aula-acciones";
import { empireDe, SinEmpire } from "../../comun";

export const metadata = { title: "Encuestas de los talleres · Empire Tax & Legal" };

function CamposPregunta({ p }: { p?: Pregunta }) {
  return (
    <>
      <label>Pregunta<input name="texto" required maxLength={300} defaultValue={p?.texto} /></label>
      {LETRAS.map((l) => <label key={l}>Opción {l}<input name={l} maxLength={200} defaultValue={p?.opciones[l] ?? ""} /></label>)}
    </>
  );
}

export default async function ConfigEncuestas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ taller?: string }> }) {
  const { fid } = await params;
  const { taller } = await searchParams;
  const empresaId = await empireDe(fid);
  const base = `/firma/${fid}/talleres/configuracion`;
  const migas = [{ texto: "Laboratorio de Imperios" }, { texto: "Configuración de talleres", href: base }, { texto: "Encuestas" }];
  if (!empresaId) return <SinEmpire migas={migas} titulo="Encuestas" />;
  const d = await conEmpresa(empresaId, async (tx) => {
    const talleres = await talleresDe(tx);
    const t = talleres.find((x) => x.id === taller && esUuid(x.id));
    return { talleres, t, q: t ? await encuestaDe(tx, t.id) : null };
  });
  return (
    <Pagina migas={migas} titulo={d.t ? `Encuesta de ${d.t.nombre}` : "Encuestas de los talleres"} descripcion="Una encuesta por taller. La letra que más se repite decide el resultado.">
      <nav className="ui-pastillas" aria-label="Taller" style={{ marginBottom: 14 }}>
        {d.talleres.map((x) => <Link key={x.id} className="ui-pastilla" aria-current={d.t?.id === x.id ? "true" : undefined} href={`${base}/encuestas?taller=${x.id}`}>{x.nombre}</Link>)}
      </nav>
      {!d.t ? <div className="ui-panel"><Vacio titulo={d.talleres.length ? "Elige un taller" : "Primero crea un taller"} /></div> : (
        <div className="ui-pila">
          <Panel titulo="Preguntas" total={d.q?.preguntas.length ?? 0}>
            {d.q?.preguntas.map((p, n) => (
              <Panel key={`${n}-${p.texto}`} titulo={`${n + 1}. ${p.texto}`} total={`${Object.keys(p.opciones).length} opciones`}>
                <Formulario accion={preguntaAccion.bind(null, fid, d.t!.id, n)} boton="Guardar"><CamposPregunta p={p} /></Formulario>
                <Formulario accion={quitarPreguntaAccion.bind(null, fid, d.t!.id, n)} boton="Quitar la pregunta" className="fila acciones-secundarias"><span /></Formulario>
              </Panel>
            ))}
            <Panel titulo="Nueva pregunta" total="+">
              <Formulario accion={preguntaAccion.bind(null, fid, d.t.id, null)} boton="Agregar"><CamposPregunta /></Formulario>
            </Panel>
          </Panel>
          <Panel titulo="Resultados y seguimiento" total={d.q?.resultados.length ?? 0}>
            {LETRAS.map((l) => {
              const r = d.q?.resultados.find((x) => x.letra === l);
              return (
                <Panel key={l} titulo={`Letra ${l}`} total={r?.nombre ?? "sin definir"}>
                  <Formulario key={JSON.stringify(r)} accion={resultadoAccion.bind(null, fid, d.t!.id, l)} boton="Guardar">
                    <label>Nombre del resultado (vacío lo quita)<input name="nombre" maxLength={120} defaultValue={r?.nombre ?? ""} /></label>
                    <label>Qué significa (lo ve quien responde)<textarea name="descripcion" rows={3} maxLength={1000} defaultValue={r?.descripcion ?? ""} /></label>
                    <label>Acciones de seguimiento, una por línea (quedan en la agenda)<textarea name="acciones" rows={3} defaultValue={r?.acciones.join("\n") ?? ""} /></label>
                  </Formulario>
                </Panel>
              );
            })}
          </Panel>
          <Panel titulo="Cargar desde Excel" total="archivo">
            <p><a className="ui-boton" href={`${base}/encuestas/plantilla`}>Descargar la plantilla</a></p>
            <p className="sub">Reemplaza las preguntas y los resultados de este taller.</p>
            <Formulario accion={subirEncuestaAccion.bind(null, fid, d.t.id)} boton="Cargar">
              <label>Archivo de Excel<input type="file" name="archivo" required accept=".xlsx" /></label>
            </Formulario>
          </Panel>
        </div>
      )}
    </Pagina>
  );
}
