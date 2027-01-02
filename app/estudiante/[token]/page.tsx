import { Formulario } from "@/app/formulario";
import { Chip } from "@/app/ui/componentes";
import { aCentavos, deCentavos, verFecha, verMonto } from "@/lib/montos";
import { enEmpresaPublica, estudianteDelEnlace, portalDe } from "@/lib/talleres-portal";
import { Portada, Tarjeta } from "../../ui/portada";
import { asistenciaMia, avisarPago, entregarTarea, irALaEncuesta } from "./acciones";

export const metadata = { title: "Mi taller · Laboratorio de Imperios", robots: { index: false, follow: false }, referrer: "no-referrer" };
export const dynamic = "force-dynamic";

export default async function Estudiante({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const yo = await estudianteDelEnlace(token);
  if (!yo) {
    return <Portada ancho={560}><Tarjeta titulo="Enlace no disponible"><p>Pida que le envíen su enlace de nuevo.</p></Tarjeta></Portada>;
  }
  const d = await enEmpresaPublica(yo.empresaId, (tx) => portalDe(tx, yo.contactoId));
  const archivo = (tipo: string, id: string) => `/estudiante/${token}/archivo?tipo=${tipo}&id=${id}`;
  return (
    <Portada ancho={720} larga>
      <Tarjeta titulo={`Hola, ${d.nombre.split(" ")[0]}`} descripcion="Laboratorio de Imperios">
        {d.talleres.length === 0 && <p>Todavía no tiene talleres en su lista.</p>}
      </Tarjeta>
      {d.talleres.map((t) => {
        const i = t.inscripcion;
        const saldo = aCentavos(i.precio) - aCentavos(i.pagado);
        return (
          <Tarjeta key={i.id} titulo={i.taller ?? "Taller"} descripcion={`${i.edicion} · ${t.fechas.map(verFecha).join(", ")}`}>
            <p>Precio RD$ {verMonto(i.precio)} · Pagado RD$ {verMonto(i.pagado)} · <strong>{saldo > 0n ? `Falta RD$ ${verMonto(deCentavos(saldo))}` : "Pagado completo"}</strong></p>
            {!t.dentro && <p className="sub">Su cupo queda reservado cuando confirmemos el primer pago.</p>}
            {t.pagos.length > 0 && <ul>{t.pagos.map((p) => <li key={p.factura_id}><a href={archivo("factura", p.factura_id)} target="_blank">Factura {p.ncf}</a> · {verFecha(p.fecha)} · RD$ {verMonto(p.total)}</li>)}</ul>}
            {t.avisos.filter((a) => a.estado !== "confirmado").map((a, n) => (
              <p key={n}><Chip tono={a.estado === "pendiente" ? "aviso" : "peligro"}>{a.estado === "pendiente" ? "Por confirmar" : "No confirmado"}</Chip> RD$ {verMonto(a.monto)} del {verFecha(a.fecha)}{a.motivo ? `: ${a.motivo}` : ""}</p>
            ))}
            {saldo > 0n && (
              <details>
                <summary>Ya pagué: enviar mi comprobante</summary>
                <Formulario accion={avisarPago.bind(null, token, i.id)} boton="Enviar comprobante">
                  <label>Cuánto pagó<input name="monto" inputMode="decimal" required /></label>
                  <label>Referencia de la transferencia<input name="referencia" maxLength={60} /></label>
                  <label>Foto o PDF del comprobante<input type="file" name="comprobante" accept="application/pdf,image/*" required /></label>
                </Formulario>
              </details>
            )}
            {t.dentro && t.hoyHaySesion && !t.asistio.includes(d.hoy) && (
              <Formulario accion={asistenciaMia.bind(null, token, i.id)} boton="Marcar mi asistencia de hoy">
                <label>Código de la sesión<input name="codigo" inputMode="numeric" maxLength={7} required placeholder="6 números" /></label>
              </Formulario>
            )}
            {t.dentro && <p className="sub">Asistencia: {t.asistio.length} de {t.fechas.length} {t.fechas.length === 1 ? "sesión" : "sesiones"}.</p>}
            {t.materiales.length > 0 && (
              <>
                <h2>Materiales</h2>
                <ul>{t.materiales.map((m) => <li key={m.id}><a href={m.enlace ?? archivo("material", m.id)} target="_blank" rel="noreferrer">{m.titulo}</a></li>)}</ul>
              </>
            )}
            {t.tareas.length > 0 && <h2>Tareas</h2>}
            {t.tareas.map(({ tarea, entrega, sinEquipo }) => (
              <div key={tarea.id} className="taller-web">
                <p><strong>{tarea.nombre}</strong> · para el {verFecha(tarea.entrega)}{" "}
                  {!entrega ? <Chip tono="aviso">Sin entregar</Chip> : !entrega.calificada ? <Chip tono="info">Entregada</Chip>
                    : <Chip tono={entrega.aprobado ? "ok" : "peligro"}>{entrega.aprobado ? "Aprobada" : "No aprobada"} · {Number(entrega.puntos)} de {tarea.puntos}</Chip>}
                </p>
                {tarea.instrucciones && <p className="sub">{tarea.instrucciones}</p>}
                {entrega?.comentario && <p>Comentario: {entrega.comentario}</p>}
                <p className="fila">
                  {tarea.tiene_archivo && <a className="ui-boton" href={archivo("formato", tarea.formato_id)}>Descargar el formato</a>}
                  {entrega?.corregido_nombre && <a className="ui-boton" href={archivo("corregido", entrega.id)}>Descargar la corrección</a>}
                </p>
                {sinEquipo ? <p className="sub">Todavía no tiene equipo para esta tarea.</p> : !entrega?.calificada && (
                  <Formulario accion={entregarTarea.bind(null, token, i.id, tarea.id)} boton={entrega ? "Cambiar mi entrega" : "Entregar"}>
                    <label>Su trabajo (PDF, foto, Word o Excel, hasta 4 MB)<input type="file" name="archivo" required /></label>
                  </Formulario>
                )}
              </div>
            ))}
            {t.encuesta && (t.encuesta.respondida ? <p className="sub">Encuesta contestada. ¡Gracias!</p>
              : <Formulario accion={irALaEncuesta.bind(null, token, i.id)} boton="Contestar la encuesta"><span /></Formulario>)}
            {t.certificado && <p><a className="ui-boton primario" href={archivo("certificado", t.certificado)} target="_blank">Ver mi certificado</a></p>}
          </Tarjeta>
        );
      })}
    </Portada>
  );
}
