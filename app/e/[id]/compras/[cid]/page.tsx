import Link from "next/link";
import { puedeVer } from "@/lib/pestanas";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { esNotaProveedor, esPropio, FORMAS_PAGO, nombreComprobante, TIPOS_GASTO } from "@/lib/compras";
import { aprobacionDe, historialDe } from "@/lib/aprobaciones";
import { conEmpresa } from "@/lib/db";
import { EstadoAprobacion } from "../../estado-aprobacion";
import { verFecha, verMonto } from "@/lib/montos";
import { MOTIVOS_608 } from "@/lib/ventas";
import { puede, puedeOPide } from "@/lib/permisos";
import { anularLaCompra, descartarCompra, registrarBorradorCompra } from "../../compras-acciones";
import { DocumentosSoporte } from "../../documentos/soporte";
import { HistorialRegistro } from "../../historial/registro";
import { revisarCompraAccion } from "../../impuestos-acciones";
import { anularPagoDeCompra, pagarCompra } from "../../registro-pagos-acciones";
import { conNombreDeForma, PagoEnDocumento } from "../../pago-en-documento";
import { listarRetenciones } from "@/lib/fiscal";
import { hoyISO } from "@/lib/montos";

type Compra = {
  id: string; estado: "borrador" | "registrada"; tipo_comprobante: string; ncf: string | null; fecha: string; vence: string; moneda: string;
  tasa: string; tipo_gasto: string; itbis_al_costo: boolean; subtotal: string; itbis: string; otros_impuestos: string; total: string;
  notas: string | null; anulada: boolean; motivo_anulacion: string | null; asiento: number | null; asiento_id: string | null;
  proveedor: string; rnc: string | null; origen_id: string | null; origen_ncf: string | null; creado_por_id: string;
  creado_por: string | null; registrada_por: string | null; registrada_en: Date | null; saldo: string | null;
  de_vendario: boolean; reverso: number | null;
};

const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" }) ?? "";

export const metadata = { title: "Compra · Empire Tax & Legal" };

export default async function VerCompra({ params, searchParams }: {
  params: Promise<{ id: string; cid: string }>;
  searchParams: Promise<{ registrada?: string; guardada?: string; anulada?: string; pagado?: string; pago_anulado?: string }>;
}) {
  const { id, cid } = await params;
  const sp = await searchParams;
  if (!esUuid(cid)) notFound();
  const { empresa, permisos, conAprobacion, usuario, pestanas, propia: deLaDuena } = await accesoEmpresa(id);
  const datos = await conEmpresa(id, async (tx) => {
    const [c] = await tx<Compra[]>`
      SELECT c.id, c.estado, c.tipo_comprobante, c.ncf, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, to_char(c.vence, 'YYYY-MM-DD') AS vence,
             c.moneda, c.tasa::text, c.tipo_gasto, c.itbis_al_costo, c.subtotal::text, c.itbis::text, c.otros_impuestos::text, c.total::text,
             c.notas, c.anulada, c.motivo_anulacion, a.numero AS asiento, a.id AS asiento_id, p.nombre AS proveedor, p.rnc,
             o.id AS origen_id, o.ncf AS origen_ncf, c.creado_por AS creado_por_id, u.nombre AS creado_por, ur.nombre AS registrada_por,
             c.registrada_en, s.saldo::text, c.vendario_evento_id IS NOT NULL AS de_vendario,
             (SELECT r.numero FROM asientos r WHERE r.revierte_a = c.asiento_id AND r.estado = 'contabilizado' ORDER BY r.numero LIMIT 1) AS reverso
        FROM compras c JOIN proveedores p ON p.id = c.proveedor_id
        LEFT JOIN asientos a ON a.id = c.asiento_id
        LEFT JOIN compras o ON o.id = c.compra_origen_id
        LEFT JOIN usuarios u ON u.id = c.creado_por
        LEFT JOIN usuarios ur ON ur.id = c.registrada_por
        LEFT JOIN saldos_compra s ON s.compra_id = c.id
       WHERE c.id = ${cid}`;
    if (!c) return null;
    const lineas = await tx<{ descripcion: string; clase: string; cuenta: string; cantidad: string; precio: string; subtotal: string; impuestos: string | null }[]>`
      SELECT l.descripcion, l.clase, cu.codigo || ' · ' || cu.nombre AS cuenta, l.cantidad::text, l.precio::text, l.subtotal::text,
             (SELECT string_agg(i.nombre || CASE WHEN il.monto > 0 THEN ': ' || to_char(il.monto, 'FM999,999,999,990.00') ELSE '' END, ' · '
                                ORDER BY il.tipo <> 'itbis', i.nombre)
                FROM impuestos_linea_compra il JOIN impuestos i ON i.id = il.impuesto_id WHERE il.linea_id = l.id) AS impuestos
        FROM lineas_compra l JOIN cuentas cu ON cu.id = l.cuenta_id WHERE l.compra_id = ${cid} ORDER BY l.orden`;
    const movimientos = await tx<{ tipo: string; documento: string; enlace: string; fecha: string; monto: string; numero: number | null; detalle: string | null }[]>`
      SELECT 'Pago' AS tipo, 'n.º ' || p.numero AS documento, '/pagos/' || p.numero AS enlace, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, a.monto::text AS monto,
             p.numero, concat_ws(' · ', p.forma_pago, CASE WHEN p.retencion_itbis > 0 THEN 'ITBIS retenido ' || p.retencion_itbis END,
                                 CASE WHEN p.retencion_isr > 0 THEN 'ISR retenido ' || p.retencion_isr END, p.referencia) AS detalle
        FROM aplicaciones_pago a JOIN pagos p ON p.id = a.pago_id WHERE a.compra_id = ${cid} AND NOT p.anulado
      UNION ALL
      SELECT 'Nota de crédito', n.ncf, '/compras/' || n.id, to_char(n.fecha, 'YYYY-MM-DD'), n.total::text, NULL, NULL
        FROM compras n WHERE n.compra_origen_id = ${cid} AND n.estado = 'registrada' AND NOT n.anulada
      ORDER BY 4`;
    const retenciones = (await listarRetenciones(tx, hoyISO())).map((r) => ({ id: r.id, nombre: r.nombre }));
    // Revisión de la compra (bloque 4a): quién la revisó o qué hay que corregir.
    const [revision] = await tx<{ estado: string; nota: string | null; quien: string | null; en: Date }[]>`
      SELECT r.estado, r.nota, u.nombre AS quien, r.revisada_en AS en FROM revisiones_compra r LEFT JOIN usuarios u ON u.id = r.revisada_por
       WHERE r.compra_id = ${cid}`;
    return { c, lineas, movimientos, revision, retenciones };
  });
  if (!datos) notFound();
  const { c, lineas, movimientos, revision, retenciones } = datos;
  // Cliente sin contabilidad (n.º 9): no hay pantalla de pagos; el pago se anota aquí.
  const conPagos = puedeVer(pestanas, "/pagos");
  const borrador = c.estado === "borrador";
  const esNota = esNotaProveedor(c.tipo_comprobante);
  const simbolo = c.moneda === "USD" ? "US$" : "RD$";
  const saldo = Number(c.saldo ?? 0);
  const fueraDeCierre = !empresa.fecha_bloqueo || c.fecha > empresa.fecha_bloqueo;
  const propioConAprobacion = empresa.requiere_aprobacion && c.creado_por_id === usuario.id;
  // Prioridad 2.1: con el permiso «contabilizar» con aprobación no se registra directo: se pide la aprobación y se espera.
  const pideApr = conAprobacion.includes("contabilizar");
  const apr = await conEmpresa(id, async (tx) => { const a = await aprobacionDe(tx, "compra", cid); return { a, h: a ? await historialDe(tx, a.id) : [] }; });
  const enEspera = apr.a?.estado === "pendiente";

  const estadoTexto = borrador ? "Borrador" : c.anulada ? "Anulada" : esNota ? "Registrada" : saldo <= 0 ? "Pagada" : c.vence < hoyISO() ? "Vencida" : "Por pagar";
  const estadoTono = borrador ? "aviso" : c.anulada ? "neutro" : esNota || saldo <= 0 ? "ok" : c.vence < hoyISO() ? "peligro" : "info";
  const titulo = `${borrador ? "Borrador de " : ""}${esNota ? "nota de crédito del proveedor" : "compra"} ${c.ncf ?? ""}`.trim();

  return (
    <Pagina
      migas={deLaDuena
        ? [{ texto: "Contabilidad" }, { texto: "Compras y gastos", href: `/e/${id}/compras${borrador ? "?estado=borradores&mes=" : ""}` }, { texto: c.ncf ?? "Borrador" }]
        : [{ texto: "Facturas y documentos" }, { texto: "Facturas del cliente", href: `/e/${id}/facturas-subidas?estado=todas` }, { texto: c.ncf ?? "Borrador" }]}
      titulo={titulo.charAt(0).toUpperCase() + titulo.slice(1)}
      descripcion={<>{c.proveedor}{c.rnc && ` · ${c.rnc}`} · {verFecha(c.fecha)} · {c.tipo_comprobante} {nombreComprobante(c.tipo_comprobante)}</>}
      acciones={<>
        <Chip tono={estadoTono}>{estadoTexto}</Chip>
        {conPagos && !esNota && !borrador && !c.anulada && saldo > 0 && puede(permisos, "contabilizar") && (
          <Link className="ui-boton primario" href={`/e/${id}/pagos/nuevo?compra=${c.id}`}><Icono nombre="mas" />Registrar pago</Link>
        )}
        {c.asiento && puedeVer(pestanas, "/asientos") && <Link className="ui-boton" href={`/e/${id}/asientos/${c.asiento_id}`}>Ver asiento n.º {c.asiento}</Link>}
      </>}
    >
      <div style={{ display: "grid", gap: 8, marginBottom: 12 }}>
        {sp.guardada && <p className="ui-nota ok">Borrador guardado. No tiene asiento hasta que se registre.</p>}
        {sp.registrada && !borrador && <p className="ui-nota ok">{esNota ? "Nota de crédito registrada" : "Compra registrada"} con NCF {c.ncf}{c.asiento && <> y asiento n.º {c.asiento}</>}.</p>}
        {sp.anulada && <p className="ui-nota ok">Compra anulada{c.asiento ? "; su asiento también" : ""}.</p>}
        {sp.pagado && <p className="ui-nota ok">Pago n.º {sp.pagado} registrado: va al 606 con su fecha, forma y retenciones.</p>}
        {sp.pago_anulado && <p className="ui-nota ok">Pago n.º {sp.pago_anulado} anulado.</p>}
        {c.anulada && (
          <p className="ui-nota aviso">
            Anulada{c.de_vendario ? " en Vendario" : ""}{c.motivo_anulacion ? `: ${c.motivo_anulacion}` : ""}.{" "}
            {c.reverso ? `Se registró el asiento inverso n.º ${c.reverso}.` : c.asiento ? "El asiento también quedó anulado." : ""}
          </p>
        )}
      </div>

      <div className="ui-factura">
        <div className="ui-factura-contenido">
          {apr.a && <EstadoAprobacion empresaId={id} aprobacion={apr.a} historial={apr.h} puedeAprobar={puede(permisos, "aprobar")} usuarioId={usuario.id} />}
          {borrador && (
            <Panel titulo="Qué sigue con este borrador">
              <div className="fila">
                {puede(permisos, "registrar") && !enEspera && <Link className="ui-boton" href={`/e/${id}/compras/${cid}/editar`}><Icono nombre="editar" />Editar</Link>}
                {pideApr && !enEspera && fueraDeCierre && (
                  <Formulario accion={registrarBorradorCompra.bind(null, id, cid)} boton={apr.a?.estado === "devuelta" ? "Volver a pedir la aprobación" : "Pedir aprobación para registrar"} className="fila"><span /></Formulario>
                )}
                {puede(permisos, "contabilizar") && !propioConAprobacion && fueraDeCierre && (
                  <Formulario accion={registrarBorradorCompra.bind(null, id, cid)} boton={esNota ? "Registrar nota de crédito" : "Registrar compra"} className="fila"><span /></Formulario>
                )}
                {puede(permisos, "registrar") && !enEspera && (
                  <Formulario accion={descartarCompra.bind(null, id, cid)} boton="Descartar borrador" className="fila"><span /></Formulario>
                )}
              </div>
              {propioConAprobacion && <p className="ui-nota" style={{ marginTop: 8 }}>Este borrador lo registraste tú: en esta empresa debe registrarlo otra persona.</p>}
              {!fueraDeCierre && <p className="ui-nota aviso" style={{ marginTop: 8 }}>La fecha cae en un período cerrado: cámbiala para poder registrarla.</p>}
            </Panel>
          )}

          {!borrador && !c.anulada && (
            <Panel titulo="Revisión">
              <p className={revision?.estado === "corregir" ? "ui-nota error" : "sub"} style={{ margin: 0 }}>
                {revision
                  ? revision.estado === "revisada"
                    ? <><Chip tono="ok">Revisada</Chip> por {revision.quien ?? "—"} el {revision.en.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" })}</>
                    : <><strong>Por corregir:</strong> {revision.nota} <span className="sub">({revision.quien ?? "—"}, {revision.en.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })})</span></>
                  : <>Sin revisar: confirma el tipo de gasto del 606, si cada línea es bien o servicio, el ITBIS con o sin crédito y las retenciones.</>}
              </p>
              {puede(permisos, "contabilizar") && (
                <div className="fila" style={{ marginTop: 10, alignItems: "flex-start" }}>
                  {revision?.estado !== "revisada" && <Formulario accion={revisarCompraAccion.bind(null, id, cid, "revisada")} boton="Marcar como revisada" className="fila"><span /></Formulario>}
                  <Formulario accion={revisarCompraAccion.bind(null, id, cid, "corregir")} boton="Pedir corrección" className="fila">
                    <input name="nota" placeholder="Qué hay que corregir" maxLength={500} aria-label="Qué hay que corregir" style={{ minWidth: 240 }} />
                  </Formulario>
                </div>
              )}
            </Panel>
          )}

          <Panel titulo="Detalle">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Descripción</th><th>Tipo</th><th>Cuenta</th><th className="num">Cantidad</th><th className="num">Precio</th><th>Impuestos</th><th className="num">Importe</th></tr></thead>
                <tbody>
                  {lineas.map((l, i) => (
                    <tr key={i}>
                      <td>{l.descripcion}</td>
                      <td style={{ textTransform: "capitalize" }}>{l.clase}</td>
                      <td>{l.cuenta}</td>
                      <td className="num">{Number(l.cantidad).toLocaleString("es-DO", { maximumFractionDigits: 4 })}</td>
                      <td className="num">{verMonto(l.precio)}</td>
                      <td>{l.impuestos}</td>
                      <td className="num">{verMonto(l.subtotal)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {c.notas && <p style={{ marginBottom: 0 }}>{c.notas}</p>}
          </Panel>

          {!conPagos && !esNota && !borrador && !c.anulada && saldo > 0 && puede(permisos, "contabilizar") && (
            <PagoEnDocumento tipo="pago" accion={pagarCompra.bind(null, id, c.id)} saldo={c.saldo ?? "0.00"} moneda={c.moneda} retenciones={retenciones} />
          )}
          {!esNota && !borrador && (
            <Panel titulo="Pagos y notas de crédito">
              <div className="ui-tabla">
                <table>
                  <tbody>
                    {movimientos.map((m, i) => (
                      <tr key={i}>
                        <td>{verFecha(m.fecha)}</td>
                        <td>
                          {m.tipo} {conPagos || m.numero === null ? <Link href={`/e/${id}${m.enlace}`}>{m.documento}</Link> : m.documento}
                          {!conPagos && m.detalle && <div className="sub" style={{ margin: 0 }}>{conNombreDeForma(m.detalle, FORMAS_PAGO)}</div>}
                          {!conPagos && m.numero !== null && puede(permisos, "revertir") && (
                            <details><summary className="sub">Anular este pago</summary>
                              <Formulario accion={anularPagoDeCompra.bind(null, id, c.id, m.numero)} boton="Anular el pago" className="fila">
                                <input name="motivo" required minLength={3} maxLength={300} placeholder="Motivo" aria-label="Motivo" />
                              </Formulario>
                            </details>
                          )}
                        </td>
                        <td className="num">{verMonto(m.monto)}</td>
                      </tr>
                    ))}
                    {movimientos.length === 0 && <tr><td colSpan={3}>Sin pagos todavía.</td></tr>}
                  </tbody>
                  {!c.anulada && <tfoot><tr><td colSpan={2}>Saldo pendiente {simbolo}</td><td className="num">{verMonto(c.saldo)}</td></tr></tfoot>}
                </table>
              </div>
            </Panel>
          )}

          {!borrador && !c.anulada && puedeOPide(permisos, conAprobacion, "revertir") && (
            <>
              {!esNota && saldo > 0 && (
                <Panel titulo="Nota de crédito del proveedor">
                  <p className="sub" style={{ marginTop: 0 }}>Si el proveedor te dio un descuento o una devolución con su nota de crédito (B04 o E34), regístrala para rebajar el saldo.</p>
                  <Link className="ui-boton" href={`/e/${id}/compras/nueva?origen=${c.id}`}>Registrar nota de crédito del proveedor</Link>
                </Panel>
              )}
              <Panel titulo="Anular compra">
                {fueraDeCierre ? (
                  <>
                    <p className="sub" style={{ marginTop: 0 }}>Para una compra mal registrada. {c.asiento ? "Su asiento también queda anulado. " : ""}{esNota ? "" : "Solo si no tiene pagos ni notas de crédito vigentes."}</p>
                    <Formulario accion={anularLaCompra.bind(null, id, c.id)} boton="Anular compra" className="fila">
                      {esPropio(c.tipo_comprobante) && (
                        <label style={{ flex: "1 1 240px" }}>Tipo de anulación (formato 608)
                          <select name="motivo_608" required defaultValue="">
                            <option value="" disabled>Elige…</option>
                            {Object.entries(MOTIVOS_608).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}
                          </select>
                        </label>
                      )}
                      <label style={{ flex: "1 1 320px" }}>Motivo<input name="motivo" required /></label>
                    </Formulario>
                  </>
                ) : <p className="sub" style={{ margin: 0 }}>Esta compra está en un período cerrado y no se puede anular.</p>}
              </Panel>
            </>
          )}

          <div style={{ display: "grid", gap: 14 }}>
            <DocumentosSoporte empresaId={id} entidad="compra" entidadId={cid} retirables={borrador}
              puedeAdjuntar={puede(permisos, "adjuntar") && !c.anulada} />
            {puede(permisos, "auditoria") && (
              <Panel titulo="Historial de cambios">
                <HistorialRegistro empresaId={id} registroId={cid} />
              </Panel>
            )}
          </div>
        </div>

        <div className="ui-lateral">
          <aside className="ui-panel" aria-label="Resumen de la compra">
            <header><h2>Resumen</h2></header>
            <div className="cuerpo">
              <dl className="ui-datos">
                <dt>Subtotal</dt><dd>{verMonto(c.subtotal)}</dd>
                <dt>ITBIS{c.itbis_al_costo && " (al costo)"}</dt><dd>{verMonto(c.itbis)}</dd>
                {Number(c.otros_impuestos) > 0 && <><dt>Otros cargos</dt><dd>{verMonto(c.otros_impuestos)}</dd></>}
                <dt><strong>Total {simbolo}</strong></dt><dd><strong>{verMonto(c.total)}</strong></dd>
                {!esNota && !borrador && !c.anulada && <><dt>Saldo pendiente</dt><dd>{verMonto(c.saldo)}</dd></>}
              </dl>
            </div>
          </aside>
          <aside className="ui-panel" aria-label="Datos de la compra">
            <header><h2>Datos</h2></header>
            <div className="cuerpo">
              <dl className="ui-datos">
                <dt>Comprobante</dt><dd>{c.ncf ?? `Se asigna al registrar (${c.tipo_comprobante})`}</dd>
                {esNota && c.origen_ncf && <><dt>Modifica</dt><dd><Link href={`/e/${id}/compras/${c.origen_id}`}>{c.origen_ncf}</Link></dd></>}
                {!esNota && <><dt>Vence</dt><dd>{verFecha(c.vence)}</dd></>}
                <dt>Tipo de gasto (606)</dt><dd>{c.tipo_gasto} · {TIPOS_GASTO[c.tipo_gasto]}</dd>
                <dt>ITBIS</dt><dd>{c.itbis_al_costo ? "Llevado al costo (sin crédito)" : "Con crédito fiscal (ITBIS pagado en compras)"}</dd>
                <dt>Moneda</dt><dd>{c.moneda}{c.moneda === "USD" && ` (tasa ${Number(c.tasa).toFixed(2)})`}</dd>
                <dt>Registrada por</dt><dd>{c.creado_por ?? "—"}</dd>
                {c.registrada_en && <><dt>Contabilizada</dt><dd>{c.registrada_por} · {fechaHora(c.registrada_en)}</dd></>}
              </dl>
            </div>
          </aside>
        </div>
      </div>
    </Pagina>
  );
}
