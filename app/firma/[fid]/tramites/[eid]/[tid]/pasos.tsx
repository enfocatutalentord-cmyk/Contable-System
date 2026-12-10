import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Panel } from "@/app/ui/componentes";
import { verFecha } from "@/lib/montos";
import { ESTADOS_PENDIENTE, type DetalleTramite, type PendienteTramite } from "@/lib/tramites";
import { agregarPendienteAccion, cambiarPendienteAccion } from "../../../../tramites-acciones";

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

type Doc = { id: string; nombre: string; descripcion: string | null };

// Los pasos de un trámite (reconstrucción 6a): van en orden y el que pide documento no se cierra sin él. «No aplica» solo lo pone quien
// autoriza, con su motivo. Los trámites de antes de la 6a (sin reglas) siguen como estaban.
export function Pasos({ fid, eid, t, hoy, edita, autoriza, documentos, formatos, generado }: {
  fid: string; eid: string; t: DetalleTramite; hoy: string; edita: boolean; autoriza: boolean;
  documentos: Doc[]; formatos: { id: string; nombre: string }[]; generado: { paso: string; documento: string } | null;
}) {
  const actual = t.pendientes.find((p) => !p.hecho);
  const opciones = Object.entries(ESTADOS_PENDIENTE).filter(([k]) => autoriza || k !== "no_aplica");

  const formulario = (p: PendienteTramite) => {
    const recien = generado?.paso === p.id ? generado.documento : null;
    const formato = formatos.find((f) => f.id === p.formato_id);
    return (
      <>
        {formato && !p.hecho && (
          <p className="sub" style={{ margin: "6px 0 0" }}>
            <Link href={`/firma/${fid}/plantillas/generar?${new URLSearchParams({ empresa: eid, plantilla: formato.id, tramite: t.id, paso: p.id })}`}>Preparar con el formato «{formato.nombre}»</Link>
          </p>
        )}
        {recien && <p className="ui-nota ok" role="status">El documento quedó generado y escogido abajo: revísalo y marca el paso.</p>}
        <Formulario key={`${p.estado}:${p.documento_id ?? ""}:${recien ?? ""}`} accion={cambiarPendienteAccion.bind(null, fid, eid, t.id, p.id)} boton="Guardar el paso" className="fila boton-chico">
          <label>Estado
            <select name="estado" defaultValue={recien ? "hecho" : p.estado}>
              {opciones.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              {!autoriza && p.estado === "no_aplica" && <option value="no_aplica">{ESTADOS_PENDIENTE.no_aplica}</option>}
            </select>
          </label>
          <label style={{ flex: "1 1 200px" }}>Cargar su documento<input type="file" data-grande name="archivo" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
          {documentos.length > 0 && (
            <label style={{ flex: "1 1 200px" }}>O uno que ya está
              <select name="documento" defaultValue={recien ?? ""}>
                <option value="">{p.documento ? "Dejar el que tiene" : "Ninguno"}</option>
                {documentos.map((d) => <option key={d.id} value={d.id}>{d.descripcion ? `${d.descripcion} · ` : ""}{d.nombre}</option>)}
              </select>
            </label>
          )}
          {autoriza && <label style={{ flex: "1 1 220px" }}>Si no aplica: por qué<input name="motivo" maxLength={300} defaultValue={p.motivo ?? ""} /></label>}
        </Formulario>
      </>
    );
  };

  return (
    <Panel titulo="Pasos">
      {t.con_reglas && t.pendientes.length > 0 && (
        <p className="sub" style={{ marginTop: 0 }}>Van en orden. El que pide documento no se cierra sin él{autoriza ? "; «No aplica» solo lo puede poner quien autoriza." : "."}</p>
      )}
      <ol style={{ padding: 0, margin: "0 0 12px", listStylePosition: "inside", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
        {t.pendientes.map((p) => {
          const toca = actual?.id === p.id;
          const despues = t.con_reglas && !p.hecho && !toca;
          return (
            <li key={p.id} id={`paso-${p.id}`} style={{ border: `1px solid ${toca ? "var(--primario)" : "var(--borde)"}`, borderRadius: "var(--radio)", padding: "10px 12px" }}>
              <strong style={p.hecho ? { color: "var(--suave)" } : p.vence && p.vence < hoy ? { color: "var(--peligro)" } : undefined}>{p.texto}</strong>
              <div className="sub" style={{ margin: "2px 0 0" }}>
                <Chip tono={p.estado === "hecho" ? "ok" : p.estado === "espera_cliente" ? "dorado" : "neutro"}>{ESTADOS_PENDIENTE[p.estado]}</Chip>
                {p.vence && ` · ${p.hecho ? "era para el" : "toca el"} ${verFecha(p.vence)}`}
                {p.espera_dias && ` · después, ${p.espera_dias} día${p.espera_dias > 1 ? "s" : ""} de espera antes del siguiente`}
                {p.hecho && p.quien && p.hecho_en && ` · lo ${p.estado === "no_aplica" ? "marcó" : "hizo"} ${p.quien} el ${fechaHora(p.hecho_en)}`}
              </div>
              {p.motivo && <div className="sub" style={{ margin: "2px 0 0" }}>No aplica: {p.motivo}</div>}
              <div className="sub" style={{ margin: "2px 0 0" }}>
                {p.documento_id
                  ? <>Documento: <a href={`/e/${eid}/documentos/${p.documento_id}`} target="_blank" rel="noreferrer">{p.documento}</a></>
                  : p.pide_documento && !p.hecho ? "Pide documento" : null}
              </div>
              {edita && (
                toca || !t.con_reglas ? formulario(p) : (
                  <details style={{ marginTop: 6 }}>
                    <summary>{despues ? "Se cierra después del anterior · ver opciones" : "Cambiar este paso"}</summary>
                    {formulario(p)}
                  </details>
                )
              )}
            </li>
          );
        })}
        {t.pendientes.length === 0 && <li className="sub" style={{ listStyle: "none" }}>Sin pasos.</li>}
      </ol>
      {edita && t.etapa !== "completado" && (
        <details>
          <summary><strong>Agregar un paso</strong></summary>
          <Formulario accion={agregarPendienteAccion.bind(null, fid, eid, t.id)} boton="Agregar paso" className="fila">
            <label style={{ flex: "3 1 220px" }}>Paso<input name="texto" required maxLength={300} placeholder="Ej.: activar la clave en la DGII" /></label>
            <label style={{ width: 130 }}>Día laborable (opcional)<input name="dia" type="number" min={0} max={365} /></label>
            <label style={{ width: 170 }}>Espera antes del siguiente (días)<input name="espera" type="number" min={1} max={365} /></label>
            {t.con_reglas && (
              <label style={{ flexDirection: "row", alignItems: "center", gap: 6, minHeight: 38 }}>
                <input type="checkbox" name="sin_documento" style={{ minHeight: 0 }} /> No pide documento (una llamada, una visita)
              </label>
            )}
          </Formulario>
        </details>
      )}
    </Panel>
  );
}
