import Link from "next/link";
import { notFound } from "next/navigation";
import { CobroDelTrabajo } from "@/app/cobro-del-trabajo";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, type Tono } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { NotaConFecha } from "@/app/nota-con-fecha";
import { PersonaDeContacto } from "@/app/persona-de-contacto";
import { comentarAccion, fechaSolicitudAccion } from "@/app/firma/novedades-acciones";
import { comentariosDeSolicitud } from "@/lib/novedades";
import { accesoEmpresa, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { AL_ENTREGAR, EN_BORRADOR, type AlEntregar, type EnBorrador } from "@/lib/facturar-trabajo";
import { ESTADOS_SOLICITUD, ORIGENES_SOLICITUD, PASOS_SOLICITUD, PRIORIDADES } from "@/lib/formularios";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { DocumentoTerminado } from "./documento";
import { ESTADOS_REQUISITO, faltan, listarRequisitos, textoRequisitos } from "@/lib/trabajos";
import { ETAPAS } from "@/lib/tramites";
import { cambiarEstadoSolicitud } from "../../solicitudes-acciones";
import { agregarRequisito, cargarRequisitos, marcarRequisito } from "../../trabajo-acciones";

export const metadata = { title: "Trabajo · Empire Tax & Legal" };

type Trabajo = {
  id: string; origen: string; tipo: string; servicio_id: string | null; servicio: string | null; descripcion: string; para_que: string | null; fecha_requerida: string | null;
  prioridad: string; estado: string; responsable: string | null; creado: Date; tipo_solicitud_id: string | null; documento_id: string | null;
};
const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" }) ?? "";

// El trabajo: la solicitud de un cliente con lo que se le pide (requisitos) y su cobro (Prioridad 2.2, P2d; reconstrucción 3d).
export default async function TrabajoPantalla({ params, searchParams }: { params: Promise<{ id: string; sid: string }>; searchParams: Promise<{ factura?: string; generada?: string; recibo?: string; nueva?: string; hecho?: string; cobro?: string }> }) {
  const { id, sid } = await params;
  const { factura: aviso, generada, recibo, nueva, hecho, cobro: falta } = await searchParams;
  if (!esUuid(sid)) notFound();
  const { permisos, empresa, usuario, paraClientes } = await accesoEmpresa(id);
  if (paraClientes) notFound();
  const datos = await conEmpresa(id, async (tx) => {
    const [t] = await tx<Trabajo[]>`
      SELECT s.id, s.origen, s.tipo, s.servicio_id, s.servicio, s.descripcion, s.para_que, to_char(s.fecha_requerida, 'YYYY-MM-DD') AS fecha_requerida, s.prioridad, s.estado,
             u.nombre AS responsable, s.creado, s.tipo_solicitud_id, s.documento_id
        FROM solicitudes s LEFT JOIN usuarios u ON u.id = s.responsable_id WHERE s.id = ${sid}`;
    const tramites = await tx<{ id: string; tipo: string; etapa: string; plazo: string }[]>`
      SELECT id, tipo, etapa, to_char(plazo, 'YYYY-MM-DD') AS plazo FROM tramites WHERE solicitud_id = ${sid} ORDER BY creado`;
    const constancias = await tx<{ id: string; nombre: string; descripcion: string | null }[]>`
      SELECT id, nombre, descripcion FROM documentos WHERE entidad = 'solicitud' AND entidad_id = ${sid} AND NOT eliminado ORDER BY subido_en`;
    return t ? { t, requisitos: await listarRequisitos(tx, sid), tramites, constancias, comentarios: await comentariosDeSolicitud(tx, sid) } : null;
  });
  if (!datos) notFound();
  const { t, requisitos, tramites, constancias, comentarios } = datos;
  const envia = puede(permisos, "exportar");
  const registra = puede(permisos, "registrar");
  const deLaFirma = !(await soloCliente(empresa.firma_id, usuario.id));

  const pendientes = faltan(requisitos);
  const cerrada = ["entregada", "descartada"].includes(t.estado);
  const alEntregar = t.estado === "entregada" && aviso && Object.hasOwn(AL_ENTREGAR, aviso) ? (aviso as AlEntregar) : null;

  const tonoEstado: Tono = t.estado === "entregada" ? "ok" : t.estado === "descartada" ? "neutro" : t.estado === "recibida" || t.estado === "completada" ? "aviso" : "info";
  // «Completada» se alcanza con el documento; y una con tipo se entrega desde su documento, no con el botón general.
  const botones = (PASOS_SOLICITUD[t.estado] ?? []).filter((e) => e !== "cotizada" && e !== "completada" && !((t.tipo_solicitud_id || t.documento_id) && e === "entregada"));

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Solicitudes y formularios", href: `/e/${id}/solicitudes` }, { texto: t.servicio ?? (t.tipo === "requerimiento" ? "Requerimiento" : "Trabajo") }]}
      titulo={t.servicio ?? (t.tipo === "requerimiento" ? "Requerimiento" : "Trabajo")}
      descripcion={<>{empresa.nombre} · <Chip tono={tonoEstado}>{ESTADOS_SOLICITUD[t.estado]}</Chip> · prioridad {PRIORIDADES[t.prioridad].toLowerCase()} · {ORIGENES_SOLICITUD[t.origen]}, {fechaHora(t.creado)}{t.responsable && ` · ${t.responsable}`}</>}
    >
      {nueva && !cerrada && (
        <p className="ui-nota ok" role="status">
          Solicitud creada.{pendientes > 0 ? " Ahora pídele al cliente lo que falta: el mensaje está listo en «Requisitos»." : ""}
        </p>
      )}
      {(falta === "sin_factura" || falta === "pendiente") && (
        <p className="ui-nota aviso" role="status">
          {falta === "sin_factura" ? "Quedó anotado con su precio. La factura y el abono los hace quien factura, en el cuadro «Cobro»." : "Se anotó, pero la factura no se pudo generar: revísalo en el cuadro «Cobro»."}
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
          Trabajo entregado. {AL_ENTREGAR[alEntregar]}
        </p>
      )}
      {/* La solicitud es lo que se pide y se cobra; el trámite es el trabajo y nace de ella (rediseño por menú, entrega D). */}
      {deLaFirma && (tramites.length > 0 || (registra && !cerrada)) && (
        <Panel titulo="Trámite">
          {tramites.map((x) => (
            <p key={x.id} style={{ margin: "0 0 6px" }}>
              <Link href={`/firma/${empresa.firma_id}/tramites/${id}/${x.id}`}>{x.tipo}</Link> · {ETAPAS[x.etapa]} · entrega estimada el {verFecha(x.plazo)}
            </p>
          ))}
          {registra && !cerrada && (
            <Link className="ui-boton primario" href={`/firma/${empresa.firma_id}/tramites?${new URLSearchParams({ nuevo: "1", cliente: id, nombre: (t.servicio ?? t.descripcion).slice(0, 120), solicitud: t.id })}`}>
              {tramites.length ? "Crear otro trámite" : "Crear el trámite de este trabajo"}
            </Link>
          )}
        </Panel>
      )}
      <Panel titulo="Lo que se pide">
        <p style={{ marginTop: 0 }}>{t.descripcion}</p>
        {t.para_que && <p className="sub">Para: {t.para_que}</p>}
        {t.fecha_requerida && <p className="sub">Para cuándo: {verFecha(t.fecha_requerida)}</p>}
        {deLaFirma && registra && !["entregada", "descartada"].includes(t.estado) && (
          <Formulario accion={fechaSolicitudAccion.bind(null, id, t.id)} boton={t.fecha_requerida ? "Cambiar la fecha" : "Poner la fecha"} className="fila boton-chico">
            <label>Fecha de entrega<input type="date" name="fecha" required defaultValue={t.fecha_requerida ?? ""} /></label>
          </Formulario>
        )}
        {registra && botones.length > 0 && (
          <div className="fila" style={{ marginTop: 8 }}>
            {botones.map((e) => (
              <Formulario key={e} accion={cambiarEstadoSolicitud.bind(null, id, t.id, e)} boton={ESTADOS_SOLICITUD[e]} className="fila boton-chico"><span /></Formulario>
            ))}
          </div>
        )}
        {pendientes > 0 && !cerrada && t.estado !== "completada" && <p className="ui-nota aviso">{pendientes === 1 ? "Falta 1 requisito obligatorio" : `Faltan ${pendientes} requisitos obligatorios`}: sin {pendientes === 1 ? "él" : "ellos"} el trabajo no se puede {t.tipo_solicitud_id ? "completar" : "entregar"}.</p>}
      </Panel>

      {(t.tipo_solicitud_id || t.documento_id) && deLaFirma && (
        <DocumentoTerminado empresaId={id} firmaId={empresa.firma_id} solicitudId={t.id} tipoId={t.tipo_solicitud_id} estado={t.estado} documentoId={t.documento_id}
          hecho={hecho && esUuid(hecho) ? hecho : null} faltan={pendientes} permisos={permisos} />
      )}

      {deLaFirma && (
        <Panel titulo="Comentarios y constancias">
          {!cerrada && !t.documento_id && constancias.length === 0 && (
            <p className="ui-nota aviso" style={{ marginTop: 0 }}>Para darla por concluida, carga lo que se le entregó: el documento o la foto de que quedó listo.</p>
          )}
          {registra && (
            <Formulario accion={comentarAccion.bind(null, "solicitud", id, t.id)} boton="Guardar el comentario">
              <div className="fila">
                <label style={{ flex: "3 1 220px" }}>Comentario<input name="texto" required maxLength={800} /></label>
                {!cerrada && <label>Días extra (laborables)<input name="dias" type="number" min={1} max={365} /></label>}
              </div>
              <label>Constancia (opcional, hasta 3: PDF, foto, Word o Excel)<input type="file" data-grande name="archivo" multiple /></label>
              <p className="sub" style={{ margin: 0 }}>Queda en la actividad del cliente y sale en su reporte del mes.</p>
            </Formulario>
          )}
          <ul style={{ margin: "12px 0 0", paddingLeft: 18 }}>
            {constancias.map((x) => (
              <li key={x.id}>
                <a href={`/e/${id}/documentos/${x.id}`} target="_blank" rel="noreferrer">{x.nombre}</a>{x.descripcion && <span className="sub"> · {x.descripcion}</span>}
                {" · "}<a href={`/e/${id}/documentos/${x.id}`} download={x.nombre}>Descargar</a>
                {envia && <EnviarWhatsApp empresaId={id} clave="documento_listo" docRef={{ tipo: "expediente", id: x.id }} etiqueta="Enviar al cliente" />}
              </li>
            ))}
            {comentarios.map((x) => <li key={x.id}><strong>{verFecha(x.fecha)}</strong> · {x.texto}{x.autor && <span className="sub"> · {x.autor}</span>}</li>)}
          </ul>
        </Panel>
      )}

      {deLaFirma && <PersonaDeContacto de="solicitud" empresaId={id} id={t.id} edita={registra} />}
      {deLaFirma && envia && <p><a className="ui-boton" href={`/e/${id}/solicitudes/${t.id}/pdf`}>Descargar resumen en PDF</a></p>}

      <NotaConFecha firmaId={empresa.firma_id} empresaId={id} origen="solicitud" origenId={t.id} />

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

      <CobroDelTrabajo empresaId={id} solicitudId={t.id} />
    </Pagina>
  );
}
