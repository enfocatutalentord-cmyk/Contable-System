import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { conEmpresa, db } from "@/lib/db";
import { ESTADOS_FORMULARIO, ESTADOS_SOLICITUD, listarFormularios, listarSolicitudes, PRIORIDADES, serviciosDeLaFirma, TIPOS_FORMULARIO } from "@/lib/formularios";
import { hoyISO, verFecha } from "@/lib/montos";
import { GRUPOS_SERVICIO } from "@/lib/precios";
import { ESTADO_PASO } from "@/lib/cronograma-vista";
import { ESTADOS_REQUISITO } from "@/lib/trabajos";
import { cronogramaDeTramite, ETAPAS, tramitesDelCliente } from "@/lib/tramites";
import { llenarFormulario, pedirServicio } from "../cliente-acciones";

// Para el cliente, «completada» es que ya está lista y se la van a mandar.
const tonoSolicitud = (e: string): Tono => (e === "entregada" ? "ok" : e === "descartada" || e === "cancelada" ? "neutro" : e === "recibida" ? "aviso" : "info");

// «Mis solicitudes» del cliente o del prospecto en la aplicación (bloque 8a): pedir un servicio o un requerimiento, llenar sus
// formularios y ver cómo va cada cosa. Lo que pide entra a la misma lista que ve el equipo (origen «Aplicación»).
export async function SolicitudesCliente({ id, firmaId }: { id: string; firmaId: string }) {
  const [{ propia }] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
  const [datos, servicios] = await Promise.all([
    conEmpresa(id, async (tx) => ({
      solicitudes: await listarSolicitudes(tx),
      formularios: await listarFormularios(tx),
      estado: (await tx<{ estado_cliente: string }[]>`SELECT estado_cliente FROM empresas WHERE id = ${id}`)[0].estado_cliente,
      requisitos: await tx<{ solicitud_id: string; texto: string; obligatorio: boolean; estado: string }[]>`
        SELECT solicitud_id, texto, obligatorio, estado FROM requisitos_solicitud ORDER BY orden, creado`,
      tramites: (await Promise.all((await tramitesDelCliente(tx)).map((t) => cronogramaDeTramite(tx, t.id, hoyISO())))).flatMap((c) => (c ? [c] : [])),
    })),
    serviciosDeLaFirma(propia),
  ]);
  const grupos = [...new Set(servicios.map((s) => s.grupo ?? ""))];
  const ultimo = (tipo: string) => datos.formularios.find((f) => f.tipo === tipo);

  return (
    <Pagina migas={[{ texto: "Mis solicitudes" }]} titulo="Mis solicitudes">
      {datos.estado === "prospecto" && (
        <p className="ui-nota aviso">Tu cuenta está como prospecto: puedes pedir servicios, llenar tus formularios y subir tus documentos. Cuando firmes el contrato,
          esta misma cuenta pasa a cliente y verás tu pantalla de inicio con lo de cada mes.</p>
      )}
      <Panel titulo="Pedir algo a Empire">
        <Formulario accion={pedirServicio.bind(null, id)} boton="Enviar solicitud">
          <label>¿Qué es?
            <select name="tipo" defaultValue="servicio">
              <option value="servicio">Un servicio (contabilidad, impuestos, legal…)</option>
              <option value="requerimiento">Un documento (carta, certificación, estados financieros…)</option>
            </select>
          </label>
          {servicios.length > 0 && (
            <label>Servicio (opcional)
              <select name="servicio_id" defaultValue="">
                <option value="">No sé cuál: lo describo abajo</option>
                {grupos.map((g) => (
                  <optgroup key={g} label={GRUPOS_SERVICIO[g] ?? (g || "Otros")}>
                    {servicios.filter((s) => (s.grupo ?? "") === g).map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
          <label>¿Qué necesitas?<textarea name="descripcion" required maxLength={2000} rows={3} /></label>
          <label>¿Para qué? (opcional)<input name="para_que" maxLength={1000} placeholder="Ej.: para el banco" /></label>
          <div className="fila">
            <label>¿Para cuándo? (opcional)<input type="date" name="fecha_requerida" min={hoyISO()} /></label>
            <label>Prioridad
              <select name="prioridad" defaultValue="media">{Object.entries(PRIORIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
            </label>
          </div>
        </Formulario>
      </Panel>

      <Panel titulo="Mis formularios">
        <div className="fila">
          {(["ficha", "constitucion"] as const).map((t) => {
            const f = ultimo(t);
            return (
              <div key={t} style={{ flex: "1 1 240px" }}>
                <strong>{TIPOS_FORMULARIO[t].nombre}</strong>
                <p className="sub" style={{ margin: "4px 0 8px" }}>
                  {t === "ficha" ? "Los datos de tu empresa, socios y contactos." : "Si vas a formar una empresa nueva."}
                  {f && <> Estado: {ESTADOS_FORMULARIO[f.estado]}.</>}
                </p>
                {(!f || f.estado === "pendiente" || f.estado === "descartado") && (
                  <Formulario accion={llenarFormulario.bind(null, id, t)} boton={f?.estado === "pendiente" ? "Seguir llenándolo" : "Llenarlo"} className="fila"><span /></Formulario>
                )}
              </div>
            );
          })}
        </div>
      </Panel>

      <h2 style={{ fontSize: "1.05rem", margin: "16px 0 10px" }}>Lo que he pedido</h2>
      {datos.solicitudes.length === 0 ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="Todavía no has pedido nada" texto="Usa «Pedir algo a Empire» y aquí ves cómo va." /></div>
      ) : (
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Fecha</th><th>Qué</th><th>Para cuándo</th><th>Estado</th></tr></thead>
          <tbody>
            {datos.solicitudes.map((s) => (
              <tr key={s.id}>
                <td>{verFecha(s.creado.toISOString().slice(0, 10))}</td>
                <td>{s.servicio ? <><strong>{s.servicio}</strong><br /></> : null}{s.descripcion}
                  {datos.requisitos.some((r) => r.solicitud_id === s.id) && (
                    <details style={{ marginTop: 6 }} open={datos.requisitos.some((r) => r.solicitud_id === s.id && r.estado === "pendiente")}>
                      <summary>Lo que necesitamos de ti ({datos.requisitos.filter((r) => r.solicitud_id === s.id && r.estado === "pendiente").length} pendiente{datos.requisitos.filter((r) => r.solicitud_id === s.id && r.estado === "pendiente").length === 1 ? "" : "s"})</summary>
                      <ul style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                        {datos.requisitos.filter((r) => r.solicitud_id === s.id).map((r, i) => (
                          <li key={i} style={r.estado === "pendiente" ? undefined : { opacity: 0.65 }}>{r.texto}{r.obligatorio ? "" : " (opcional)"} · <em>{ESTADOS_REQUISITO[r.estado]}</em></li>
                        ))}
                      </ul>
                      <p className="sub" style={{ margin: "4px 0 0" }}>Súbelos en «Mis documentos» o mándalos por WhatsApp.</p>
                    </details>
                  )}
                </td>
                <td>{s.fecha_requerida ? verFecha(s.fecha_requerida) : "—"}</td>
                <td><Chip tono={tonoSolicitud(s.estado)}>{s.estado === "completada" ? "Lista" : ESTADOS_SOLICITUD[s.estado]}</Chip></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}

      {datos.tramites.length > 0 && (
        <>
          <h2 style={{ fontSize: "1.05rem", margin: "16px 0 10px" }}>Mis trámites</h2>
          <div className="ui-pila">
            {datos.tramites.map((t) => (
              <Panel key={t.id} titulo={t.tipo}>
                <p style={{ marginTop: 0 }}><Chip tono={t.etapa === "completado" ? "ok" : t.etapa === "en_espera" ? "dorado" : "info"}>{ETAPAS[t.etapa]}</Chip> {t.detalle}</p>
                {t.entrega && <p><strong>Fecha estimada de entrega:</strong> {verFecha(t.entrega)}</p>}
                {t.definitivoId && <p><a className="ui-boton primario" href={`/e/${id}/mis-documentos/definitivo/${t.id}`} target="_blank" rel="noreferrer">Ver el documento final</a></p>}
                {t.pasos.length > 0 && (
                  <ol style={{ margin: 0, paddingLeft: 22, display: "grid", gap: 8 }}>
                    {t.pasos.map((p, i) => (
                      <li key={i}>
                        <span style={{ marginRight: 8 }}>{p.texto}</span><Chip tono={ESTADO_PASO[p.estado].tono}>{ESTADO_PASO[p.estado].texto}</Chip>
                        {p.estado !== "hecho" && p.fecha && <div className="sub" style={{ margin: 0 }}>Estimado: {verFecha(p.fecha)}</div>}
                      </li>
                    ))}
                  </ol>
                )}
              </Panel>
            ))}
          </div>
        </>
      )}
    </Pagina>
  );
}
