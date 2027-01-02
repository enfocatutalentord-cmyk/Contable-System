import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { conEmpresa, db } from "@/lib/db";
import { llenar, telefonoWa, urlWhatsApp } from "@/lib/mensajes";
import { aCentavos, deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { edicionesDe, talleresDe } from "@/lib/talleres";
import { estadoVisible } from "@/lib/talleres-calculo";
import {
  COMPROBANTES_TALLER, contactoDe, cuentasDeBanco, ESTADOS_INTERESADO, FORMAS_TALLER, hayComprobante, inscripcionesDe, pagosDe, TONO_INTERESADO,
} from "@/lib/talleres-inscripciones";
import { reglasDe } from "@/lib/talleres";
import {
  cobrarTallerAccion, contactadoAccion, guardarPersonaDeTallerAccion, noInteresadoAccion, quitarInscripcionAccion, volverAInteresadoAccion,
} from "../../../../talleres-acciones";
import { enlaceVigente } from "@/lib/talleres-portal";
import { copiarEnlaceAccion, quitarEnlaceAccion, whatsappEnlaceAccion } from "../../../../portal-estudiante-acciones";
import { AbrirWhatsApp } from "../../asistencia/abrir";
import { empireDe } from "../../comun";
import { CamposPersona } from "../campos-persona";
import { EnviarInfo } from "./whatsapp";

export const metadata = { title: "Interesado · Empire Tax & Legal" };

export default async function Ficha({ params }: { params: Promise<{ fid: string; iid: string }> }) {
  const { fid, iid } = await params;
  const empresaId = await empireDe(fid, iid);
  if (!empresaId) notFound();
  const hoy = hoyISO();
  const d = await conEmpresa(empresaId, async (tx) => {
    const [i] = await inscripcionesDe(tx, { id: iid });
    if (!i) return null;
    const b02 = await hayComprobante(tx, "B02", hoy);
    return {
      i, persona: (await contactoDe(tx, i.contacto_id))!, pagos: await pagosDe(tx, { inscripcionId: iid }), ediciones: await edicionesDe(tx),
      cuentas: await cuentasDeBanco(tx), reglas: await reglasDe(tx), taller: (await talleresDe(tx)).find((t) => t.id === i.taller_id), b02,
      enlaceHasta: await enlaceVigente(tx, i.contacto_id),
    };
  });
  if (!d) notFound();
  const { i, persona } = d;
  const base = `/firma/${fid}/talleres`;
  const abiertas = d.ediciones.filter((e) => ["abierto", "en_curso"].includes(estadoVisible(e.estado, e.fechas, hoy)) && (!i.taller_id || e.taller_id === i.taller_id));
  const suya = d.ediciones.find((e) => e.id === i.edicion_id);
  const proxima = suya ?? abiertas[0];
  const pagado = aCentavos(i.pagado);
  const precio = aCentavos(i.precio) > 0n ? aCentavos(i.precio) : aCentavos(proxima?.precio ?? d.taller?.precio_base ?? "0");
  const saldo = precio > pagado ? precio - pagado : 0n;
  const reserva = aCentavos(proxima?.reserva ?? "0");

  // El mensaje de WhatsApp sale de Mensajes predeterminados («Talleres: información del taller»).
  const [plantilla] = await db()<{ texto: string }[]>`SELECT texto FROM plantillas_mensaje WHERE firma_id = ${fid} AND clave = 'info_taller'`;
  const detalle = [
    d.taller?.descripcion,
    proxima?.fechas.length ? `Fechas: ${proxima.fechas.map(verFecha).join(", ")}` : null,
    proxima?.horario ? `Horario: ${proxima.horario}` : null,
    proxima?.lugar ? `Lugar: ${proxima.lugar}` : null,
    precio > 0n ? `Precio: RD$${verMonto(deCentavos(precio))}` : null,
    reserva > 0n ? `Reserva con: RD$${verMonto(deCentavos(reserva))}` : null,
  ].filter(Boolean).join("\n");
  const texto = plantilla && i.taller ? llenar(plantilla.texto, { nombre: i.nombre.split(" ")[0], servicio: i.taller, detalle: detalle || "Le confirmamos fechas y precio." }) : null;

  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: "Interesados", href: `${base}/interesados` }, { texto: i.nombre }]} titulo={i.nombre} aLaVista
      descripcion={<><Chip tono={TONO_INTERESADO[i.estado]}>{ESTADOS_INTERESADO[i.estado]}</Chip> {i.taller ?? i.pide ?? "Taller a la medida"}{i.edicion ? ` · ${i.edicion}` : ""}{i.empresa_nombre ? ` · ${i.empresa_nombre}` : ""}{i.motivo ? ` · ${i.motivo}` : ""}</>}
      acciones={texto ? <EnviarInfo url={urlWhatsApp(texto, telefonoWa(i.telefono))} alEnviar={contactadoAccion.bind(null, fid, i.id)} />
        : !i.taller_id ? <Link className="ui-boton" href={`${base}/configuracion/nuevo`}>Crear el taller que pide</Link> : undefined}>
      {(pagado > 0n || precio > 0n) && (
        <Cifras>
          <Cifra etiqueta="Precio" valor={`RD$ ${verMonto(deCentavos(precio))}`} />
          <Cifra etiqueta="Abonado" valor={`RD$ ${verMonto(i.pagado)}`} tono={pagado > 0n ? "ok" : "neutro"} />
          <Cifra etiqueta="Saldo" valor={`RD$ ${verMonto(deCentavos(saldo))}`} tono={pagado > 0n && saldo > 0n ? "aviso" : "neutro"} />
        </Cifras>
      )}
      <div className="ui-pila">
        {i.estado !== "no_interesado" && !(pagado > 0n && saldo === 0n) && (
          <Panel titulo={pagado > 0n ? "+ Abono" : "Registrar reserva"} total={pagado > 0n ? `falta RD$ ${verMonto(deCentavos(saldo))}` : reserva > 0n ? `mínimo RD$ ${verMonto(deCentavos(reserva))}` : "+"} id="abono">
            {pagado === 0n && abiertas.length === 0 ? (
              <p className="sub">No hay ninguna fecha con inscripciones abiertas para este taller. Prográmala y ábrela en Talleres.</p>
            ) : d.cuentas.length === 0 ? (
              <p className="sub">Falta una cuenta de banco o caja en la contabilidad de Empire.</p>
            ) : (
              <Formulario accion={cobrarTallerAccion.bind(null, fid, i.id)} boton={pagado > 0n ? "Registrar abono" : "Registrar reserva"}>
                {pagado === 0n && (
                  <>
                    <label>Fecha del taller
                      <select name="edicion" required defaultValue={i.edicion_id ?? (abiertas.length === 1 ? abiertas[0].id : "")}>
                        <option value="">Elige…</option>
                        {abiertas.map((e) => <option key={e.id} value={e.id}>{e.taller} · {e.nombre} (cupo {e.cupo})</option>)}
                      </select>
                    </label>
                    <label>Precio acordado<input name="precio" inputMode="decimal" defaultValue={aCentavos(i.precio) > 0n ? i.precio : ""} placeholder="Si lo dejas vacío, el de la fecha elegida" /></label>
                  </>
                )}
                <label>Monto que pagó<input name="monto" inputMode="decimal" required /></label>
                <label>Fecha del pago<input name="fecha" type="date" required defaultValue={hoy} /></label>
                <label>Banco o caja
                  <select name="cuenta" required defaultValue="">
                    <option value="">Elige…</option>
                    {d.cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                  </select>
                </label>
                <label>Forma de pago
                  <select name="forma" defaultValue="transferencia">{Object.entries(FORMAS_TALLER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                </label>
                <label>Referencia<input name="referencia" maxLength={100} /></label>
                <label>Comprobante
                  <select name="comprobante" defaultValue={d.b02 ? (i.empresa_nombre && d.reglas.factura_empresas === "credito" ? "B01" : "B02") : "SC"}>
                    {Object.entries(COMPROBANTES_TALLER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </select>
                </label>
                {!d.b02 && <p className="sub">No hay comprobantes B02 cargados y vigentes: se ofrece «Sin comprobante fiscal».</p>}
                {i.empresa_nombre && <label className="ui-casilla"><input type="checkbox" name="a_la_empresa" defaultChecked /> Facturar a {i.empresa_nombre}</label>}
              </Formulario>
            )}
          </Panel>
        )}
        {d.pagos.length > 0 && (
          <Panel titulo="Pagos y facturas" total={d.pagos.filter((p) => !p.anulada).length}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Fecha</th><th>Factura</th><th className="num">Monto</th><th>Recibo</th></tr></thead>
                <tbody>
                  {d.pagos.map((p) => (
                    <tr key={p.factura_id} style={p.anulada ? { opacity: 0.6 } : undefined}>
                      <td>{verFecha(p.fecha)}</td>
                      <td><Link href={`/e/${empresaId}/facturas/${p.factura_id}`}>{p.ncf}</Link>{p.anulada ? " (anulada)" : ""}</td>
                      <td className="num">{verMonto(p.total)}</td>
                      <td>{p.recibo ? <a href={`/e/${empresaId}/exportar/recibo?numero=${p.recibo}&formato=pdf`}>Recibo {p.recibo}</a> : "Sin cobro"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="sub">Para corregir un pago, anula su recibo y su factura desde la factura.</p>
          </Panel>
        )}
        <Panel titulo="Enlace del estudiante" total={d.enlaceHasta ? `hasta ${verFecha(d.enlaceHasta)}` : "enviar"}>
          <p className="sub">Con su enlace ve su taller, lo que debe, sus facturas, materiales, tareas, encuesta y certificado. Cada vez que lo envías, el anterior deja de servir.</p>
          <p className="fila"><AbrirWhatsApp texto="Enviar por WhatsApp" obtener={whatsappEnlaceAccion.bind(null, fid, persona.id)} /></p>
          <Formulario accion={copiarEnlaceAccion.bind(null, fid, persona.id)} boton="Ver el enlace para copiarlo"><span /></Formulario>
          {d.enlaceHasta && <Formulario accion={quitarEnlaceAccion.bind(null, fid, persona.id)} boton="Quitar el acceso"><span /></Formulario>}
        </Panel>
        <Panel titulo="Datos de la persona" total={i.telefono ?? "editar"}>
          <Formulario key={JSON.stringify(persona)} accion={guardarPersonaDeTallerAccion.bind(null, fid, persona.id)} boton="Guardar">
            <CamposPersona p={persona} />
            <label className="ui-casilla"><input type="checkbox" name="tiene_negocio" defaultChecked={persona.tiene_negocio} /> Tiene negocio</label>
            <label>Nombre del negocio<input name="negocio_nombre" maxLength={120} defaultValue={persona.negocio_nombre ?? ""} /></label>
            <label>RNC del negocio<input name="negocio_rnc" inputMode="numeric" maxLength={15} defaultValue={persona.negocio_rnc ?? ""} /></label>
          </Formulario>
          <p><Link href={`${base}/estudiantes/${persona.id}`}>Ver su ficha de estudiante</Link></p>
        </Panel>
        {pagado === 0n && i.estado !== "no_interesado" && (
          <Panel titulo="No interesado" total="marcar">
            <Formulario accion={noInteresadoAccion.bind(null, fid, i.id)} boton="Marcar como no interesado">
              <label>Motivo<input name="motivo" required maxLength={300} /></label>
            </Formulario>
          </Panel>
        )}
      </div>
      <div className="fila acciones-secundarias" style={{ marginTop: 14 }}>
        {i.estado === "no_interesado" && <Formulario accion={volverAInteresadoAccion.bind(null, fid, i.id)} boton="Volver a la lista" className="fila"><span /></Formulario>}
        {d.pagos.length === 0 && <Formulario accion={quitarInscripcionAccion.bind(null, fid, i.id)} boton="Quitar de la lista" className="fila"><span /></Formulario>}
      </div>
    </Pagina>
  );
}
