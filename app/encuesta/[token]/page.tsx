import { Formulario } from "@/app/formulario";
import { db, type Tx } from "@/lib/db";
import { encuestaPublica } from "@/lib/talleres-encuestas";
import { Portada, Tarjeta } from "../../ui/portada";
import { responderEncuesta } from "./acciones";

export const metadata = { title: "Encuesta · Laboratorio de Imperios", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function Encuesta({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const v = await encuestaPublica(db() as unknown as Tx, token);
  if (!v?.preguntas?.length) {
    return <Portada ancho={560}><Tarjeta titulo="Enlace no disponible"><p>Pida que le envíen la encuesta de nuevo.</p></Tarjeta></Portada>;
  }
  const resultado = v.resultados?.find((r) => r.letra === v.resultado);
  return (
    <Portada ancho={640} larga>
      <Tarjeta titulo={v.titulo ?? "Encuesta"} descripcion={`${v.taller} · ${v.nombre}`}>
        {v.respondida_en ? (
          <p className="exito">¡Gracias! Ya respondió esta encuesta.{resultado ? ` Su resultado es «${resultado.nombre}». ${resultado.descripcion}` : ""}</p>
        ) : (
          <Formulario accion={responderEncuesta.bind(null, token, v.preguntas.length)} boton="Enviar mis respuestas">
            {v.preguntas.map((p, n) => (
              <fieldset key={n}>
                <legend>{n + 1}. {p.texto}</legend>
                {Object.entries(p.opciones).map(([l, t]) => <label key={l} className="ui-casilla"><input type="radio" name={`p${n}`} value={l} required /> {t}</label>)}
              </fieldset>
            ))}
          </Formulario>
        )}
      </Tarjeta>
    </Portada>
  );
}
