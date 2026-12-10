import { Fragment } from "react";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { ESTADOS_NOTIFICACION, listarNotificaciones, porVencer, TIPOS_NOTIFICACION } from "@/lib/bitacora";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa, db } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { cambiarEstadoNotificacion, registrarNotificacion } from "../bitacora-acciones";
import { registrarPagoImpuesto } from "../pago-impuesto-acciones";

const periodoVisible = (p: string) => `${p.slice(4)}/${p.slice(0, 4)}`;

// Notificaciones de pago de la TSS y la DGII (bloque 3a): se suben, se envían al cliente y se marca el pago. Avisa cuando faltan
// 3 días o menos y no consta el pago. Leer solo el PDF llega cuando haya ejemplos reales.
export default async function Notificaciones({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { empresa, permisos } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const lista = await conEmpresa(id, listarNotificaciones);
  // Si Empire adelanta el pago, el dinero sale de un banco o caja de la empresa propia (P2e).
  const [{ propia }] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${empresa.firma_id}`;
  const bancos = propia && lista.some((n) => n.estado !== "pagada") ? (await conEmpresa(propia, listarCuentas)).filter((c) => c.tipo === "activo" && c.de_detalle && c.activa && c.codigo.startsWith("11")) : [];
  const registra = puede(permisos, "registrar");
  const mesAnterior = (() => { const d = new Date(`${hoy}T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 7); })();
  const alertas = lista.filter((n) => porVencer(n, hoy));

  const pendientes = lista.filter((n) => n.estado !== "pagada");
  const tonoEstado = (e: string): Tono => (e === "pagada" ? "ok" : e === "enviada" ? "info" : "aviso");

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Notificaciones y pago de impuestos" }]}
      titulo="Notificaciones de pago"
      descripcion={`Las notificaciones de la TSS y de la DGII de ${empresa.nombre}. Se suben aquí, quedan pendientes de enviar al cliente y, cuando se envían, queda en la bitácora con fecha, hora y quién. Si faltan 3 días o menos para la fecha límite y no consta el pago, avisa.`}
    >
      <Cifras>
        <Cifra etiqueta="Sin pagar" valor={pendientes.length} tono={pendientes.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Por vencer o vencidas" valor={alertas.length} tono={alertas.length ? "peligro" : "neutro"} />
        <Cifra etiqueta="Pagadas" valor={lista.length - pendientes.length} tono="ok" />
      </Cifras>
      {alertas.length > 0 && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          {alertas.map((n) => `${TIPOS_NOTIFICACION[n.tipo]} de ${periodoVisible(n.periodo)}: ${porVencer(n, hoy) === "vencida" ? "venció" : "vence"} el ${verFecha(n.fecha_limite)} sin pago registrado`).join(" · ")}.
        </p>
      )}
      {registra && (
        <details className="ui-panel" style={{ marginBottom: 14 }}>
          <summary><strong><Icono nombre="mas" /> Subir una notificación</strong></summary>
          <div className="cuerpo">
            <Formulario accion={registrarNotificacion.bind(null, id)} boton="Registrar notificación" className="fila">
              <label>De
                <select name="tipo" defaultValue="tss">
                  {Object.entries(TIPOS_NOTIFICACION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>Mes<input type="month" name="periodo" defaultValue={mesAnterior} required /></label>
              <label style={{ width: 150 }}>Monto<input name="monto" inputMode="decimal" required /></label>
              <label>Fecha límite<input type="date" name="fecha_limite" required /></label>
              <label style={{ flex: "2 1 220px" }}>Concepto<input name="concepto" maxLength={200} placeholder="Ej.: Seguridad social de octubre" /></label>
              <label style={{ flex: "1 1 240px" }}>Notificación (PDF, JPG o PNG)<input type="file" data-grande name="archivo" accept="application/pdf,image/jpeg,image/png" /></label>
            </Formulario>
          </div>
        </details>
      )}
      <div className="ui-tabla">
        <table>
          <thead><tr><th>De</th><th>Mes</th><th>Concepto</th><th className="num">Monto</th><th>Fecha límite</th><th>Estado</th>{registra && <th />}</tr></thead>
          <tbody>
            {lista.map((n) => {
              const alerta = porVencer(n, hoy);
              return (
                <Fragment key={n.id}>
                <tr style={n.estado === "pagada" ? { opacity: 0.65 } : undefined}>
                  <td>{TIPOS_NOTIFICACION[n.tipo]}</td>
                  <td>{periodoVisible(n.periodo)}</td>
                  <td>
                    {n.concepto ?? "—"}
                    {n.documento_id && <div><a href={`/e/${id}/documentos/${n.documento_id}`} target="_blank" rel="noreferrer">{n.documento}</a></div>}
                  </td>
                  <td className="num">{verMonto(n.monto)}</td>
                  <td style={alerta ? { color: "var(--peligro)", fontWeight: 600 } : undefined}>
                    {verFecha(n.fecha_limite)}{alerta === "vencida" ? " · vencida" : alerta === "por_vencer" ? " · por vencer" : ""}
                  </td>
                  <td>
                    <Chip tono={tonoEstado(n.estado)}>{ESTADOS_NOTIFICACION[n.estado]}</Chip>
                    {n.enviada_en && <div className="sub" style={{ margin: 0 }}>enviada {n.enviada_en.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" })}</div>}
                    {n.estado === "pagada" && n.pago_quien && (
                      <div className="sub" style={{ margin: 0 }}>
                        pagó {n.pago_quien === "empire" ? "Empire (por cobrar al cliente)" : "el cliente"} el {n.pago_fecha ? verFecha(n.pago_fecha) : ""}{n.pago_referencia ? ` · ${n.pago_referencia}` : ""}
                        {n.comprobante_id && <> · <a href={`/e/${id}/documentos/${n.comprobante_id}`} target="_blank" rel="noreferrer">comprobante</a></>}
                      </div>
                    )}
                  </td>
                  {registra && (
                    <td className="num" style={{ whiteSpace: "nowrap" }}>
                      {n.estado !== "pagada" && puede(permisos, "exportar") && (
                        <EnviarWhatsApp empresaId={id} clave={n.tipo === "tss" ? "notificacion_tss" : "constancia"} docRef={{ tipo: "notificacion", id: n.id }} etiqueta="WhatsApp" />
                      )}
                      {n.estado === "pendiente" && <Formulario accion={cambiarEstadoNotificacion.bind(null, id, n.id, "enviada")} boton="Marcar enviada" className="fila"><span /></Formulario>}
                      {n.estado === "enviada" && <Formulario accion={cambiarEstadoNotificacion.bind(null, id, n.id, "pendiente")} boton="No se envió" className="fila"><span /></Formulario>}
                    </td>
                  )}
                </tr>
                {registra && n.estado !== "pagada" && (
                    <tr>
                      <td colSpan={7}>
                        <details>
                          <summary>Registrar el pago de {TIPOS_NOTIFICACION[n.tipo]} de {periodoVisible(n.periodo)} (RD${verMonto(n.monto)}) con su comprobante</summary>
                          <Formulario accion={registrarPagoImpuesto.bind(null, id, n.id)} boton="Registrar pago" className="fila">
                            <label>Pagó
                              <select name="quien" defaultValue="cliente"><option value="cliente">El cliente</option><option value="empire">Empire lo adelantó</option></select>
                            </label>
                            <label>Fecha del pago<input type="date" name="fecha" defaultValue={hoy} max={hoy} required /></label>
                            <label style={{ flex: "1 1 220px" }}>Si lo adelantó Empire: sale de
                              <select name="cuenta_pago" defaultValue=""><option value="">—</option>{bancos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
                            </label>
                            <label style={{ flex: "1 1 160px" }}>Referencia<input name="referencia" maxLength={100} placeholder="N.º de transacción" /></label>
                            <label style={{ flex: "1 1 240px" }}>Comprobante del pago (PDF, JPG o PNG)<input type="file" data-grande name="comprobante" accept="application/pdf,image/jpeg,image/png" required /></label>
                          </Formulario>
                          <p className="sub">Si lo adelantó Empire, queda un cargo por cobrar al cliente en las cuentas por cobrar de Empire, sin comprobante fiscal.</p>
                        </details>
                      </td>
                    </tr>
                )}
                </Fragment>
              );
            })}
            {lista.length === 0 && <tr><td colSpan={7}><Vacio icono="documento" titulo="Todavía no hay notificaciones" texto="Sube la de la TSS o la DGII y queda pendiente de enviar al cliente." /></td></tr>}
          </tbody>
        </table>
      </div>
    </Pagina>
  );
}
