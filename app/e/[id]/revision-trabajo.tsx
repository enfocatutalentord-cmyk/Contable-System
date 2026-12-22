import { Formulario } from "@/app/formulario";
import { aprobacionDe, EVENTOS, historialDe, type TipoTrabajo } from "@/lib/aprobaciones";
import { conEmpresa } from "@/lib/db";
import { pedirRevisionAccion } from "./aprobaciones-acciones";
import { BotonesRevision } from "./estado-aprobacion";

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// «Enviar a aprobación» en la ficha de un trabajo (rediseño, entrega 6): es opcional. La ficha dice si fue aprobado o si se envió sin aprobación.
export async function RevisionTrabajo({ empresaId, tipo, id, usuarioId, puedeAprobar, puedePedir, enviado }: {
  empresaId: string; tipo: TipoTrabajo; id: string; usuarioId: string; puedeAprobar: boolean; puedePedir: boolean; enviado: boolean;
}) {
  const { a, h } = await conEmpresa(empresaId, async (tx) => {
    const a = await aprobacionDe(tx, tipo, id);
    return { a, h: a ? await historialDe(tx, a.id) : [] };
  });
  const pedir = (boton: string) => puedePedir && !enviado && (
    <Formulario accion={pedirRevisionAccion.bind(null, empresaId, tipo, id)} boton={boton} className="fila boton-chico"><span /></Formulario>
  );
  const sinAprobacion = enviado && a?.estado !== "aprobada";
  if (!a) return sinAprobacion ? <p className="sub" style={{ margin: "0 0 10px" }}>Se envió sin aprobación.</p> : <div style={{ marginBottom: 10 }}>{pedir("Enviar a aprobación")}</div>;
  const quien = a.resueltoPor && a.resueltoEn ? `${a.resueltoPor}, el ${fechaHora(a.resueltoEn)}` : "";
  const color = a.estado === "aprobada" ? "var(--ok)" : a.estado === "rechazada" ? "var(--peligro)" : "var(--dorado)";
  return (
    <div className="ui-panel" style={{ marginBottom: 12, padding: "10px 14px", borderLeft: `4px solid ${color}` }}>
      {a.estado === "pendiente" && <><strong>Esperando aprobación</strong> <span className="sub">· lo pidió {a.solicitadoPor} el {fechaHora(a.solicitadoEn)}</span></>}
      {a.estado === "aprobada" && <><strong>Aprobado</strong> <span className="sub">por {quien}{!enviado && " · ya puedes enviarlo"}</span></>}
      {a.estado === "devuelta" && <><strong>Devuelto para corregir:</strong> {a.motivo} <span className="sub">({quien})</span></>}
      {a.estado === "rechazada" && <><strong>Rechazado:</strong> {a.motivo} <span className="sub">({quien})</span></>}
      {sinAprobacion && <p className="sub" style={{ margin: "4px 0 0" }}>Se envió sin aprobación.</p>}
      {a.estado === "pendiente" && puedeAprobar && a.solicitadoPorId !== usuarioId && <BotonesRevision empresaId={empresaId} aprobacionId={a.id} />}
      {(a.estado === "devuelta" || a.estado === "rechazada") && <div style={{ marginTop: 6 }}>{pedir("Volver a enviar a aprobación")}</div>}
      <details style={{ marginTop: 6 }}>
        <summary className="sub">Historial</summary>
        <ul style={{ margin: "6px 0 0", paddingLeft: 18 }}>
          {h.map((x, i) => <li key={i}>{fechaHora(x.cuando)} · {x.quien}: {EVENTOS[x.evento] ?? x.evento}{x.nota && ` — ${x.nota}`}</li>)}
        </ul>
      </details>
    </div>
  );
}
