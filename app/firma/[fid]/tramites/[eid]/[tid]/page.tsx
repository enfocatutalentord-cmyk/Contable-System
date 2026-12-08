import Link from "next/link";
import { notFound } from "next/navigation";
import { CobroDelTrabajo } from "@/app/cobro-del-trabajo";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { NotaConFecha } from "@/app/nota-con-fecha";
import { accesoEmpresa, accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa, db } from "@/lib/db";
import { laborablesEntre } from "@/lib/dias-laborables";
import { ESTADOS_FORMULARIO, serviciosDeLaFirma } from "@/lib/formularios";
import { hoyISO, verFecha } from "@/lib/montos";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { detalleTramite, ESTADOS_PENDIENTE, ETAPAS, feriadosDe, INSTITUCIONES, porEntregar } from "@/lib/tramites";
import { cambiarEstadoSolicitud, crearFormulario } from "../../../../../e/[id]/solicitudes-acciones";
import {
  agregarNotaAccion, agregarPendienteAccion, cambiarEtapaAccion, cambiarPendienteAccion, elegirEntregaAccion, guardarComoPlantillaAccion, marcarEntregadaAccion,
} from "../../../../tramites-acciones";
import { cobrarTramite } from "@/app/e/[id]/trabajo-acciones";

export const metadata = { title: "Trámite · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Un trámite (Prioridad 1.5 del prompt de Patricia; rediseño por menú, entrega D): estado, plazo en días laborables, cada paso con su estado
// y sus días de espera, la entrega al cliente, la cronología de notas con fecha y los documentos. Todo el equipo con acceso al cliente lo ve.
export default async function Tramite({ params, searchParams }: {
  params: Promise<{ fid: string; eid: string; tid: string }>; searchParams: Promise<{ creado?: string; cobro?: string }>;
}) {
  const { fid, eid, tid } = await params;
  const sp = await searchParams;
  if (!esUuid(eid) || !esUuid(tid)) notFound();
  const { usuario } = await accesoFirma(fid, false);
  const { empresa, permisos, pestanas } = await accesoEmpresa(eid);
  const equipo = !(await soloCliente(fid, usuario.id));
  if (empresa.firma_id !== fid) notFound();
  const [d, feriados] = await Promise.all([conEmpresa(eid, async (tx) => ({
    t: await detalleTramite(tx, tid),
    levantamiento: (await tx<{ id: string; estado: string }[]>`SELECT id, estado FROM formularios WHERE tipo = 'levantamiento' AND estado <> 'descartado' ORDER BY creado DESC LIMIT 1`)[0] ?? null,
    trabajo: (await tx<{ estado: string }[]>`SELECT s.estado FROM tramites tr JOIN solicitudes s ON s.id = tr.solicitud_id WHERE tr.id = ${tid}`)[0]?.estado ?? null,
  })), feriadosDe(fid)]);
  const t = d.t;
  if (!t) notFound();
  // El cobro del trámite va por su solicitud; si no tiene, se le crea al decir cómo se cobra (reconstrucción 3d).
  const [{ propia }] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`;
  const sinCobro = !t.solicitud_id && equipo && puede(permisos, "registrar") && puedeVer(pestanas, "/solicitudes") && !!propia && propia !== eid;
  const servicios = sinCobro ? await serviciosDeLaFirma(propia) : [];
  const hoy = hoyISO();
  const suspendido = equipo ? (await empresasSuspendidas(fid)).get(eid) : undefined;
  const edita = puede(permisos, "registrar");
  const veSolicitudes = puedeVer(pestanas, "/solicitudes");
  const envia = equipo && puede(permisos, "exportar");
  const n = laborablesEntre(hoy, t.plazo, feriados);
  const abierto = t.estado === "abierto";
  const hechos = t.pendientes.filter((p) => p.hecho).length;
  const documento = t.volantes.find((x) => x.id === t.entrega_documento_id);
  const opcionesEntrega = (
    <>
      <option value="">{t.volantes.length ? "Sin documento" : "Adjunta primero el documento con una nota"}</option>
      {t.volantes.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
    </>
  );

  const tonoEtapa = t.etapa === "completado" ? "ok" : t.etapa === "en_espera" ? "aviso" : "info";
  const urgente = abierto && n <= 2;

  return (
    <Pagina
      migas={[{ texto: "Documentos y trámites" }, { texto: "Trámites abiertos", href: `/firma/${fid}/tramites` }, { texto: t.tipo }]}
      titulo={t.tipo}
      descripcion={<>
        {empresa.nombre}{t.institucion !== "otra" && ` · ${INSTITUCIONES[t.institucion]}`} · desde el {verFecha(t.fecha)}
        {t.dias_estimados && ` · ${t.dias_estimados} días laborables`} · {t.responsable ? `responsable: ${t.responsable}` : "sin responsable"}
        {t.solicitud_id && veSolicitudes && <> · su solicitud: <Link href={`/e/${eid}/solicitudes/${t.solicitud_id}`}>{t.solicitud}</Link></>}
      </>}
      acciones={edita ? <Formulario accion={guardarComoPlantillaAccion.bind(null, fid, eid, tid)} boton="Guardar como plantilla" className="fila"><></></Formulario> : undefined}
    >
      {suspendido && <p className="ui-nota aviso">Cliente suspendido por falta de pago desde el {verFecha(suspendido)}: se suspenden sus trabajos.</p>}
      {sp.cobro === "pendiente" && <p className="ui-nota aviso" role="status">El trámite se creó, pero no se pudo dejar dicho cómo se cobra. Dilo aquí, en «Cobro».</p>}
      {sp.creado && (
        <p className="ui-nota ok" role="status">
          Trámite creado.{sp.creado === "plantilla" && " Como es la primera vez con este nombre, quedó en la lista con sus pasos y tiempos: la próxima vez solo elígelo."}
        </p>
      )}

      <Cifras>
        <Cifra etiqueta="Estado" valor={ETAPAS[t.etapa]} tono={tonoEtapa === "ok" ? "ok" : tonoEtapa === "aviso" ? "aviso" : "neutro"}
          nota={t.etapa === "en_espera" && t.espera_motivo ? `${t.espera_motivo}${t.espera_hasta ? ` · hasta el ${verFecha(t.espera_hasta)}` : ""}` : undefined} />
        <Cifra etiqueta="Entrega estimada" valor={verFecha(t.plazo)} tono={urgente ? "peligro" : "neutro"}
          nota={abierto ? (n < 0 ? `venció hace ${-n} días laborables` : n === 0 ? "vence hoy" : `faltan ${n} días laborables`) : undefined} />
        <Cifra etiqueta="Pasos" valor={`${hechos} de ${t.pendientes.length}`} />
      </Cifras>

      <div className="ui-factura">
        <div className="ui-factura-contenido">
          <Panel titulo="Pasos">
            <ol style={{ listStyle: "none", padding: 0, margin: "0 0 12px", display: "grid", gap: 8 }}>
              {t.pendientes.map((p) => (
                <li key={p.id} style={{ border: "1px solid var(--borde)", borderRadius: "var(--radio)", padding: "10px 12px" }}>
                  <div style={p.hecho ? { textDecoration: "line-through", color: "var(--suave)" } : p.vence && p.vence < hoy ? { color: "var(--peligro)" } : undefined}>
                    <strong>{p.texto}</strong>
                  </div>
                  <div className="sub" style={{ margin: "2px 0 0" }}>
                    {!p.hecho && p.estado === "espera_cliente" ? <Chip tono="dorado">{ESTADOS_PENDIENTE[p.estado]}</Chip> : <Chip tono={p.hecho ? "ok" : "neutro"}>{ESTADOS_PENDIENTE[p.estado]}</Chip>}
                    {p.vence && ` · ${p.hecho ? "era para el" : "toca el"} ${verFecha(p.vence)}`}
                    {p.espera_dias && ` · después, ${p.espera_dias} día${p.espera_dias > 1 ? "s" : ""} de espera antes del siguiente`}
                    {p.hecho && p.quien && p.hecho_en && ` · lo hizo ${p.quien} el ${fechaHora(p.hecho_en)}`}
                  </div>
                  {edita && (
                    <Formulario accion={cambiarPendienteAccion.bind(null, fid, eid, tid, p.id)} boton="Guardar" className="fila boton-chico">
                      <select key={p.estado} name="estado" defaultValue={p.estado} aria-label={`Estado de ${p.texto}`}>
                        {Object.entries(ESTADOS_PENDIENTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </Formulario>
                  )}
                </li>
              ))}
              {t.pendientes.length === 0 && <li className="sub">Sin pasos.</li>}
            </ol>
            {edita && (
              <Formulario accion={agregarPendienteAccion.bind(null, fid, eid, tid)} boton="Agregar paso" className="fila">
                <label style={{ flex: "3 1 220px" }}>Paso<input name="texto" required maxLength={300} placeholder="Ej.: activar la clave en la DGII" /></label>
                <label style={{ width: 130 }}>Día laborable (opcional)<input name="dia" type="number" min={0} max={365} /></label>
                <label style={{ width: 170 }}>Espera antes del siguiente (días)<input name="espera" type="number" min={1} max={365} /></label>
              </Formulario>
            )}
          </Panel>

          <Panel titulo="Cronología">
            {edita && (
              <Formulario accion={agregarNotaAccion.bind(null, fid, eid, tid)} boton="Agregar nota">
                <div className="fila">
                  <label style={{ flex: "3 1 220px" }}>Nota<input name="texto" required maxLength={1000} placeholder="Ej.: falta el correo del representante" /></label>
                  <label>Fecha<input type="date" name="fecha" defaultValue={hoy} /></label>
                </div>
                <label>Adjuntar (opcional, hasta 3: PDF, foto, Word o Excel)<input type="file" name="archivo" multiple /></label>
              </Formulario>
            )}
            <ol style={{ listStyle: "none", padding: 0, margin: "12px 0 0", display: "grid", gap: 10 }}>
              {t.notas.map((x) => (
                <li key={x.id} style={{ borderLeft: "3px solid var(--dorado)", paddingLeft: 10 }}>
                  <div><strong>{verFecha(x.fecha)}</strong> · {x.texto}</div>
                  <div className="sub" style={{ margin: 0 }}>{x.autor} · {fechaHora(x.creado)}</div>
                </li>
              ))}
              {t.notas.length === 0 && <li className="sub">Todavía no hay notas.</li>}
            </ol>
          </Panel>
        </div>

        <aside className="ui-lateral">
          {t.solicitud_id && veSolicitudes && equipo && <CobroDelTrabajo empresaId={eid} solicitudId={t.solicitud_id} />}
          {sinCobro && (
            <Panel titulo="Cobro">
              <p className="sub" style={{ marginTop: 0 }}>Todavía no se ha dicho cómo se cobra este trámite.</p>
              <Formulario accion={cobrarTramite.bind(null, eid, tid)} boton="Guardar cómo se cobra">
                <label>Servicio del catálogo
                  <select name="servicio" defaultValue="">
                    <option value="">Sin elegir</option>
                    {servicios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
                  </select>
                </label>
                <label>Cómo se cobra
                  <select name="cobro" defaultValue="aparte">
                    <option value="aparte">Se cobra aparte</option>
                    <option value="iguala">Va incluido en la iguala</option>
                  </select>
                </label>
              </Formulario>
            </Panel>
          )}

          {/* La entrega: al terminar, la secretaria solo tiene que darle a enviar. */}
          <Panel titulo="Entrega al cliente">
            {t.entrega_enviada ? (
              <>
                <p style={{ margin: 0 }}><Chip tono="ok">Entregado</Chip> el {fechaHora(t.entrega_enviada)}{documento && <> · <a href={`/e/${eid}/documentos/${documento.id}`} target="_blank" rel="noreferrer">{documento.nombre}</a></>}.</p>
                {/* El trámite nació de una solicitud: al cerrar ese trabajo sale su factura. */}
                {t.solicitud_id && d.trabajo && !["entregada", "descartada"].includes(d.trabajo) && edita && veSolicitudes && (
                  <div style={{ marginTop: 12 }}>
                    <p className="sub" style={{ marginTop: 0 }}>El trabajo del que nació sigue abierto. Al marcarlo entregado, si se cobra aparte y no tiene factura, queda en borrador.</p>
                    <Formulario accion={cambiarEstadoSolicitud.bind(null, eid, t.solicitud_id, "entregada")} boton="Marcar el trabajo como entregado" className="fila boton-chico"><></></Formulario>
                  </div>
                )}
              </>
            ) : (
              <>
                {porEntregar(t) && <p className="ui-nota aviso" style={{ marginTop: 0 }}>Está listo: falta enviarlo al cliente.</p>}
                {edita && (
                  <Formulario accion={elegirEntregaAccion.bind(null, fid, eid, tid)} boton="Guardar el documento" className="fila">
                    <label style={{ flex: "2 1 220px" }}>Documento que se entrega<select key={t.entrega_documento_id ?? "sin"} name="entrega" defaultValue={t.entrega_documento_id ?? ""}>{opcionesEntrega}</select></label>
                  </Formulario>
                )}
                {t.etapa !== "completado" ? (
                  <p className="sub" style={{ marginBottom: 0 }}>Cuando el trámite esté «Completado», aquí sale el botón para enviar la entrega.</p>
                ) : (
                  <div className="fila" style={{ alignItems: "center", marginTop: 8 }}>
                    {envia && t.entrega_documento_id && <EnviarWhatsApp empresaId={eid} clave="entrega_tramite" docRef={{ tipo: "entrega", id: tid }} etiqueta="Enviar la entrega por WhatsApp" />}
                    {edita && porEntregar(t) && <Formulario accion={marcarEntregadaAccion.bind(null, fid, eid, tid)} boton="Ya se entregó por otro medio" className="fila boton-chico"><></></Formulario>}
                  </div>
                )}
              </>
            )}
          </Panel>

          {envia && (
            <Panel titulo="Aviso al cliente">
              <p style={{ marginTop: 0 }}>
                {t.etapa_avisada === t.etapa ? `Ya se le avisó que el trámite está «${ETAPAS[t.etapa]}».` : t.etapa_avisada ? `Se le avisó «${ETAPAS[t.etapa_avisada]}»; falta avisarle que ahora está «${ETAPAS[t.etapa]}».` : `Todavía no se le ha avisado el estado («${ETAPAS[t.etapa]}»).`}
                {abierto && " El mensaje le dice cuándo se le entrega."}
              </p>
              <EnviarWhatsApp empresaId={eid} clave="estado_tramite" docRef={{ tipo: "tramite", id: tid }} etiqueta="Avisarle el estado por WhatsApp" />
            </Panel>
          )}

          {edita && (
            <details className="ui-panel">
              <summary><strong>Cambiar el estado del trámite</strong></summary>
              <div className="cuerpo">
                <Formulario accion={cambiarEtapaAccion.bind(null, fid, eid, tid)} boton="Guardar el estado">
                  <label>Estado
                    <select key={t.etapa} name="etapa" defaultValue={t.etapa}>
                      {Object.entries(ETAPAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label>Si es «En espera»: motivo<input name="espera_motivo" maxLength={300} placeholder="Ej.: esperando que el cliente mande el correo" /></label>
                  <label>Días de espera (laborables)<input name="espera_dias" type="number" min={1} max={365} /></label>
                  <label>Si es «Completado»: documento que se entrega<select key={`${t.entrega_documento_id ?? "sin"}:${t.volantes.length}`} name="entrega" defaultValue={t.entrega_documento_id ?? ""}>{opcionesEntrega}</select></label>
                  <label>Si es «Completado»: respuesta o resultado (opcional)<input name="respuesta" maxLength={1000} /></label>
                </Formulario>
              </div>
            </details>
          )}

          <Panel titulo="Documentos">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {t.volantes.map((x) => <li key={x.id}><a href={`/e/${eid}/documentos/${x.id}`} target="_blank" rel="noreferrer">{x.nombre}</a>{x.descripcion && <span className="sub"> · {x.descripcion}</span>}</li>)}
              {t.volantes.length === 0 && <li className="sub">Sin documentos. Se adjuntan con una nota.</li>}
            </ul>
          </Panel>

          <NotaConFecha firmaId={fid} empresaId={eid} origen="tramite" origenId={tid} />

          <Panel titulo="Datos del cliente">
            <p style={{ marginTop: 0 }}>
              <Link href={`/e/${eid}/empresa`}>Su ficha</Link> · <Link href={`/e/${eid}/expediente`}>Su expediente</Link>
              {veSolicitudes && <> · {d.levantamiento
                ? <Link href={`/e/${eid}/solicitudes/levantamiento/${d.levantamiento.id}`}>Levantamiento: {ESTADOS_FORMULARIO[d.levantamiento.estado]?.toLowerCase()}</Link>
                : <span className="sub">sin levantamiento</span>}</>}
            </p>
            {edita && veSolicitudes && !d.levantamiento && (
              <Formulario accion={crearFormulario.bind(null, eid)} boton="Hacer el levantamiento" className="fila boton-chico">
                <input type="hidden" name="tipo" value="levantamiento" />
                <label>Versión<select name="modo" defaultValue="simple"><option value="simple">Simple</option><option value="completo">Completo</option></select></label>
              </Formulario>
            )}
          </Panel>
        </aside>
      </div>
    </Pagina>
  );
}
