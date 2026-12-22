import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede, puedeOPide } from "@/lib/permisos";
import { actividadesDelMes, armarReporte, comoLoAprobado, type ActividadCompleta, type DatosReporte, ESTADOS_REPORTE, GRUPOS_ACTIVIDAD, huellaReporte, INCLUIR_TODO, SECCIONES_REPORTE, vaEnElReporte } from "@/lib/reporte-mensual";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { aprobarReporte, enviarReporteAAprobacion, guardarActividadesReporte, guardarNotasReporte, guardarSeccionesReporte, quitarAprobacion } from "../../reporte-acciones";

export const metadata = { title: "Reporte mensual · Empire Tax & Legal" };

type Fila = { id: string; estado: string; notas: string | null; incluir: string[]; excluidas: string[] | null; datos: DatosReporte | null; huella: string | null;
  aprobado: string | null; aprobado_en: Date | null; enviado_en: Date | null };
const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" }) ?? "";

// Reporte mensual al cliente: se arma solo con lo registrado del mes. Se eligen las actividades, se genera el PDF (queda guardado tal cual)
// y se envía por WhatsApp o correo. La aprobación previa es opcional.
export default async function ReporteMensual({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ mes?: string }> }) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, permisos, usuario } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : moverMes(hoy.slice(0, 7), -1);
  const periodo = mes.replace("-", "");
  const { r, vivo, actividades, enviados } = await conEmpresa(id, async (tx) => {
    const [r] = await tx<Fila[]>`
      SELECT m.id, m.estado, m.notas, m.incluir, m.excluidas, m.datos, m.huella, ua.nombre AS aprobado, m.aprobado_en, m.enviado_en
        FROM reportes_mensuales m LEFT JOIN usuarios ua ON ua.id = m.aprobado_por WHERE m.periodo = ${periodo}`;
    const enviados = await tx<{ periodo: string; enviado_en: Date }[]>`
      SELECT periodo, enviado_en FROM reportes_mensuales WHERE estado = 'enviado' AND enviado_en IS NOT NULL ORDER BY periodo DESC LIMIT 24`;
    return { r, enviados, vivo: await armarReporte(tx, id, periodo, hoy), actividades: await actividadesDelMes(tx, periodo) };
  });
  const estado = r?.estado ?? "borrador";
  const aprobado = estado === "aprobado" || estado === "enviado";
  const d = aprobado && r?.datos ? r.datos : vivo;
  const cambio = aprobado && r?.huella !== huellaReporte(comoLoAprobado(vivo, r?.datos ?? null));
  const equipo = !(await soloCliente(empresa.firma_id, usuario.id));
  const incluir = r?.incluir ?? INCLUIR_TODO;

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Bitácora del cliente", href: `/e/${id}/bitacora?mes=${mes}` }, { texto: "Reporte mensual" }]}
      titulo={`Reporte mensual · ${nombreMes(mes)}`}
      descripcion={`${empresa.nombre} · lo que la firma hizo en el mes, con sus impuestos y pendientes. Sale con la factura del mes.`}
      aLaVista
      acciones={puede(permisos, "exportar") ? <Descargar href={`/e/${id}/exportar/reporte-mensual?mes=${mes}`} /> : undefined}
    >
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={`/e/${id}/bitacora/reporte?mes=${moverMes(mes, -1)}`}>← {nombreMes(moverMes(mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
        <Link className="ui-boton chico" href={`/e/${id}/bitacora/reporte?mes=${moverMes(mes, 1)}`}>{nombreMes(moverMes(mes, 1))} →</Link>
        <Chip tono={aprobado ? "ok" : "aviso"}>{ESTADOS_REPORTE[estado]}</Chip>
      </nav>

      <div className="ui-pila">
      <Panel>
        <p style={{ margin: 0 }}>
          {r?.aprobado_en ? <>PDF generado el {fechaHora(r.aprobado_en)}{r.aprobado && ` por ${r.aprobado}`}.</> : "Todavía no se ha generado el PDF de este mes."}
          {r?.enviado_en && ` Enviado el ${fechaHora(r.enviado_en)}.`}
        </p>
        {cambio && <p className="error">Después de generarlo cambió algo del mes. Si corresponde, pulsa «Volver a generar».</p>}
        <div className="fila" style={{ alignItems: "flex-start" }}>
          {!aprobado && puede(permisos, "registrar") && (
            <Formulario accion={aprobarReporte.bind(null, id, periodo)} boton="Generar PDF" className="fila"><span /></Formulario>
          )}
          {aprobado && r && equipo && puede(permisos, "exportar") && (
            <EnviarWhatsApp empresaId={id} clave="reporte_mensual" docRef={{ tipo: "reporte", id: r.id }} etiqueta="Enviar" conCorreo />
          )}
          {aprobado && puede(permisos, "registrar") && (
            <Formulario accion={quitarAprobacion.bind(null, id, periodo)} boton="Volver a generar" className="fila boton-chico"><span /></Formulario>
          )}
          {!aprobado && puede(permisos, "registrar") && (
            <Formulario accion={enviarReporteAAprobacion.bind(null, id, periodo)} boton="Enviar a aprobación" className="fila boton-chico"><span /></Formulario>
          )}
        </div>
      </Panel>

      <Panel titulo={`Actividades del mes (${actividades.length})`}>
        {actividades.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay actividades anotadas en el mes.</p> : !aprobado && puede(permisos, "registrar") ? (
          <Formulario key={JSON.stringify(r?.excluidas ?? null)} accion={guardarActividadesReporte.bind(null, id, periodo)} boton="Guardar la selección">
            <Actividades lista={actividades} excluidas={r?.excluidas ?? null} elegir />
            <p className="sub" style={{ margin: 0 }}>Lo marcado va en el PDF. Los comentarios internos salen desmarcados.</p>
          </Formulario>
        ) : <Actividades lista={actividades} excluidas={r?.excluidas ?? null} />}
      </Panel>

      <Panel titulo="Qué lleva el PDF del cliente">
        {!aprobado && puede(permisos, "registrar") ? (
          <Formulario accion={guardarSeccionesReporte.bind(null, id, periodo)} boton="Guardar lo que lleva">
            <div className="fila" style={{ gap: 4 }}>
              {Object.entries(SECCIONES_REPORTE).map(([k, t]) => (
                <label key={k} style={{ flexDirection: "row", alignItems: "center", gap: 6, flex: "1 1 280px" }}>
                  <input type="checkbox" name="incluir" value={k} defaultChecked={incluir.includes(k)} style={{ minHeight: 0 }} /> {t}
                </label>
              ))}
            </div>
            <p className="sub" style={{ margin: 0 }}>Lo que no marques no va en el PDF ni en el enlace que recibe el cliente; en esta pantalla sigue a la vista. Con la factura del mes marcada, sale en el mismo documento.</p>
          </Formulario>
        ) : (
          <p style={{ margin: 0 }}>{incluir.length === INCLUIR_TODO.length ? "Lleva todas las secciones." : `Lleva: ${incluir.map((k) => SECCIONES_REPORTE[k]).join(", ") || "ninguna"}.`}</p>
        )}
      </Panel>

      <Panel titulo="Notas para el cliente">
        {!aprobado && puede(permisos, "registrar") ? (
          <Formulario accion={guardarNotasReporte.bind(null, id, periodo)} boton="Guardar notas">
            <textarea name="notas" defaultValue={r?.notas ?? ""} rows={4} maxLength={3000} aria-label="Notas para el cliente"
              placeholder="Comentarios del mes, recomendaciones o lo que el cliente debe saber" />
          </Formulario>
        ) : <p style={{ margin: 0 }}>{r?.notas || <span className="sub">Sin notas.</span>}</p>}
      </Panel>

      <Reporte d={d} incluir={incluir} />

      {enviados.length > 0 && (
        <Panel titulo="Reportes enviados">
          <ul style={{ margin: 0, paddingLeft: 18 }}>
            {enviados.map((e) => {
              const m = `${e.periodo.slice(0, 4)}-${e.periodo.slice(4)}`;
              return <li key={e.periodo}><Link href={`/e/${id}/bitacora/reporte?mes=${m}`}>{nombreMes(m)}</Link> · enviado el {fechaHora(e.enviado_en)}</li>;
            })}
          </ul>
        </Panel>
      )}

      {puede(permisos, "exportar") && (
        <Panel titulo="Reporte de varios meses">
          <p className="sub" style={{ marginTop: 0 }}>Trimestral, semestral o anual: las actividades entre dos fechas, en PDF.</p>
          <form method="get" action={`/e/${id}/exportar/reporte-actividades`} target="_blank" className="ui-filtros">
            <input type="hidden" name="formato" value="pdf" />
            <RangoFechas desde={`${hoy.slice(0, 4)}-01-01`} hasta={hoy} obligatorio />
            <button className="ui-boton" type="submit">Ver PDF</button>
          </form>
        </Panel>
      )}
      </div>
    </Pagina>
  );
}

function Actividades({ lista, excluidas, elegir }: { lista: ActividadCompleta[]; excluidas: string[] | null; elegir?: boolean }) {
  return (
    <div style={{ display: "grid", gap: 10 }}>
      {Object.entries(GRUPOS_ACTIVIDAD).map(([grupo, titulo]) => {
        const de = lista.filter((a) => a.grupo === grupo && (elegir || vaEnElReporte(a, excluidas)));
        if (!de.length) return null;
        return (
          <div key={grupo}>
            <strong>{titulo}</strong>
            <ul style={{ margin: "4px 0 0", paddingLeft: elegir ? 0 : 18, listStyle: elegir ? "none" : undefined }}>
              {de.map((a) => {
                const texto = <>{verFecha(a.fecha)} · {a.que}{a.quien && <span className="sub"> · {a.quien}</span>}{a.interna && <> <Chip>Interno</Chip></>}</>;
                return (
                  <li key={a.clave}>
                    {elegir ? <label style={{ flexDirection: "row", alignItems: "flex-start", gap: 8, fontWeight: 400 }}>
                      <input type="checkbox" name="actividad" value={a.clave} defaultChecked={vaEnElReporte(a, excluidas)} style={{ minHeight: 0, marginTop: 4 }} />
                      <span>{texto}</span>
                    </label> : texto}
                  </li>
                );
              })}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function Seccion({ va, titulo, children }: { va: boolean; titulo: string; children: React.ReactNode }) {
  return (
    <div style={va ? undefined : { opacity: 0.6 }} title={va ? undefined : "No va en el PDF del cliente"}>
      <Panel titulo={titulo} acciones={va ? undefined : <Chip>No va en el PDF</Chip>}>{children}</Panel>
    </div>
  );
}

function Reporte({ d, incluir }: { d: DatosReporte; incluir: string[] }) {
  const m = (x: string | null | undefined) => (x ? `RD$${verMonto(x)}` : "");
  // Se numeran en orden: un reporte aprobado antes no tiene las secciones nuevas.
  let n = 0;
  const num = (t: string) => `${++n}. ${t}`;
  return (
    <div className="reporte-mensual">
      {!d.actividades && <Seccion va={incluir.includes("servicios")} titulo={num("Servicios realizados en el mes")}>
        {d.servicios.length === 0 ? <p className="sub">Sin gestiones anotadas en la bitácora.</p> : (
          <ul>{d.servicios.map((s, i) => <li key={i}><strong>{verFecha(s.fecha)}</strong> · {s.tipo}: {s.descripcion}{s.estado !== "hecha" && <em> ({s.estado.replace("_", " ")})</em>}</li>)}</ul>
        )}
      </Seccion>}
      {d.solicitudes && (
        <Seccion va={incluir.includes("solicitudes")} titulo={num("Solicitudes atendidas")}>
          {d.solicitudes.length === 0 ? <p className="sub">Sin solicitudes atendidas en el mes.</p> : (
            <ul>{d.solicitudes.map((s, i) => <li key={i}><strong>{verFecha(s.fecha)}</strong> · {s.que} <em>({s.estado})</em></li>)}</ul>
          )}
        </Seccion>
      )}
      {d.tramites && (
        <Seccion va={incluir.includes("tramites")} titulo={num("Trámites y en qué paso van")}>
          {d.tramites.length === 0 ? <p className="sub">Sin trámites en el mes.</p> : (
            <ul>{d.tramites.map((t, i) => <li key={i}><strong>{t.nombre}</strong> · {t.estado}{t.paso && ` · ${t.paso}`}</li>)}</ul>
          )}
        </Seccion>
      )}
      {d.documentos && (
        <Seccion va={incluir.includes("documentos")} titulo={num("Documentos preparados")}>
          {d.documentos.length === 0 ? <p className="sub">Sin documentos preparados en el mes.</p> : (
            <ul>{d.documentos.map((x, i) => <li key={i}><strong>{verFecha(x.fecha)}</strong> · {x.nombre}</li>)}</ul>
          )}
        </Seccion>
      )}
      <Seccion va={incluir.includes("facturas")} titulo={num("Facturas del mes")}>
        <div className="ui-tabla"><table><tbody>
          <tr><td>Facturas de ventas emitidas</td><td className="num">{d.ventas.cantidad}</td><td className="num">{m(d.ventas.total)}</td></tr>
          {d.notas.cantidad > 0 && <tr><td>Notas de crédito</td><td className="num">{d.notas.cantidad}</td><td className="num">−{m(d.notas.total)}</td></tr>}
          <tr><td>Facturas de compras recibidas</td><td className="num">{d.compras.cantidad}</td><td className="num">{m(d.compras.total)}</td></tr>
        </tbody></table></div>
      </Seccion>
      <Seccion va={incluir.includes("itbis")} titulo={num("ITBIS")}>
        {d.itbis ? (
          <div className="ui-tabla"><table><tbody>
            <tr><td>ITBIS facturado</td><td className="num">{m(d.itbis.cobrado)}</td></tr>
            <tr><td>ITBIS adelantado (compras)</td><td className="num">{m(d.itbis.deducible)}</td></tr>
            <tr><td><strong>{Number(d.itbis.aPagar) > 0 ? `A pagar antes del ${verFecha(d.itbis.vence)}` : "Saldo a favor"}</strong>
              <div className="sub" style={{ margin: 0 }}>{d.itbis.fuente === "presentado" ? "Según el IT-1 presentado" : "Calculado con lo registrado (el IT-1 aún no se ha presentado)"}</div></td>
              <td className="num"><strong>{m(Number(d.itbis.aPagar) > 0 ? d.itbis.aPagar : d.itbis.saldoFavor)}</strong></td></tr>
          </tbody></table></div>
        ) : <p className="sub">No declara ITBIS (IT-1) según su perfil fiscal.</p>}
      </Seccion>
      <Seccion va={incluir.includes("retenciones")} titulo={num("Retenciones e ISR")}>
        {d.retenciones ? (
          <div className="ui-tabla"><table><tbody>
            <tr><td>Retenciones de ITBIS · vence {verFecha(d.retenciones.venceItbis)}</td><td className="num">{m(d.retenciones.itbis)}</td></tr>
            <tr><td>Retenciones de ISR (IR-17) · vence {verFecha(d.retenciones.venceIsr)}</td><td className="num">{m(d.retenciones.isr)}</td></tr>
          </tbody></table></div>
        ) : <p className="sub">Sin retenciones que declarar.</p>}
      </Seccion>
      <Seccion va={incluir.includes("declaraciones")} titulo={num("Declaraciones y notificaciones")}>
        <div className="ui-tabla"><table><tbody>
          {d.declaraciones.map((x) => <tr key={x.nombre}><td>{x.nombre}</td><td>{x.estado}{!x.estado.startsWith("Presentada") && ` · vence ${verFecha(x.vence)}`}</td><td className="num">{m(x.monto)}</td></tr>)}
          {d.notificaciones.map((n, i) => <tr key={i}><td>Notificación {n.tipo}{n.concepto && ` · ${n.concepto}`}</td><td>{n.estado} · fecha límite {verFecha(n.fechaLimite)}</td><td className="num">{m(n.monto)}</td></tr>)}
          {d.declaraciones.length + d.notificaciones.length === 0 && <tr><td colSpan={3} className="sub">Sin declaraciones ni notificaciones este mes.</td></tr>}
        </tbody></table></div>
      </Seccion>
      <Seccion va={incluir.includes("pendientes")} titulo={num("Pendientes del cliente")}>
        {d.pendientes.length === 0 ? <p className="sub">Nada pendiente.</p> : <ul>{d.pendientes.map((t, i) => <li key={i}>{t}</li>)}</ul>}
      </Seccion>
      {d.cuenta && (
        <Seccion va={incluir.includes("cuenta")} titulo={num("Su cuenta con la firma")}>
          <div className="ui-tabla"><table><tbody>
            {d.cuenta.facturas.map((f) => <tr key={f.ncf}><td>Factura {f.ncf} · {verFecha(f.fecha)}<div className="sub" style={{ margin: 0 }}>{f.detalle}</div></td><td className="num">{m(f.total)}</td><td className="num">pendiente {m(f.saldo)}</td></tr>)}
            <tr><td><strong>Saldo pendiente</strong></td><td /><td className="num"><strong>{m(d.cuenta.saldo)}</strong></td></tr>
          </tbody></table></div>
        </Seccion>
      )}
    </div>
  );
}
