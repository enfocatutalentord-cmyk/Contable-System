import { Portada, Tarjeta } from "../../ui/portada";
import { Chip } from "../../ui/componentes";
import { conEmpresa } from "@/lib/db";
import { ESTADO_PASO } from "@/lib/cronograma-vista";
import { enlaceVigente } from "@/lib/mensajes-db";
import { hoyISO, verFecha } from "@/lib/montos";
import { cronogramaDeTramite, ETAPAS } from "@/lib/tramites";

export const metadata = { title: "Su trámite · Empire Tax & Legal", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

// El cronograma de un trámite (reconstrucción 6b): el cliente lo abre desde el enlace que le llegó por WhatsApp, sin cuenta. Ve los pasos, cuáles
// están hechos y cuándo se le entrega. Sin notas, documentos de trabajo ni nombres del equipo; el definitivo solo después de enviado.
export default async function Cronograma({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const e = await enlaceVigente(token);
  const c = e && e.tipo === "cronograma" ? await conEmpresa(e.empresa_id, (tx) => cronogramaDeTramite(tx, e.ref_id, hoyISO())) : null;
  return (
    <Portada ancho={720} larga>
      {!c ? (
        <Tarjeta titulo="Enlace no disponible"><p>El enlace venció, fue retirado o no existe. Pida a la firma que se lo envíe de nuevo.</p></Tarjeta>
      ) : (
        <>
          <div className="ui-portada-titulo">
            <h1>{c.tipo}</h1>
            <p>{c.empresa} · <Chip tono={c.etapa === "completado" ? "ok" : c.etapa === "en_espera" ? "dorado" : "info"}>{ETAPAS[c.etapa]}</Chip></p>
          </div>
          <section className="ui-panel">
            <header><h2>Cómo va</h2></header>
            <div className="cuerpo">
              <p style={{ marginTop: 0 }}>{c.detalle}</p>
              {c.entrega && <p><strong>Fecha estimada de entrega:</strong> {verFecha(c.entrega)}</p>}
              {c.entregado && <p><Chip tono="ok">Entregado</Chip></p>}
              {c.definitivoId && <p><a className="ui-boton primario" href={`/c/${token}/definitivo`}>Ver el documento final</a></p>}
            </div>
          </section>
          {c.pasos.length > 0 && (
            <section className="ui-panel">
              <header><h2>Los pasos</h2></header>
              <div className="cuerpo">
                <ol style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 10 }}>
                  {c.pasos.map((p, i) => (
                    <li key={i}>
                      <span style={{ marginRight: 8 }}>{p.texto}</span><Chip tono={ESTADO_PASO[p.estado].tono}>{ESTADO_PASO[p.estado].texto}</Chip>
                      {p.estado !== "hecho" && p.fecha && <div className="sub" style={{ margin: 0 }}>Estimado: {verFecha(p.fecha)}</div>}
                    </li>
                  ))}
                </ol>
              </div>
            </section>
          )}
          <p className="sub">Esta página se actualiza sola cuando avanza su trámite. El enlace vence a los 30 días de enviado.</p>
        </>
      )}
    </Portada>
  );
}
