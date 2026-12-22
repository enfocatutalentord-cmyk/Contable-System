import Link from "next/link";
import { notFound } from "next/navigation";
import { CobroDelTrabajo } from "@/app/cobro-del-trabajo";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { NotaConFecha } from "@/app/nota-con-fecha";
import { comentarAccion, fechaSolicitudAccion } from "@/app/firma/novedades-acciones";
import { comentariosDeSolicitud } from "@/lib/novedades";
import { accesoEmpresa, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { AL_ENTREGAR, EN_BORRADOR, type AlEntregar, type EnBorrador } from "@/lib/facturar-trabajo";
import { ESTADOS_SOLICITUD, ORIGENES_SOLICITUD, PASOS_SOLICITUD, PRIORIDADES } from "@/lib/formularios";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { RevisionTrabajo } from "../../revision-trabajo";
import { avance, enHoras, minutosDe, tiemposDe, TONO_SOLICITUD } from "@/lib/solicitudes";
import { adjuntarSolicitudAccion, anotarTiempoAccion, cerrarSolicitudAccion, modificarSolicitudAccion, quitarTiempoAccion } from "../../solicitud-acciones";
import { DocumentoTerminado } from "./documento";
import { ESTADOS_REQUISITO, faltan, listarRequisitos, textoRequisitos } from "@/lib/trabajos";
import { ETAPAS } from "@/lib/tramites";
import { cambiarEstadoSolicitud } from "../../solicitudes-acciones";
import { agregarRequisito, cargarRequisitos, marcarRequisito } from "../../trabajo-acciones";

export const metadata = { title: "Trabajo · Empire Tax & Legal" };

type Trabajo = {
  id: string; origen: string; tipo: string; servicio_id: string | null; servicio: string | null; descripcion: string; para_que: string | null; fecha_requerida: string | null;
  prioridad: string; estado: string; responsable: string | null; creado: Date; tipo_solicitud_id: string | null; documento_id: string | null;
  responsable_id: string | null; contacto: string | null; telefono: string | null; notas: string | null; cerrada_motivo: string | null; creador: string | null;
};
const PESTANAS = [["resumen", "Resumen"], ["requisitos", "Requisitos"], ["archivos", "Archivos"], ["cobro", "Cobro"], ["historial", "Historial"]] as const;
const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" }) ?? "";

// El trabajo: la solicitud de un cliente con lo que se le pide (requisitos) y su cobro (Prioridad 2.2, P2d; reconstrucción 3d).
export default async function TrabajoPantalla({ params, searchParams }: { params: Promise<{ id: string; sid: string }>; searchParams: Promise<{ v?: string; factura?: string; generada?: string; recibo?: string; nueva?: string; hecho?: string; cobro?: string }> }) {
  const { id, sid } = await params;
  const { v, factura: aviso, generada, recibo, nueva, hecho, cobro: falta } = await searchParams;
  if (!esUuid(sid)) notFound();
  const { permisos, empresa, usuario, paraClientes, adminFirma } = await accesoEmpresa(id);
  if (paraClientes) notFound();
  const datos = await conEmpresa(id, async (tx) => {
    const [t] = await tx<Trabajo[]>`
      SELECT s.id, s.origen, s.tipo, s.servicio_id, s.servicio, s.descripcion, s.para_que, to_char(s.fecha_requerida, 'YYYY-MM-DD') AS fecha_requerida, s.prioridad, s.estado,
             u.nombre AS responsable, s.creado, s.tipo_solicitud_id, s.documento_id, s.responsable_id, s.contacto_nombre AS contacto, s.contacto_telefono AS telefono,
             s.notas, s.cerrada_motivo, c.nombre AS creador
        FROM solicitudes s LEFT JOIN usuarios u ON u.id = s.responsable_id LEFT JOIN usuarios c ON c.id = s.creado_por WHERE s.id = ${sid}`;
    if (!t) return null;
    return {
      t,
      requisitos: await listarRequisitos(tx, sid),
      tramites: await tx<{ id: string; tipo: string; etapa: string; plazo: string }[]>`
        SELECT id, tipo, etapa, to_char(plazo, 'YYYY-MM-DD') AS plazo FROM tramites WHERE solicitud_id = ${sid} ORDER BY creado`,
      documentos: await tx<{ id: string; entidad: string; nombre: string; descripcion: string | null; subido_en: Date; quien: string | null }[]>`
        SELECT d.id, d.entidad, d.nombre, d.descripcion, d.subido_en, u.nombre AS quien FROM documentos d LEFT JOIN usuarios u ON u.id = d.subido_por
         WHERE d.entidad IN ('solicitud', 'solicitud_adjunto') AND d.entidad_id = ${sid} AND NOT d.eliminado ORDER BY d.subido_en`,
      comentarios: await comentariosDeSolicitud(tx, sid),
      tiempos: await tiemposDe(tx, sid),
      mensajes: await tx<{ enviado_en: Date; nombre: string; quien: string | null }[]>`
        SELECT m.enviado_en, m.nombre, u.nombre AS quien FROM mensajes_enviados m LEFT JOIN usuarios u ON u.id = m.enviado_por WHERE m.ref_id = ${sid} ORDER BY m.enviado_en`,
      cambios: await tx<{ fecha: Date; antes: string; despues: string; quien: string | null }[]>`
        SELECT a.fecha, a.antes->>'estado' AS antes, a.despues->>'estado' AS despues, u.nombre AS quien FROM auditoria a LEFT JOIN usuarios u ON u.id = a.usuario_id
         WHERE a.tabla = 'solicitudes' AND a.registro_id = ${sid} AND a.accion = 'update' AND a.antes->>'estado' IS DISTINCT FROM a.despues->>'estado' ORDER BY a.fecha`,
    };
  });
  if (!datos) notFound();
  const { t, requisitos, tramites, documentos, comentarios, tiempos, mensajes, cambios } = datos;
  const envia = puede(permisos, "exportar");
  const registra = puede(permisos, "registrar");
  const deLaFirma = !(await soloCliente(empresa.firma_id, usuario.id));
  const equipo = deLaFirma ? await equipoDe(empresa.firma_id) : [];

  const pendientes = faltan(requisitos);
  const av = avance(requisitos);
  const cerrada = ["entregada", "descartada", "cancelada"].includes(t.estado);
  const alEntregar = t.estado === "entregada" && aviso && Object.hasOwn(AL_ENTREGAR, aviso) ? (aviso as AlEntregar) : null;
  const ver = PESTANAS.some(([k]) => k === v) ? v! : hecho ? "archivos" : generada || falta ? "cobro" : "resumen";
  const nombre = t.servicio ?? (t.tipo === "requerimiento" ? "Requerimiento" : "Trabajo");
  const constancias = documentos.filter((x) => x.entidad === "solicitud");
  const delCliente = documentos.filter((x) => x.entidad === "solicitud_adjunto");

  // «Lista por enviar» se alcanza con el documento; descartar y cancelar piden motivo (abajo).
  const botones = (PASOS_SOLICITUD[t.estado] ?? []).filter((e) => !["cotizada", "completada", "descartada", "cancelada"].includes(e) && !((t.tipo_solicitud_id || t.documento_id) && e === "entregada"));
  const historial = [
    { cuando: t.creado, quien: t.creador, que: `Se anotó · ${ORIGENES_SOLICITUD[t.origen]}` },
    ...cambios.map((x) => ({ cuando: x.fecha, quien: x.quien, que: `Pasó de «${ESTADOS_SOLICITUD[x.antes]}» a «${ESTADOS_SOLICITUD[x.despues]}»` })),
    ...comentarios.map((x) => ({ cuando: x.creado, quien: x.autor, que: x.texto })),
    ...mensajes.map((x) => ({ cuando: x.enviado_en, quien: x.quien, que: `Se envió «${x.nombre}»` })),
    ...documentos.map((x) => ({ cuando: x.subido_en, quien: x.quien, que: `Archivo ${x.entidad === "solicitud" ? "entregado" : "del cliente"}: ${x.nombre}` })),
  ].sort((a, b) => b.cuando.getTime() - a.cuando.getTime());

  const enlacesDe = (lista: typeof delCliente, enviar: boolean) => (
    <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
      {lista.map((x) => (
        <li key={x.id}>
          <a href={`/e/${id}/documentos/${x.id}`} target="_blank" rel="noreferrer">{x.nombre}</a>
          {" · "}<a href={`/e/${id}/documentos/${x.id}`} download={x.nombre}>Descargar</a>
          {enviar && envia && <EnviarWhatsApp empresaId={id} clave="documento_listo" docRef={{ tipo: "expediente", id: x.id }} etiqueta="Enviar al cliente" />}
        </li>
      ))}
    </ul>
  );

  return (
    <Pagina
      migas={[{ texto: "Solicitudes", href: `/firma/${empresa.firma_id}/solicitudes` }, { texto: empresa.nombre, href: `/e/${id}/solicitudes` }, { texto: nombre }]}
      titulo={nombre}
      aLaVista
      descripcion={<>
        {empresa.nombre}{(t.contacto || t.telefono) && <> · {t.contacto} {t.telefono && <a href={`tel:${t.telefono.replace(/[^\d+]/g, "")}`}>{t.telefono}</a>}</>}{" · "}
        <Chip tono={TONO_SOLICITUD[t.estado]}>{ESTADOS_SOLICITUD[t.estado]}</Chip>{" "}
        {t.fecha_requerida ? `para el ${verFecha(t.fecha_requerida)}` : "sin fecha"} · prioridad {PRIORIDADES[t.prioridad].toLowerCase()}{t.responsable && ` · ${t.responsable}`}
      </>}
    >
      {av.total > 0 && (
        <p className="ui-avance">
          <span className="sub" style={{ margin: 0 }}>{av.recibidos} de {av.total} requisitos recibidos</span>
          <progress value={av.recibidos} max={av.total} />
        </p>
      )}
      {nueva && !cerrada && (
        <p className="ui-nota ok" role="status">
          Solicitud guardada y puesta en la agenda de {t.responsable ?? "quien la trabaja"}.{pendientes > 0 && <> Ahora <Link href={`?v=requisitos`}>pídele al cliente lo que falta</Link>.</>}
        </p>
      )}
      {(falta === "sin_factura" || falta === "pendiente") && (
        <p className="ui-nota aviso" role="status">
          {falta === "sin_factura" ? "Quedó anotado con su precio. La factura y el abono los hace quien factura, en la pestaña «Cobro»." : "Se anotó, pero la factura no se pudo generar: revísalo en la pestaña «Cobro»."}
        </p>
      )}
      {generada && (generada === "emitida" || Object.hasOwn(EN_BORRADOR, generada)) && (
        <p className={generada === "emitida" ? "ui-nota ok" : "ui-nota aviso"} role="status">
          {generada === "emitida"
            ? `Factura emitida y en cuentas por cobrar.${recibo && /^\d+$/.test(recibo) ? ` El abono quedó en el recibo n.º ${recibo}, con su comprobante.` : ""}`
            : `La factura quedó en borrador: ${EN_BORRADOR[generada as EnBorrador]}.`}
        </p>
      )}
      {alEntregar && (
        <p className={["creada", "ya", "propuesta_facturada", "incluido"].includes(alEntregar) ? "ui-nota ok" : "ui-nota aviso"} role="status">
          Trabajo completado. {AL_ENTREGAR[alEntregar]}
        </p>
      )}
      {t.cerrada_motivo && ["descartada", "cancelada"].includes(t.estado) && <p className="ui-nota">Motivo: {t.cerrada_motivo}</p>}

      {deLaFirma && (
        <RevisionTrabajo empresaId={id} tipo="solicitud" id={t.id} usuarioId={usuario.id} puedeAprobar={puede(permisos, "aprobar")} puedePedir={registra && t.estado !== "descartada" && t.estado !== "cancelada"} enviado={t.estado === "entregada"} />
      )}

      <nav className="ui-pestanas" aria-label="La solicitud">
        {PESTANAS.filter(([k]) => deLaFirma || k !== "historial").map(([k, texto]) => (
          <Link key={k} href={`?v=${k}`} aria-current={ver === k ? "page" : undefined} scroll={false}>{texto}</Link>
        ))}
      </nav>

      {ver === "resumen" && (
        <div className="ui-pila">
          <Panel titulo="Lo que se pide">
            <p style={{ marginTop: 0, whiteSpace: "pre-wrap" }}>{t.descripcion}</p>
            {t.para_que && <p className="sub">Para: {t.para_que}</p>}
            {t.notas && <p className="ui-nota" style={{ whiteSpace: "pre-wrap" }}><strong>Nota interna:</strong> {t.notas}</p>}
            {pendientes > 0 && !cerrada && t.estado !== "completada" && <p className="ui-nota aviso">{pendientes === 1 ? "Falta 1 requisito obligatorio" : `Faltan ${pendientes} requisitos obligatorios`}: sin {pendientes === 1 ? "él" : "ellos"} el trabajo no se puede completar.</p>}
            {registra && botones.length > 0 && (
              <div className="fila" style={{ marginTop: 8 }}>
                {botones.map((e) => (
                  <Formulario key={e} accion={cambiarEstadoSolicitud.bind(null, id, t.id, e)} boton={ESTADOS_SOLICITUD[e]} className="fila boton-chico"><span /></Formulario>
                ))}
              </div>
            )}
            {deLaFirma && registra && !cerrada && (
              <Formulario accion={fechaSolicitudAccion.bind(null, id, t.id)} boton={t.fecha_requerida ? "Cambiar la fecha" : "Poner la fecha"} className="fila boton-chico">
                <label>Fecha de entrega<input type="date" name="fecha" required defaultValue={t.fecha_requerida ?? ""} /></label>
              </Formulario>
            )}
            {deLaFirma && registra && !cerrada && (
              <details style={{ marginTop: 12 }}>
                <summary>Modificar los datos</summary>
                <Formulario key={`${t.servicio}${t.descripcion}${t.fecha_requerida}${t.responsable_id}${t.contacto}`} accion={modificarSolicitudAccion.bind(null, id, t.id)} boton="Guardar los cambios" className="formulario">
                  <div className="fila">
                    <label style={{ flex: "2 1 260px" }}>Servicio<input name="servicio" maxLength={200} defaultValue={t.servicio ?? ""} /></label>
                    <label>Responsable<select name="responsable" required defaultValue={t.responsable_id ?? ""}><option value="" disabled>Elige</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
                    <label>Para cuándo<input type="date" name="fecha_requerida" defaultValue={t.fecha_requerida ?? ""} /></label>
                    <label>Prioridad<select name="prioridad" defaultValue={t.prioridad}>{Object.entries(PRIORIDADES).map(([k, x]) => <option key={k} value={k}>{x}</option>)}</select></label>
                    <label>Persona que solicita<input name="contacto" maxLength={120} defaultValue={t.contacto ?? ""} /></label>
                    <label>Número de contacto<input name="telefono" type="tel" maxLength={40} defaultValue={t.telefono ?? ""} /></label>
                  </div>
                  <label>Detalle<textarea name="descripcion" rows={3} required maxLength={2000} defaultValue={t.descripcion} /></label>
                  <label>Notas internas<textarea name="notas" rows={2} maxLength={2000} defaultValue={t.notas ?? ""} /></label>
                </Formulario>
              </details>
            )}
          </Panel>

          {deLaFirma && registra && (
            <Panel titulo="Comentar">
              <Formulario accion={comentarAccion.bind(null, "solicitud", id, t.id)} boton="Guardar el comentario">
                <div className="fila">
                  <label style={{ flex: "3 1 220px" }}>Comentario<input name="texto" required maxLength={800} /></label>
                  {!cerrada && <label>Días extra (laborables)<input name="dias" type="number" min={1} max={365} /></label>}
                </div>
                <label>Constancia de lo entregado (opcional, hasta 3)<input type="file" data-grande name="archivo" multiple /></label>
                <p className="sub" style={{ margin: 0 }}>Queda en la actividad del cliente y sale en su reporte del mes.</p>
              </Formulario>
            </Panel>
          )}

          {deLaFirma && (
            <Panel titulo="Tiempo dedicado" total={tiempos.length ? enHoras(minutosDe(tiempos)) : "sin anotar"} abierto={t.estado === "completada" || t.estado === "entregada"}>
              {tiempos.length > 0 && (
                <ul style={{ margin: "0 0 10px", paddingLeft: 18 }}>
                  {tiempos.map((x) => (
                    <li key={x.id}>
                      {x.quien}: {x.dias === 1 ? "1 día" : `${x.dias} días`} de {enHoras(x.minutos_dia)} <span className="sub">({verFecha(x.fecha)})</span>
                      {registra && <Formulario accion={quitarTiempoAccion.bind(null, id, t.id, x.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario>}
                    </li>
                  ))}
                </ul>
              )}
              {registra && (
                <Formulario accion={anotarTiempoAccion.bind(null, id, t.id)} boton="Anotar el tiempo" className="fila">
                  <label>Quién trabajó<select name="persona" defaultValue={usuario.id}>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
                  <label style={{ width: 130 }}>Días trabajados<input name="dias" type="number" min={1} max={365} defaultValue={1} required /></label>
                  <label style={{ width: 160 }}>Horas por día<input name="horas" placeholder="2 o 1:30" required /></label>
                </Formulario>
              )}
              <p className="sub" style={{ margin: 0 }}>El total pasa a Rentabilidad.</p>
            </Panel>
          )}

          {/* La solicitud es lo que se pide y se cobra; el trámite es el trabajo y nace de ella. */}
          {deLaFirma && (tramites.length > 0 || (registra && !cerrada)) && (
            <Panel titulo="Trámite">
              {tramites.map((x) => (
                <p key={x.id} style={{ margin: "0 0 6px" }}>
                  <Link href={`/firma/${empresa.firma_id}/tramites/${id}/${x.id}`}>{x.tipo}</Link> · {ETAPAS[x.etapa]} · entrega estimada el {verFecha(x.plazo)}
                </p>
              ))}
              {registra && !cerrada && (
                <Link className="ui-boton" href={`/firma/${empresa.firma_id}/tramites/nuevo?${new URLSearchParams({ cliente: id, nombre: (t.servicio ?? t.descripcion).slice(0, 120), solicitud: t.id })}`}>
                  {tramites.length ? "Crear otro trámite" : "Crear el trámite de este trabajo"}
                </Link>
              )}
            </Panel>
          )}

          <NotaConFecha firmaId={empresa.firma_id} empresaId={id} origen="solicitud" origenId={t.id} />
          {deLaFirma && envia && <p style={{ margin: 0 }}><a className="ui-boton" href={`/e/${id}/solicitudes/${t.id}/pdf`}>Descargar resumen en PDF</a></p>}

          {deLaFirma && registra && !cerrada && (
            <Panel titulo="Cerrar sin completar">
              <details>
                <summary>Descartada por el cliente</summary>
                <Formulario accion={cerrarSolicitudAccion.bind(null, id, t.id, "descartada")} boton="Descartar" className="fila">
                  <label style={{ flex: "1 1 100%" }}>Motivo<input name="motivo" required maxLength={500} /></label>
                </Formulario>
              </details>
              {adminFirma && (
                <details>
                  <summary>Cancelada por la firma (error o duplicado)</summary>
                  <Formulario accion={cerrarSolicitudAccion.bind(null, id, t.id, "cancelada")} boton="Cancelar la solicitud" className="fila">
                    <label style={{ flex: "1 1 100%" }}>Motivo<input name="motivo" required maxLength={500} /></label>
                  </Formulario>
                </details>
              )}
            </Panel>
          )}
        </div>
      )}

      {ver === "requisitos" && (
        <Panel titulo="Requisitos">
          {requisitos.length === 0 ? (
            <>
              <p className="sub">Todavía no se le han pedido requisitos a este cliente para este trabajo.</p>
              {registra && t.servicio_id && <Formulario accion={cargarRequisitos.bind(null, id, t.id)} boton="Cargar los requisitos del servicio" className="fila"><span /></Formulario>}
            </>
          ) : (
            <div className="ui-tabla" style={{ marginBottom: 12 }}>
              <table>
                <thead><tr><th>Qué se le pide</th><th>Estado</th><th /></tr></thead>
                <tbody>
                  {requisitos.map((r) => (
                    <tr key={r.id} style={r.estado === "pendiente" ? undefined : { opacity: 0.7 }}>
                      <td>{r.texto}{!r.obligatorio && <span className="sub"> (opcional)</span>}</td>
                      <td><Chip tono={r.estado === "recibido" ? "ok" : r.estado === "pendiente" ? "aviso" : "neutro"}>{ESTADOS_REQUISITO[r.estado]}</Chip>{r.recibido_en && <div className="sub" style={{ margin: 0 }}>{fechaHora(r.recibido_en)}{r.recibido_por && ` · ${r.recibido_por}`}</div>}</td>
                      <td className="num" style={{ whiteSpace: "nowrap" }}>
                        {registra && (["recibido", "no_aplica", "pendiente"] as const).filter((e) => e !== r.estado).map((e) => (
                          <Formulario key={e} accion={marcarRequisito.bind(null, id, r.id, e)} boton={e === "pendiente" ? "Devolver a pendiente" : e === "recibido" ? "Recibido" : "No aplica"} className="fila boton-chico"><span /></Formulario>
                        ))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {registra && (
            <Formulario accion={agregarRequisito.bind(null, id, t.id)} boton="Agregar un requisito" className="fila">
              <label style={{ flex: "2 1 280px" }}>Otro requisito para este trabajo<input name="texto" maxLength={300} required /></label>
              <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="opcional" style={{ minHeight: 0 }} /> Es opcional</label>
            </Formulario>
          )}
          {deLaFirma && puede(permisos, "exportar") && textoRequisitos(requisitos) && (
            <p style={{ marginTop: 12 }}><EnviarWhatsApp empresaId={id} clave="requisitos_servicio" docRef={{ tipo: "pedido", id: t.id }} etiqueta="Pedirle lo que falta por WhatsApp" /></p>
          )}
        </Panel>
      )}

      {ver === "archivos" && (
        <div className="ui-pila">
          <Panel titulo="Lo que mandó el cliente">
            {delCliente.length === 0 ? <p className="sub" style={{ marginTop: 0 }}>Todavía nada.</p> : enlacesDe(delCliente, false)}
            {registra && (
              <Formulario accion={adjuntarSolicitudAccion.bind(null, id, t.id)} boton="Guardar el archivo" className="fila">
                <label>Archivos o fotos (hasta 5)<input type="file" data-grande name="adjunto" multiple required /></label>
              </Formulario>
            )}
          </Panel>
          {(t.tipo_solicitud_id || t.documento_id) && deLaFirma && (
            <DocumentoTerminado empresaId={id} firmaId={empresa.firma_id} solicitudId={t.id} tipoId={t.tipo_solicitud_id} estado={t.estado} documentoId={t.documento_id}
              hecho={hecho && esUuid(hecho) ? hecho : null} faltan={pendientes} permisos={permisos} />
          )}
          {deLaFirma && (
            <Panel titulo="Constancias de lo entregado">
              {constancias.length === 0
                ? <p className="sub" style={{ margin: 0 }}>Se cargan con un comentario, en «Resumen». {!cerrada && !t.documento_id && "Para completar la solicitud hace falta el documento o la foto de lo entregado."}</p>
                : enlacesDe(constancias, true)}
            </Panel>
          )}
        </div>
      )}

      {ver === "cobro" && <CobroDelTrabajo empresaId={id} solicitudId={t.id} />}

      {ver === "historial" && deLaFirma && (
        <Panel titulo="Historial">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {historial.map((x, i) => <li key={i}><span className="sub">{fechaHora(x.cuando)}{x.quien && ` · ${x.quien}`} · </span>{x.que}</li>)}
          </ul>
        </Panel>
      )}
    </Pagina>
  );
}
