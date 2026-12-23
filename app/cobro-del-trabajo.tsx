import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Panel, type Tono } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoEmpresa, pestanasDePropia, type Acceso } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa, conEmpresas, db } from "@/lib/db";
import { datosDeCobro } from "@/lib/facturar-trabajo";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { ESTADOS_PROPUESTA } from "@/lib/propuestas";
import { cotizarSolicitud } from "./e/[id]/solicitudes-acciones";
import { abonarTrabajoAccion, aplicarAbonosAccion, elegirCobro, facturaDeCotizacionAccion, facturarAnticipoAccion, guardarPrecio } from "./e/[id]/trabajo-acciones";

// El cobro de un trabajo, igual en la pantalla de la solicitud y en la del trámite (reconstrucción 3d): si va incluido en la iguala o se
// cobra aparte, la cotización, la factura (viéndola antes) y los abonos con su comprobante.
export async function CobroDelTrabajo({ empresaId, solicitudId }: { empresaId: string; solicitudId: string }) {
  const acceso = await accesoEmpresa(empresaId);
  if (acceso.paraClientes) return null;
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${acceso.empresa.firma_id}`;
  const propia = f?.propia;
  if (!propia) return <Panel titulo="Cobro"><p className="ui-nota aviso">Sin empresa propia elegida no se puede cobrar: elígela en Contabilidad.</p></Panel>;
  if (propia === empresaId) return null;
  const d = await conEmpresas((tx, en) => datosDeCobro(tx, en, { empresaId, propiaId: propia, solicitudId, hoy: hoyISO() }));
  if (!d) return null;

  // Lo que la persona puede hacer en la empresa que factura.
  const suya: Acceso | null = (await pestanasDePropia(propia, acceso.usuario.id, acceso.adminFirma)) === false ? null : await accesoEmpresa(propia);
  const enPropia = (permiso: "registrar" | "contabilizar" | "exportar", pestana: string) => !!suya && puede(suya.permisos, permiso) && puedeVer(suya.pestanas, pestana);
  const registra = puede(acceso.permisos, "registrar") && puedeVer(acceso.pestanas, "/solicitudes");

  const { trabajo: t, factura, pagos, propuesta, iguala, abonos, sinAplicar, catalogo, anticipo } = d;
  const cobra = enPropia("contabilizar", "/cobros");
  const cuentas = cobra ? (await conEmpresa(propia, (tx) => listarCuentas(tx))).filter((c) => c.de_detalle && c.activa && c.codigo.startsWith("1101")) : [];
  const pactado = t.precio === null ? null : Number(t.precio);
  const lista = Number(deCentavos(catalogo));
  const listaAbonos = abonos.length > 0 && (
    <p className="sub">Abonos: {abonos.map((a) => `anticipo n.º ${a.numero} del ${verFecha(a.fecha)} por RD$${verMonto(a.monto)}`).join(" · ")}{sinAplicar > 0n && ` · sin aplicar RD$${verMonto(deCentavos(sinAplicar))}`}</p>
  );
  const cerrado = t.estado === "descartada" || t.estado === "cancelada";
  const saldo = factura ? Number(factura.saldo ?? factura.total) : 0;
  const pagada = !!factura && factura.estado !== "borrador" && !factura.anulada && saldo <= 0;
  const estadoFactura: [Tono, string] = !factura ? ["neutro", ""]
    : factura.anulada ? ["peligro", "Anulada"] : factura.estado === "borrador" ? ["aviso", "En borrador"]
    : pagada ? ["ok", "Pagada"] : pagos.length ? ["info", "Abonada"] : ["aviso", "Por cobrar"];
  const generar = `/e/${empresaId}/solicitudes/${solicitudId}/facturar`;
  const puedeGenerar = registra && !cerrado && enPropia("registrar", "/facturas");
  const viva = propuesta && propuesta.estado !== "rechazada";
  // Entrega 11: con la cotización aceptada, la factura final sale de ella (con sus líneas y restando el anticipo).
  const deCotizacion = viva && propuesta.estado === "aceptada" && !propuesta.factura_id && !propuesta.acuerdo_id;
  const delAnticipo = anticipo && (
    <p style={{ margin: "0 0 8px" }}>
      Factura del anticipo <strong>{anticipo.ncf ?? "en borrador"}</strong> · RD${verMonto(anticipo.total)}{" "}
      {anticipo.estado === "borrador" ? <Chip tono="aviso">En borrador</Chip> : Number(anticipo.saldo ?? 0) > 0 ? <Chip tono="aviso">Por cobrar RD${verMonto(anticipo.saldo!)}</Chip> : <Chip tono="ok">Pagado</Chip>}
      {suya && puedeVer(suya.pestanas, "/facturas") && <> · <Link href={`/e/${propia}/facturas/${anticipo.id}`}>Abrir</Link></>}
    </p>
  );

  return (
    <Panel titulo="Cobro">
      {factura ? (
        <>
          {delAnticipo}
          <p style={{ marginTop: 0 }}>
            Factura <strong>{factura.ncf ?? "sin NCF todavía"}</strong> · RD${verMonto(factura.total)} <Chip tono={estadoFactura[0]}>{estadoFactura[1]}</Chip>
            {factura.estado !== "borrador" && !factura.anulada && !pagada && <> · falta RD${verMonto(factura.saldo ?? factura.total)}</>}
          </p>
          {factura.estado === "borrador" && factura.descuento_estado === "pedido" && <p className="ui-nota aviso">Espera que autoricen el descuento.</p>}
          {pagos.length > 0 && (
            <div className="ui-tabla" style={{ marginBottom: 12 }}>
              <table>
                <thead><tr><th>Pago</th><th>Fecha</th><th className="num">RD$</th></tr></thead>
                <tbody>
                  {pagos.map((p) => (
                    <tr key={p.numero}>
                      <td>{enPropia("exportar", "/cobros") || enPropia("registrar", "/cobros") ? <Link href={`/e/${propia}/cobros/${p.numero}`}>Recibo n.º {p.numero}</Link> : `Recibo n.º ${p.numero}`}</td>
                      <td>{verFecha(p.fecha)}</td>
                      <td className="num">{verMonto(p.monto)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {pagada && t.estado === "entregada" && <p className="ui-nota ok">Entregado y pagado: este trabajo está completo.</p>}
          {listaAbonos}
          {sinAplicar > 0n && factura.estado !== "borrador" && !factura.anulada && !pagada && cobra && (
            <Formulario accion={aplicarAbonosAccion.bind(null, empresaId, solicitudId, t.factura_id!)} boton="Aplicar los abonos a la factura" className="fila boton-chico"><span /></Formulario>
          )}
          <div className="fila">
            {suya && puedeVer(suya.pestanas, "/facturas") && <Link className="ui-boton" href={`/e/${propia}/facturas/${t.factura_id}`}>Abrir la factura</Link>}
            {factura.estado !== "borrador" && !factura.anulada && !pagada && enPropia("contabilizar", "/cobros") && (
              <Link className="ui-boton primario" href={`/e/${propia}/cxc/pagar?cliente=${d.clienteId}&factura=${t.factura_id}`}>Registrar un pago con su comprobante</Link>
            )}
            {factura.anulada && puedeGenerar && <Link className="ui-boton primario" href={generar}>Generar otra factura</Link>}
          </div>
        </>
      ) : (
        <>
          <p style={{ marginTop: 0 }}>
            {t.cobro === "iguala" ? <Chip tono="ok">Incluido en la iguala</Chip> : t.cobro === "aparte" ? <Chip tono="info">Se cobra aparte</Chip>
              : iguala ? <Chip tono="aviso">Falta decir si va incluido en la iguala</Chip> : <Chip tono="info">Se cobra aparte</Chip>}
            {!iguala && t.cobro !== "iguala" && <span className="sub"> Este cliente no tiene iguala.</span>}
          </p>
          {registra && !cerrado && (iguala || t.cobro === "iguala") && (
            <div className="fila" style={{ marginBottom: 12 }}>
              {t.cobro !== "iguala" && <Formulario accion={elegirCobro.bind(null, empresaId, solicitudId, "iguala")} boton="Va incluido en la iguala" className="fila boton-chico"><span /></Formulario>}
              {t.cobro !== "aparte" && <Formulario accion={elegirCobro.bind(null, empresaId, solicitudId, "aparte")} boton="Se cobra aparte" className="fila boton-chico"><span /></Formulario>}
            </div>
          )}
          {t.cobro !== "iguala" && !cerrado && (
            <>
              <p style={{ margin: "0 0 4px" }}>
                {pactado !== null ? <>Precio pactado: <strong>RD${verMonto(t.precio!)}</strong></> : lista > 0 ? <>Precio de la lista: <strong>RD${verMonto(deCentavos(catalogo))}</strong></> : "Sin precio todavía."}
                <span className="sub"> (sin ITBIS)</span>
                {pactado !== null && lista > pactado && <> · <Chip tono="aviso">Descuento de RD${verMonto((lista - pactado).toFixed(2))} sobre la lista</Chip></>}
              </p>
              {registra && (
                <details style={{ marginBottom: 12 }}>
                  <summary>{pactado === null ? "Poner el precio" : "Cambiar el precio"}</summary>
                  <Formulario accion={guardarPrecio.bind(null, empresaId, solicitudId)} boton="Guardar el precio" className="fila">
                    <label>Precio pactado, sin ITBIS (vacío = el de la lista{lista > 0 ? `, RD$${verMonto(deCentavos(catalogo))}` : ""})<input name="precio" inputMode="decimal" defaultValue={t.precio ?? ""} /></label>
                  </Formulario>
                </details>
              )}
              {listaAbonos}
              {cobra && d.clienteId && (
                <details style={{ marginBottom: 12 }}>
                  <summary>Anotar un abono</summary>
                  <Formulario accion={abonarTrabajoAccion.bind(null, empresaId, solicitudId)} boton="Guardar el abono" className="formulario">
                    <div className="fila">
                      <label>Monto (RD$)<input name="monto" inputMode="decimal" required /></label>
                      <label>Cómo pagó
                        <select name="forma" defaultValue="transferencia">
                          <option value="transferencia">Transferencia o depósito</option><option value="efectivo">Efectivo</option>
                          <option value="cheque">Cheque</option><option value="tarjeta">Tarjeta</option><option value="otro">Otra forma</option>
                        </select>
                      </label>
                      <label>Entró a
                        <select name="cuenta" defaultValue="" required>
                          <option value="" disabled>Elige banco o caja</option>
                          {cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                        </select>
                      </label>
                      <label>Referencia<input name="referencia" maxLength={60} /></label>
                    </div>
                    <label>Comprobante del abono (foto o PDF)<input type="file" data-grande name="voucher" accept="image/jpeg,image/png,application/pdf" required /></label>
                  </Formulario>
                </details>
              )}
              {viva ? (
                <div style={{ marginBottom: 12 }}>
                  <p style={{ margin: "0 0 8px" }}>
                    Cotización n.º {t.propuesta_numero} · {ESTADOS_PROPUESTA[propuesta.estado]}
                    {suya && puedeVer(suya.pestanas, "/propuestas") && <> · <Link href={`/e/${propia}/propuestas/${t.propuesta_id}`}>Abrir</Link></>}
                  </p>
                  {enPropia("exportar", "/propuestas") && (
                    <EnviarWhatsApp empresaId={propia} clave="propuesta" docRef={{ tipo: "propuesta", id: t.propuesta_id! }} etiqueta="Enviar la cotización por WhatsApp" />
                  )}
                </div>
              ) : registra && enPropia("registrar", "/propuestas") && !["completada", "entregada"].includes(t.estado) && (
                <Formulario accion={cotizarSolicitud.bind(null, empresaId, solicitudId)} boton="Crear la cotización" className="fila"><span /></Formulario>
              )}
              {delAnticipo}
              {!anticipo && puedeGenerar && (!viva || propuesta.estado === "aceptada") && !propuesta?.factura_id && (
                <details style={{ marginBottom: 8 }}>
                  <summary>Facturar el anticipo</summary>
                  <Formulario accion={facturarAnticipoAccion.bind(null, empresaId, solicitudId)} boton="Crear la factura del anticipo" className="fila">
                    <label>Porcentaje<input name="pct" inputMode="decimal" defaultValue="60" required /></label>
                  </Formulario>
                </details>
              )}
              {puedeGenerar && (deCotizacion
                ? <Formulario accion={facturaDeCotizacionAccion.bind(null, empresaId, solicitudId)} boton={anticipo ? "Crear la factura final (resta el anticipo)" : "Generar la factura de la cotización"} className="fila"><span /></Formulario>
                : <p style={{ margin: "12px 0 8px" }}><Link className="ui-boton primario" href={generar}>{anticipo ? "Generar la factura final" : "Generar la factura"}</Link></p>)}
              {t.estado !== "entregada" && <p className="sub" style={{ margin: 0 }}>Si al entregar el trabajo todavía no tiene factura, queda sola en borrador (salvo que el cliente tenga iguala y no se haya dicho, o que venga de una cotización).</p>}
            </>
          )}
        </>
      )}
    </Panel>
  );
}
