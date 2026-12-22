import Link from "next/link";
import { Adjuntos } from "@/app/adjuntos";
import { Formulario } from "@/app/formulario";
import { Chip } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { pedirRevisionAccion } from "@/app/e/[id]/aprobaciones-acciones";
import type { Adjunto } from "@/lib/adjuntos-agenda";
import type { Suceso } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { CATEGORIAS_TAREA, type TareaFija } from "@/lib/tareas";
import { anotarPendienteAccion } from "../../auxiliar-acciones";
import { enProcesoAccion, marcarTareaAccion, pasarAlExpedienteAccion } from "../../tareas-acciones";

const QUE: Record<string, string> = {
  hecha: "Se marcó hecha", en_proceso: "Quedó en proceso", pendiente: "Volvió a pendiente", comentario: "Comentario", archivo: "Archivo", creada: "Se creó",
};
const cuando = (d: Date) => new Intl.DateTimeFormat("es-DO", { timeZone: "America/Santo_Domingo", day: "2-digit", month: "2-digit", hour: "numeric", minute: "2-digit" }).format(d);

export const vence = (t: Pick<TareaFija, "desde" | "hasta">) => (t.desde === t.hasta ? verFecha(t.hasta) : `${verFecha(t.desde)} al ${verFecha(t.hasta)}`);

// La ficha de una tarea fija: qué hay que trabajar, archivos, envío al cliente, estado, comentarios e historial.
export function FichaTareaFija({ fid, t, hoy, usuarioId, administrador, archivos, deLaFija, sucesos }: {
  fid: string; t: TareaFija; hoy: string; usuarioId: string; administrador: boolean; archivos: Adjunto[]; deLaFija: Adjunto[]; sucesos: Suceso[];
}) {
  const hecha = t.estado === "hecha";
  return (
    <>
      <dl className="ui-datos">
        <dt>Estado</dt>
        <dd>{hecha ? <Chip tono="ok">Hecha{t.hecha_por && ` por ${t.hecha_por}`}</Chip> : t.estado === "en_proceso" ? <Chip tono="info">En proceso</Chip>
          : t.hasta < hoy ? <Chip tono="peligro">Atrasada</Chip> : <Chip tono="aviso">Pendiente</Chip>}</dd>
        <dt>Cliente</dt><dd>{t.empresa_id ? <Link href={`/e/${t.empresa_id}`}>{t.cliente}</Link> : "La firma"}</dd>
        <dt>Vence</dt><dd>{vence(t)}</dd>
        <dt>Responsable</dt><dd>{t.responsable ?? "Sin responsable"}</dd>
        <dt>Tipo</dt><dd>{CATEGORIAS_TAREA[t.categoria]}</dd>
      </dl>
      {t.detalle && <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{t.detalle}</p>}
      {deLaFija.length > 0 && (
        <div>
          <strong>Para trabajarla</strong>
          <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
            {deLaFija.map((a) => <li key={a.id}><a href={`/firma/${fid}/adjuntos/${a.id}`} target="_blank" rel="noreferrer">{a.nombre}</a></li>)}
          </ul>
        </div>
      )}
      <Adjuntos firmaId={fid} destino={{ tipo: "tarea", id: t.id }} lista={archivos} usuarioId={usuarioId} administrador={administrador} />
      {t.empresa_id && archivos.length > 0 && (
        <details>
          <summary>Enviar al cliente</summary>
          <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
            {archivos.map((a) => (
              <li key={a.id}>
                {a.nombre}
                {a.documento_id
                  ? <EnviarWhatsApp empresaId={t.empresa_id!} clave="documento_listo" docRef={{ tipo: "expediente", id: a.documento_id }} etiqueta="Enviar" conCorreo />
                  : <Formulario accion={pasarAlExpedienteAccion.bind(null, fid, t.id, a.id)} boton="Pasar al expediente para enviarlo" className="fila boton-chico"><span /></Formulario>}
              </li>
            ))}
          </ul>
        </details>
      )}
      {hecha ? (
        <Formulario accion={marcarTareaAccion.bind(null, fid, t.id, false)} boton="Reabrir" className="fila"><span /></Formulario>
      ) : (
        <>
          <Formulario accion={marcarTareaAccion.bind(null, fid, t.id, true)} boton="Marcar hecha" className="fila"><span /></Formulario>
          <Formulario accion={enProcesoAccion.bind(null, fid, t.id, t.estado !== "en_proceso")} boton={t.estado === "en_proceso" ? "Volver a pendiente" : "Marcar en proceso"} className="fila boton-chico"><span /></Formulario>
          {t.empresa_id && <Formulario accion={pedirRevisionAccion.bind(null, t.empresa_id, "tarea", t.id)} boton="Enviar a aprobación" className="fila boton-chico"><span /></Formulario>}
        </>
      )}
      <Formulario accion={anotarPendienteAccion.bind(null, fid, t.id, "comentar")} boton="Comentar" className="fila">
        <label style={{ flex: "1 1 100%" }}>Comentario (no le sale al cliente)<input name="comentario" required maxLength={500} /></label>
      </Formulario>
      {sucesos.length > 0 && (
        <>
          <h3 style={{ margin: "8px 0 0" }}>Historial</h3>
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {sucesos.map((s, i) => <li key={i}><span className="sub">{cuando(s.creado)}{s.quien && ` · ${s.quien}`} · </span>{QUE[s.que] ?? s.que}{s.comentario && `: ${s.comentario}`}</li>)}
          </ul>
        </>
      )}
    </>
  );
}
