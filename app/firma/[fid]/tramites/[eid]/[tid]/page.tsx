import Link from "next/link";
import { notFound } from "next/navigation";
import { CobroDelTrabajo } from "@/app/cobro-del-trabajo";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { NotaConFecha } from "@/app/nota-con-fecha";
import { PersonaDeContacto } from "@/app/persona-de-contacto";
import { comentarAccion } from "../../../../novedades-acciones";
import { accesoEmpresa, accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa, db } from "@/lib/db";
import { laborablesEntre } from "@/lib/dias-laborables";
import { ESTADOS_FORMULARIO, serviciosDeLaFirma } from "@/lib/formularios";
import { equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { empresasSuspendidas, esQuienAutoriza } from "@/lib/suspensiones";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { CLASES_LEGALES } from "@/lib/legales";
import { RevisionTrabajo } from "@/app/e/[id]/revision-trabajo";
import { detalleTramite, ETAPAS, ETAPAS_ELEGIBLES, feriadosDe, INSTITUCIONES, porEntregar, TONO_TRAMITE, tramiteCerrado } from "@/lib/tramites";
import { enHoras, minutosDe, tiemposDeTramite } from "@/lib/solicitudes";
import { cambiarEstadoSolicitud, crearFormulario } from "../../../../../e/[id]/solicitudes-acciones";
import {
  anotarTiempoTramiteAccion, cambiarEtapaAccion, cerrarTramiteAccion, elegirEntregaAccion, guardarComoTipoAccion, marcarEntregadaAccion, modificarTramiteAccion, quitarDefinitivoAccion,
  quitarTiempoTramiteAccion,
} from "../../../../tramites-acciones";
import { nombreDeEmpresa } from "@/lib/empresa-nueva";
import { NombreEmpresa } from "./nombre-empresa";
import { Pasos } from "./pasos";
import { Requisitos } from "./requisitos";
import { cobrarTramite } from "@/app/e/[id]/trabajo-acciones";

const PESTANAS = [["pasos", "Pasos"], ["resumen", "Resumen"], ["requisitos", "Requisitos"], ["archivos", "Archivos"], ["cobro", "Cobro"], ["historial", "Historial"]] as const;

export const metadata = { title: "Trámite · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Un trámite (Prioridad 1.5 del prompt de Patricia; rediseño por menú, entrega D; reconstrucción 6a): estado, plazo en días laborables, cada
// paso con su documento y sus días de espera, lo que se le pide al cliente, la entrega al cliente, la cronología de notas con fecha y los documentos. Todo el equipo con acceso al cliente lo ve.
export default async function Tramite({ params, searchParams }: {
  params: Promise<{ fid: string; eid: string; tid: string }>; searchParams: Promise<{ creado?: string; cobro?: string; paso?: string; hecho?: string; generada?: string; recibo?: string; v?: string }>;
}) {
  const { fid, eid, tid } = await params;
  const sp = await searchParams;
  if (!esUuid(eid) || !esUuid(tid)) notFound();
  const { usuario, firma } = await accesoFirma(fid, false);
  const { empresa, permisos, pestanas } = await accesoEmpresa(eid);
  const equipo = !(await soloCliente(fid, usuario.id));
  if (empresa.firma_id !== fid) notFound();
  const [d, feriados] = await Promise.all([conEmpresa(eid, async (tx) => ({
    t: await detalleTramite(tx, tid),
    nombre: await nombreDeEmpresa(tx, eid),
    // Para ponerle documento a un paso: los de este trámite y los del expediente del cliente.
    documentos: await tx<{ id: string; nombre: string; descripcion: string | null }[]>`
      SELECT id, nombre, descripcion FROM documentos
       WHERE NOT eliminado AND ((entidad = 'tramite' AND entidad_id = ${tid}) OR entidad = 'expediente' OR id = ${esUuid(sp.hecho ?? "") ? sp.hecho! : null})
       ORDER BY (entidad = 'tramite') DESC, subido_en DESC LIMIT 60`,
    levantamiento: (await tx<{ id: string; estado: string }[]>`SELECT id, estado FROM formularios WHERE tipo = 'levantamiento' AND estado <> 'descartado' ORDER BY creado DESC LIMIT 1`)[0] ?? null,
    trabajo: (await tx<{ estado: string }[]>`SELECT s.estado FROM tramites tr JOIN solicitudes s ON s.id = tr.solicitud_id WHERE tr.id = ${tid}`)[0]?.estado ?? null,
    tiempos: await tiemposDeTramite(tx, tid),
    mensajes: await tx<{ enviado_en: Date; nombre: string; quien: string | null }[]>`
      SELECT m.enviado_en, m.nombre, u.nombre AS quien FROM mensajes_enviados m LEFT JOIN usuarios u ON u.id = m.enviado_por WHERE m.ref_id = ${tid} ORDER BY m.enviado_en`,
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
  const autoriza = equipo && edita && (await esQuienAutoriza(fid, usuario.id));
  const equipoFirma = equipo ? await equipoDe(fid) : [];
  const cerrado = tramiteCerrado(t.etapa);
  const constituyendo = t.crea_empresa && equipo && d.nombre;
  const historial = [
    ...t.notas.map((x) => ({ cuando: x.creado, quien: x.autor, que: x.texto })),
    ...d.mensajes.map((x) => ({ cuando: x.enviado_en, quien: x.quien, que: `Se envió «${x.nombre}»` })),
  ].sort((a, b) => b.cuando.getTime() - a.cuando.getTime());
  const ver = PESTANAS.some(([k]) => k === sp.v) ? sp.v! : sp.generada || sp.cobro ? "cobro" : "pasos";
  const formatos = t.pendientes.some((p) => p.formato_id) ? (await plantillasDeFirma(fid)).map((p) => ({ id: p.id, nombre: p.nombre })) : [];
  const generado = esUuid(sp.paso ?? "") && esUuid(sp.hecho ?? "") ? { paso: sp.paso!, documento: sp.hecho! } : null;
  const n = laborablesEntre(hoy, t.plazo, feriados);
  const abierto = t.estado === "abierto";
  const hechos = t.pendientes.filter((p) => p.hecho).length;
  const documento = t.volantes.find((x) => x.id === t.entrega_documento_id);
  const opcionesEntrega = (
    <>
      <option value="">{t.volantes.length ? "Sin documento" : "Carga primero el documento en un paso o con un comentario"}</option>
      {t.volantes.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
    </>
  );

  return (
    <Pagina
      migas={[{ texto: "Trámites y solicitudes" }, { texto: "Trámites abiertos", href: `/firma/${fid}/tramites` }, { texto: t.tipo }]}
      titulo={t.tipo}
      aLaVista
      descripcion={<>
        {empresa.nombre}{d.nombre?.provisional && " (nombre provisional)"}{t.institucion !== "otra" && ` · ${INSTITUCIONES[t.institucion]}`}
        {(t.contacto || t.telefono) && <> · {t.contacto} {t.telefono && <a href={`tel:${t.telefono.replace(/[^\d+]/g, "")}`}>{t.telefono}</a>}</>}{" · "}
        <Chip tono={TONO_TRAMITE[t.etapa]}>{ETAPAS[t.etapa]}</Chip>{" "}
        entrega el {verFecha(t.plazo)}{abierto && (n < 0 ? ` (venció hace ${-n} días)` : n === 0 ? " (vence hoy)" : ` (faltan ${n} días)`)}
        {t.responsable ? ` · ${t.responsable}` : " · sin responsable"}
        {t.solicitud_id && veSolicitudes && <> · su solicitud: <Link href={`/e/${eid}/solicitudes/${t.solicitud_id}`}>{t.solicitud}</Link></>}
      </>}
      acciones={firma.administrador && edita ? <Formulario accion={guardarComoTipoAccion.bind(null, fid, eid, tid)} boton="Guardar como plantilla" className="fila"><></></Formulario> : undefined}
    >
      {suspendido && <p className="ui-nota aviso">Cliente suspendido por falta de pago desde el {verFecha(suspendido)}: se suspenden sus trabajos.</p>}
      {sp.generada === "emitida" && <p className="ui-nota ok" role="status">Factura emitida y en cuentas por cobrar.{sp.recibo && /^\d+$/.test(sp.recibo) ? ` El abono quedó en el recibo n.º ${sp.recibo}.` : ""}</p>}
      {sp.generada && sp.generada !== "emitida" && <p className="ui-nota aviso" role="status">La factura quedó en borrador: mira la pestaña «Cobro».</p>}
      {sp.cobro === "sin_factura" && <p className="ui-nota aviso" role="status">Quedó con su precio. La factura y el abono los hace quien factura, en «Cobro».</p>}
      {sp.cobro === "pendiente" && <p className="ui-nota aviso" role="status">El trámite se creó, pero no se pudo dejar dicho cómo se cobra. Dilo en la pestaña «Cobro».</p>}
      {sp.creado && <p className="ui-nota ok" role="status">Trámite creado.{t.requisitos.length > 0 && <> Ahora <Link href="?v=requisitos">pídele al cliente lo que falta</Link>.</>}</p>}
      {t.espera_motivo && t.etapa === "en_espera" && <p className="ui-nota">En espera: {t.espera_motivo}{t.espera_hasta && ` · hasta el ${verFecha(t.espera_hasta)}`}</p>}
      {(t.etapa === "descartado" || t.etapa === "cancelado") && t.respuesta && <p className="ui-nota">{t.respuesta}</p>}

      {equipo && (
        <RevisionTrabajo empresaId={eid} tipo="tramite" id={tid} usuarioId={usuario.id} puedeAprobar={puede(permisos, "aprobar")} puedePedir={edita && t.etapa !== "descartado" && t.etapa !== "cancelado"} enviado={!!t.entrega_enviada} />
      )}

      <nav className="ui-pestanas" aria-label="El trámite">
        {PESTANAS.filter(([k]) => equipo || (k !== "historial" && k !== "cobro")).map(([k, texto]) => (
          <Link key={k} href={`?v=${k}`} aria-current={ver === k ? "page" : undefined} scroll={false}>{texto}</Link>
        ))}
      </nav>

      {ver === "pasos" && (
        <div className="ui-pila">
          {constituyendo && <NombreEmpresa fid={fid} eid={eid} tid={tid} n={d.nombre!} edita={edita} completado={t.etapa === "completado"} administradora={firma.administrador} />}
          <Pasos fid={fid} eid={eid} t={t} hoy={hoy} edita={edita && !["descartado", "cancelado"].includes(t.etapa)} autoriza={autoriza} equipo={equipoFirma} documentos={d.documentos.map((x) => ({ ...x }))} formatos={formatos} generado={generado} />
        </div>
      )}

      {ver === "resumen" && (
        <div className="ui-pila">
          <Panel titulo="Lo que se pide">
            <p style={{ marginTop: 0, whiteSpace: "pre-wrap" }}>{t.descripcion ?? t.tipo}</p>
            <p className="sub">Empezó el {verFecha(t.fecha)}{t.dias_estimados && ` · ${t.dias_estimados} días laborables`}{t.numero && ` · volante n.º ${t.numero}`}</p>
            {t.nota_interna && <p className="ui-nota" style={{ whiteSpace: "pre-wrap" }}><strong>Nota interna:</strong> {t.nota_interna}</p>}
          </Panel>
          {edita && (
            <details className="ui-panel">
              <summary><strong>Modificar el trámite</strong></summary>
              <div className="cuerpo">
                <Formulario accion={modificarTramiteAccion.bind(null, fid, eid, tid)} boton="Guardar los cambios">
                  <label>Nombre del trámite<input name="tipo" required maxLength={120} defaultValue={t.tipo} /></label>
                  <label>Institución
                    <select name="institucion" defaultValue={t.institucion}>
                      {Object.entries(INSTITUCIONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label>Número del volante o de la solicitud<input name="numero" maxLength={60} defaultValue={t.numero ?? ""} /></label>
                  <label>Qué se pide<input name="descripcion" maxLength={1000} defaultValue={t.descripcion ?? ""} /></label>
                  <label>Fecha de entrega<input type="date" name="plazo" min={t.fecha} required defaultValue={t.plazo} /></label>
                  <label>Responsable
                    <select name="responsable" defaultValue={t.responsable_id ?? ""}>
                      <option value="">Sin responsable</option>
                      {equipoFirma.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
                    </select>
                  </label>
                  <label>Comentario (opcional; queda en la cronología)<input name="comentario" maxLength={600} placeholder="Ej.: el cliente pidió cambiar la fecha" /></label>
                </Formulario>
              </div>
            </details>
          )}

          {edita && (
            <Panel titulo="Estado">
              <Formulario key={t.etapa} accion={cambiarEtapaAccion.bind(null, fid, eid, tid)} boton="Guardar el estado" className="fila">
                <label>Estado
                  <select name="etapa" defaultValue={cerrado && t.etapa !== "completado" ? "en_proceso" : t.etapa}>
                    {ETAPAS_ELEGIBLES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                <label style={{ flex: "1 1 240px" }}>Si es «En espera de respuesta»: motivo<input name="espera_motivo" maxLength={300} /></label>
                <label style={{ width: 170 }}>Días de espera (laborables)<input name="espera_dias" type="number" min={1} max={365} /></label>
                <label style={{ flex: "1 1 240px" }}>Si es «Completado»: documento que se entrega<select key={`${t.entrega_documento_id ?? "sin"}:${t.volantes.length}`} name="entrega" defaultValue={t.entrega_documento_id ?? ""}>{opcionesEntrega}</select></label>
                <label style={{ flex: "1 1 240px" }}>Si es «Completado»: resultado (opcional)<input name="respuesta" maxLength={1000} /></label>
              </Formulario>
            </Panel>
          )}

          {/* La entrega: al terminar, la secretaria solo tiene que darle a enviar. */}
          <Panel titulo="Entrega al cliente">
            {t.entrega_enviada ? (
              <>
                <p style={{ margin: 0 }}><Chip tono="ok">Entregado</Chip> el {fechaHora(t.entrega_enviada)}{documento && <> · <a href={`/e/${eid}/documentos/${documento.id}`} target="_blank" rel="noreferrer">{documento.nombre}</a></>}.</p>
                {/* El trámite nació de una solicitud: al cerrar ese trabajo sale su factura. */}
                {t.solicitud_id && d.trabajo && !["entregada", "descartada", "cancelada"].includes(d.trabajo) && edita && veSolicitudes && (
                  <div style={{ marginTop: 12 }}>
                    <p className="sub" style={{ marginTop: 0 }}>El trabajo del que nació sigue abierto. Al marcarlo entregado, si se cobra aparte y no tiene factura, queda en borrador.</p>
                    <Formulario accion={cambiarEstadoSolicitud.bind(null, eid, t.solicitud_id, "entregada")} boton="Marcar el trabajo como entregado" className="fila boton-chico"><></></Formulario>
                  </div>
                )}
              </>
            ) : (
              <>
                {porEntregar(t) && <p className="ui-nota aviso" style={{ marginTop: 0 }}>Está listo: falta enviarlo al cliente.</p>}
                {t.pide_definitivo && t.etapa !== "completado" && !t.entrega_documento_id && (
                  <p className="ui-nota aviso" style={{ marginTop: 0 }}>Falta cargar el definitivo (por ejemplo, el documento sellado): sin él el trámite no se puede completar.</p>
                )}
                {documento && (
                  <p style={{ marginTop: 0 }}><Chip tono="ok">Definitivo</Chip> <a href={`/e/${eid}/documentos/${documento.id}`} target="_blank" rel="noreferrer">{documento.nombre}</a>
                    {t.definitivo_clase && <span className="sub"> · documento legal: {CLASES_LEGALES[t.definitivo_clase as keyof typeof CLASES_LEGALES] ?? t.definitivo_clase}, también en Documentos del cliente</span>}</p>
                )}
                {edita && (
                  <Formulario accion={elegirEntregaAccion.bind(null, fid, eid, tid)} boton={documento ? "Cambiar el definitivo" : "Guardar el definitivo"} className="fila">
                    <label style={{ flex: "2 1 240px" }}>Cargar el definitivo (PDF, foto, Word o Excel)<input type="file" data-grande name="definitivo" accept="application/pdf,image/jpeg,image/png,.docx,.xlsx" /></label>
                    <label style={{ flex: "2 1 220px" }}>…o elegir uno de este trámite<select key={t.entrega_documento_id ?? "sin"} name="entrega" defaultValue={t.entrega_documento_id ?? ""}>{opcionesEntrega}</select></label>
                    <label style={{ flex: "1 1 200px" }}>Si es un documento legal del cliente
                      <select key={t.definitivo_clase ?? "no"} name="clase" defaultValue={t.definitivo_clase ?? ""}>
                        <option value="">No es legal</option>
                        {Object.entries(CLASES_LEGALES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                      </select>
                    </label>
                  </Formulario>
                )}
                {autoriza && t.pide_definitivo && t.etapa !== "completado" && (
                  <div style={{ marginTop: 8 }}>
                    <Formulario accion={quitarDefinitivoAccion.bind(null, fid, eid, tid)} boton="Este trámite no entrega documento" className="fila boton-chico"><></></Formulario>
                  </div>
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
              <div className="ui-fila">
                <EnviarWhatsApp empresaId={eid} clave="estado_tramite" docRef={{ tipo: "tramite", id: tid }} etiqueta="Avisarle el estado por WhatsApp" />
                <EnviarWhatsApp empresaId={eid} clave="cronograma_tramite" docRef={{ tipo: "cronograma", id: tid }} etiqueta="Enviarle el cronograma por WhatsApp" />
              </div>
              <p className="sub" style={{ marginBottom: 0 }}>El cronograma es una página sin cuenta (vence a los 30 días y se retira en Mensajes predeterminados › Enlaces compartidos): ve los pasos, cuáles van hechos y cuándo se le entrega, sin notas ni documentos de trabajo. El documento final solo aparece después de enviado.</p>
            </Panel>
          )}

          <Panel titulo="Comentarios y constancias">
            {edita && (
              <Formulario accion={comentarAccion.bind(null, "tramite", eid, tid)} boton="Guardar el comentario">
                <div className="fila">
                  <label style={{ flex: "3 1 220px" }}>Comentario<input name="texto" required maxLength={800} placeholder="Ej.: objetaron el nombre, se volvió a someter" /></label>
                  {abierto && <label>Días extra (laborables)<input name="dias" type="number" min={1} max={365} /></label>}
                </div>
                <label>Constancia (opcional, hasta 3: PDF, foto, Word o Excel)<input type="file" data-grande name="archivo" multiple /></label>
                <p className="sub" style={{ margin: 0 }}>Queda en la actividad del cliente y sale en su reporte del mes.</p>
              </Formulario>
            )}
          </Panel>

          {equipo && (
            <Panel titulo="Tiempo dedicado" total={d.tiempos.length ? enHoras(minutosDe(d.tiempos)) : "sin anotar"} abierto={t.etapa === "completado"}>
              {d.tiempos.length > 0 && (
                <ul style={{ margin: "0 0 10px", paddingLeft: 18 }}>
                  {d.tiempos.map((x) => (
                    <li key={x.id}>{x.quien}: {x.dias === 1 ? "1 día" : `${x.dias} días`} de {enHoras(x.minutos_dia)} <span className="sub">({verFecha(x.fecha)})</span>
                      {edita && <Formulario accion={quitarTiempoTramiteAccion.bind(null, fid, eid, tid, x.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario>}
                    </li>
                  ))}
                </ul>
              )}
              {edita && (
                <Formulario accion={anotarTiempoTramiteAccion.bind(null, fid, eid, tid)} boton="Anotar el tiempo" className="fila">
                  <label>Quién trabajó<select name="persona" defaultValue={usuario.id}>{equipoFirma.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
                  <label style={{ width: 130 }}>Días trabajados<input name="dias" type="number" min={1} max={365} defaultValue={1} required /></label>
                  <label style={{ width: 160 }}>Horas por día<input name="horas" placeholder="2 o 1:30" required /></label>
                </Formulario>
              )}
              <p className="sub" style={{ margin: 0 }}>El total pasa a Rentabilidad.</p>
            </Panel>
          )}

          <PersonaDeContacto de="tramite" empresaId={eid} id={tid} edita={edita} />
          <NotaConFecha firmaId={fid} empresaId={eid} origen="tramite" origenId={tid} />
          {envia && <p style={{ margin: 0 }}><a className="ui-boton" href={`/firma/${fid}/tramites/${eid}/${tid}/pdf`}>Descargar resumen en PDF</a></p>}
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
          {edita && !cerrado && (
            <Panel titulo="Cerrar sin completar">
              <details>
                <summary>Descartado por el cliente</summary>
                <Formulario accion={cerrarTramiteAccion.bind(null, fid, eid, tid, "descartado")} boton="Descartar" className="fila">
                  <label style={{ flex: "1 1 100%" }}>Motivo<input name="motivo" required maxLength={500} /></label>
                </Formulario>
              </details>
              {firma.administrador && (
                <details>
                  <summary>Cancelado por la firma (error o duplicado)</summary>
                  <Formulario accion={cerrarTramiteAccion.bind(null, fid, eid, tid, "cancelado")} boton="Cancelar el trámite" className="fila">
                    <label style={{ flex: "1 1 100%" }}>Motivo<input name="motivo" required maxLength={500} /></label>
                  </Formulario>
                </details>
              )}
            </Panel>
          )}
        </div>
      )}

      {ver === "requisitos" && <Requisitos fid={fid} eid={eid} t={t} edita={edita} envia={envia} />}

      {ver === "archivos" && (
        <div className="ui-pila">
          <Panel titulo="Documentos">
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {t.volantes.map((x) => (
                <li key={x.id}>
                  <a href={`/e/${eid}/documentos/${x.id}`} target="_blank" rel="noreferrer">{x.nombre}</a>{x.descripcion && <span className="sub"> · {x.descripcion}</span>}
                  {" · "}<a href={`/e/${eid}/documentos/${x.id}`} download={x.nombre}>Descargar</a>
                  {envia && <EnviarWhatsApp empresaId={eid} clave="documento_listo" docRef={{ tipo: "expediente", id: x.id }} etiqueta="Enviar al cliente" />}
                </li>
              ))}
              {t.volantes.length === 0 && <li className="sub">Sin documentos. Se cargan en un paso o con un comentario.</li>}
            </ul>
          </Panel>

        </div>
      )}

      {ver === "cobro" && equipo && (
        <div className="ui-pila">
          {t.solicitud_id && veSolicitudes && <CobroDelTrabajo empresaId={eid} solicitudId={t.solicitud_id} />}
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

          {!sinCobro && !(t.solicitud_id && veSolicitudes) && <div className="ui-panel"><div className="cuerpo"><p className="sub" style={{ margin: 0 }}>No tienes acceso al cobro de este trámite, o falta elegir la empresa que factura.</p></div></div>}
        </div>
      )}

      {ver === "historial" && equipo && (
        <Panel titulo="Historial">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {historial.map((x, i) => <li key={i}><span className="sub">{fechaHora(x.cuando)}{x.quien && ` · ${x.quien}`} · </span>{x.que}</li>)}
            {historial.length === 0 && <li className="sub">Todavía no hay movimientos.</li>}
          </ul>
        </Panel>
      )}
    </Pagina>
  );
}
