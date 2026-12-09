import { Formulario } from "@/app/formulario";
import { Chip, Panel } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { ESTADOS_REQUISITO } from "@/lib/trabajos";
import type { DetalleTramite } from "@/lib/tramites";
import { agregarRequisitoTramiteAccion, marcarRequisitoTramiteAccion } from "../../../../tramites-acciones";

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Lo que el cliente tiene que mandar para este trámite (reconstrucción 6a), con el mensaje listo para pedírselo.
export function Requisitos({ fid, eid, t, edita, envia }: { fid: string; eid: string; t: DetalleTramite; edita: boolean; envia: boolean }) {
  const faltan = t.requisitos.filter((r) => r.estado === "pendiente");
  return (
    <Panel titulo="Lo que se le pide al cliente">
      {t.requisitos.length === 0 ? (
        <p className="sub" style={{ marginTop: 0 }}>No se le ha pedido nada para este trámite.</p>
      ) : (
        <ul style={{ listStyle: "none", padding: 0, margin: "0 0 12px", display: "grid", gap: 8 }}>
          {t.requisitos.map((r) => (
            <li key={r.id} style={{ border: "1px solid var(--borde)", borderRadius: "var(--radio)", padding: "8px 12px" }}>
              <div>{r.texto}{!r.obligatorio && <span className="sub"> (opcional)</span>}</div>
              <div className="sub" style={{ margin: "2px 0 0" }}>
                <Chip tono={r.estado === "recibido" ? "ok" : r.estado === "pendiente" ? "aviso" : "neutro"}>{ESTADOS_REQUISITO[r.estado]}</Chip>
                {r.recibido_en && ` ${fechaHora(r.recibido_en)}${r.quien ? ` · ${r.quien}` : ""}`}
              </div>
              {edita && (
                <div className="fila" style={{ gap: 6 }}>
                  {(["recibido", "no_aplica", "pendiente"] as const).filter((e) => e !== r.estado).map((e) => (
                    <Formulario key={e} accion={marcarRequisitoTramiteAccion.bind(null, fid, eid, t.id, r.id, e)} boton={ESTADOS_REQUISITO[e]} className="fila boton-chico"><span /></Formulario>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {envia && faltan.length > 0 && <EnviarWhatsApp empresaId={eid} clave="requisitos_servicio" docRef={{ tipo: "pedido_tramite", id: t.id }} etiqueta="Pedírselo por WhatsApp" />}
      {edita && t.etapa !== "completado" && (
        <details style={{ marginTop: 10 }}>
          <summary>Pedirle algo más</summary>
          <Formulario accion={agregarRequisitoTramiteAccion.bind(null, fid, eid, t.id)} boton="Agregar" className="fila">
            <label style={{ flex: "2 1 220px" }}>Qué se le pide<input name="texto" required maxLength={300} placeholder="Ej.: copia de la cédula" /></label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 38 }}><input type="checkbox" name="opcional" style={{ minHeight: 0 }} /> Es opcional</label>
          </Formulario>
        </details>
      )}
    </Panel>
  );
}
