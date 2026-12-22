import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Panel } from "@/app/ui/componentes";
import { verFecha } from "@/lib/montos";
import { ESTADOS_PENDIENTE, type DetalleTramite, type PendienteTramite } from "@/lib/tramites";
import { agregarPendienteAccion, cambiarPendienteAccion, marcarPasoAccion, moverPasoAccion, quitarPasoAccion } from "../../../../tramites-acciones";

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

type Doc = { id: string; nombre: string; descripcion: string | null };

// Los pasos, uno debajo del otro (rediseño, entrega 5): cada uno con su casilla, y se cambian, agregan, mueven o quitan en cualquier momento.
// El documento es opcional. «No aplica» solo lo pone quien autoriza, con su motivo.
export function Pasos({ fid, eid, t, hoy, edita, autoriza, equipo, documentos, formatos, generado }: {
  fid: string; eid: string; t: DetalleTramite; hoy: string; edita: boolean; autoriza: boolean;
  equipo: { id: string; nombre: string }[]; documentos: Doc[]; formatos: { id: string; nombre: string }[]; generado: { paso: string; documento: string } | null;
}) {
  const actual = t.pendientes.find((p) => !p.hecho);
  const hechos = t.pendientes.filter((p) => p.hecho).length;
  const opciones = Object.entries(ESTADOS_PENDIENTE).filter(([k]) => autoriza || k !== "no_aplica");

  const editor = (p: PendienteTramite) => {
    const recien = generado?.paso === p.id ? generado.documento : null;
    const formato = formatos.find((f) => f.id === p.formato_id);
    return (
      <>
        {formato && !p.hecho && (
          <p className="sub" style={{ margin: "6px 0 0" }}>
            <Link href={`/firma/${fid}/plantillas/generar?${new URLSearchParams({ empresa: eid, plantilla: formato.id, tramite: t.id, paso: p.id })}`}>Preparar con el formato «{formato.nombre}»</Link>
          </p>
        )}
        <Formulario key={`${p.texto}:${p.vence}:${p.estado}:${p.documento_id ?? ""}:${p.responsable_id}:${p.espera_dias}:${p.notas}:${recien ?? ""}`}
          accion={cambiarPendienteAccion.bind(null, fid, eid, t.id, p.id)} boton="Guardar el paso" className="fila boton-chico">
          <label style={{ flex: "3 1 240px" }}>Paso<input name="texto" required maxLength={300} defaultValue={p.texto} /></label>
          <label>Toca el<input type="date" name="vence" defaultValue={p.vence ?? ""} /></label>
          <label style={{ width: 130 }}>Espera después (días)<input name="espera" type="number" min={1} max={365} defaultValue={p.espera_dias ?? ""} /></label>
          <label>Responsable
            <select name="responsable" defaultValue={p.responsable_id ?? ""}>
              <option value="">El del trámite</option>
              {equipo.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
            </select>
          </label>
          <label>Estado
            <select name="estado" defaultValue={recien ? "hecho" : p.estado}>
              {opciones.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              {!autoriza && p.estado === "no_aplica" && <option value="no_aplica">{ESTADOS_PENDIENTE.no_aplica}</option>}
            </select>
          </label>
          <label style={{ flex: "1 1 100%" }}>Notas<input name="notas" maxLength={1000} defaultValue={p.notas ?? ""} /></label>
          <label style={{ flex: "1 1 200px" }}>Documento (opcional)<input type="file" data-grande name="archivo" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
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
      {t.pendientes.length > 0 && (
        <p className="ui-avance" style={{ marginTop: 0 }}>
          <span className="sub" style={{ margin: 0 }}>{actual ? `Paso ${t.pendientes.indexOf(actual) + 1} de ${t.pendientes.length}` : "Todos los pasos hechos"} · {hechos} de {t.pendientes.length} hechos</span>
          <progress value={hechos} max={t.pendientes.length} />
        </p>
      )}
      {generado && <p className="ui-nota ok" role="status">El documento quedó generado: abre el paso, revísalo y guárdalo.</p>}
      <ol style={{ listStyle: "none", padding: 0, margin: "0 0 12px", display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 8 }}>
        {t.pendientes.map((p, i) => (
          <li key={p.id} id={`paso-${p.id}`} style={{ border: `1px solid ${actual?.id === p.id ? "var(--primario)" : "var(--borde)"}`, borderRadius: "var(--radio)", padding: "10px 12px" }}>
            <div style={{ display: "flex", gap: 10, alignItems: "flex-start" }}>
              {edita && p.estado !== "no_aplica" && (
                <Formulario accion={marcarPasoAccion.bind(null, fid, eid, t.id, p.id, !p.hecho)} boton={p.hecho ? "Devolver" : "Marcar hecho"} className="fila boton-chico"><></></Formulario>
              )}
              <div style={{ minWidth: 0, flex: 1 }}>
                <strong style={p.hecho ? { color: "var(--suave)", textDecoration: "line-through" } : p.vence && p.vence < hoy ? { color: "var(--peligro)" } : undefined}>{i + 1}. {p.texto}</strong>
                <div className="sub" style={{ margin: "2px 0 0" }}>
                  <Chip tono={p.estado === "hecho" ? "ok" : p.estado === "espera_cliente" ? "espera" : p.estado === "en_proceso" ? "info" : "neutro"}>{ESTADOS_PENDIENTE[p.estado]}</Chip>
                  {p.vence && ` · ${p.hecho ? "era para el" : "toca el"} ${verFecha(p.vence)}`}
                  {p.responsable && ` · ${p.responsable}`}
                  {p.espera_dias && ` · después, ${p.espera_dias} día${p.espera_dias > 1 ? "s" : ""} de espera`}
                  {p.hecho && p.quien && p.hecho_en && ` · lo ${p.estado === "no_aplica" ? "marcó" : "hizo"} ${p.quien} el ${fechaHora(p.hecho_en)}`}
                </div>
                {p.notas && <div className="sub" style={{ margin: "2px 0 0" }}>{p.notas}</div>}
                {p.motivo && <div className="sub" style={{ margin: "2px 0 0" }}>No aplica: {p.motivo}</div>}
                {p.documento_id && <div className="sub" style={{ margin: "2px 0 0" }}>Documento: <a href={`/e/${eid}/documentos/${p.documento_id}`} target="_blank" rel="noreferrer">{p.documento}</a></div>}
              </div>
            </div>
            {edita && (
              <details style={{ marginTop: 6 }} open={generado?.paso === p.id || undefined}>
                <summary>Cambiar este paso</summary>
                {editor(p)}
                <div className="fila boton-chico" style={{ gap: 6 }}>
                  {i > 0 && <Formulario accion={moverPasoAccion.bind(null, fid, eid, t.id, p.id, "arriba")} boton="Subir" className="fila boton-chico"><></></Formulario>}
                  {i < t.pendientes.length - 1 && <Formulario accion={moverPasoAccion.bind(null, fid, eid, t.id, p.id, "abajo")} boton="Bajar" className="fila boton-chico"><></></Formulario>}
                  <details>
                    <summary>Quitar este paso</summary>
                    <Formulario accion={quitarPasoAccion.bind(null, fid, eid, t.id, p.id)} boton="Sí, quitarlo" className="fila boton-chico"><></></Formulario>
                  </details>
                </div>
              </details>
            )}
          </li>
        ))}
        {t.pendientes.length === 0 && <li className="sub">Sin pasos.</li>}
      </ol>
      {edita && (
        <details>
          <summary><strong>Agregar un paso</strong></summary>
          <Formulario accion={agregarPendienteAccion.bind(null, fid, eid, t.id)} boton="Agregar paso" className="fila">
            <label style={{ flex: "3 1 220px" }}>Paso<input name="texto" required maxLength={300} placeholder="Ej.: activar la clave en la DGII" /></label>
            <label>Toca el (opcional)<input type="date" name="vence" /></label>
            <label style={{ width: 170 }}>Espera después (días)<input name="espera" type="number" min={1} max={365} /></label>
            <label>Responsable
              <select name="responsable" defaultValue="">
                <option value="">El del trámite</option>
                {equipo.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
              </select>
            </label>
          </Formulario>
        </details>
      )}
    </Panel>
  );
}
