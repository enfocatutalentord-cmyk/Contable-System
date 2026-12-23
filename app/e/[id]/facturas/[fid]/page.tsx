import Link from "next/link";
import { CamposAbono } from "../../campos-abono";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { BotonImprimir } from "@/app/imprimir";
import { accesoEmpresa, esUuid, misFirmas } from "@/lib/acceso";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { aprobacionDe, historialDe } from "@/lib/aprobaciones";
import { conEmpresa } from "@/lib/db";
import { EstadoAprobacion } from "../../estado-aprobacion";
import { verPorcentaje } from "@/lib/fiscal";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { cotejoDeCliente } from "@/lib/condiciones-precio";
import { CATEGORIAS } from "@/lib/ficha";
import { puede, puedeOPide } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { dondeEmiteEcf, ECF_DE, emisorEcf, esEcf, MOTIVOS_608, NOMBRE_NCF, type TipoNcf } from "@/lib/ventas";
import { DocumentosSoporte } from "../../documentos/soporte";
import { HistorialRegistro } from "../../historial/registro";
import { anularComprobante, crearNotaCredito, descartarFactura, emitirBorrador, registrarEcf, resolverDescuento } from "../../ventas-acciones";
import { crearRecurrente } from "../../igualas-acciones";
import { aplicarAnticipoAccion } from "../../propuestas-acciones";
import { listarAnticipos } from "@/lib/anticipos";
import { FRECUENCIAS } from "@/lib/igualas";
import { correosDe, plantillaCorreo, prepararCorreo } from "@/lib/correo-facturas";
import { anularCobroDeFactura, cobrarFactura } from "../../registro-pagos-acciones";
import { conNombreDeForma, FORMAS_COBRO, PagoEnDocumento } from "../../pago-en-documento";
import { listarRetenciones } from "@/lib/fiscal";
import { enviarFacturaPorCorreo } from "../../correo-acciones";
import { generarXmlPrueba } from "../../ecf-acciones";
import { certificadoActivo, enviosDeFactura, miCertificado } from "@/lib/ecf-emision";

type Factura = { anticipo_de: string | null; anticipo_factura_id: string | null; anticipo_ncf: string | null; final_id: string | null;
  id: string; estado: "borrador" | "emitida"; tipo_ncf: TipoNcf; ncf: string | null; ncf_vence: string | null; ncf_externo: string | null; fecha: string; vence: string;
  moneda: string; tasa: string; subtotal: string; itbis: string; otros_impuestos: string; total: string; notas: string | null;
  anulada: boolean; motivo_anulacion: string | null; asiento: number | null; asiento_id: string | null; cliente: string; rnc: string | null;
  direccion: string | null; origen_id: string | null; origen_ncf: string | null; creado_por_id: string; creado_por: string | null;
  emitida_por: string | null; emitida_en: Date | null; saldo: string | null; acuerdo_id: string | null;
  ecf_codigo: string | null; ecf_firmada: string | null; de_vendario: boolean; reverso: number | null;
};

const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" }) ?? "";

export default async function VerFactura({ params, searchParams }: {
  params: Promise<{ id: string; fid: string }>;
  searchParams: Promise<{ emitida?: string; guardada?: string; anulada?: string; cobrado?: string; cobro_anulado?: string; xml?: string }>;
}) {
  const { id, fid } = await params;
  const sp = await searchParams;
  if (!esUuid(fid)) notFound();
  const { empresa, permisos, conAprobacion, usuario, pestanas, paraClientes, propia: deLaDuena, autorizaDescuentos } = await accesoEmpresa(id);
  // En un cliente esto es el registro de su factura (Prioridad 1.3): se ve y se anota el cobro; no se factura desde aquí.
  const registroDeCliente = !deLaDuena;
  const datos = await conEmpresa(id, async (tx) => {
    const [f] = await tx<Factura[]>`
      SELECT f.id, f.estado, f.tipo_ncf, f.ncf, to_char(f.ncf_vence, 'YYYY-MM-DD') AS ncf_vence, f.ncf_externo, to_char(f.fecha, 'YYYY-MM-DD') AS fecha,
             to_char(f.vence, 'YYYY-MM-DD') AS vence, f.moneda, f.tasa::text, f.subtotal::text, f.itbis::text, f.otros_impuestos::text,
             f.total::text, f.notas, f.anulada, f.motivo_anulacion, a.numero AS asiento, a.id AS asiento_id, COALESCE(f.cliente_nombre, c.nombre) AS cliente, c.rnc,
             c.direccion, o.id AS origen_id, o.ncf AS origen_ncf, f.creado_por AS creado_por_id, u.nombre AS creado_por,
             ue.nombre AS emitida_por, f.emitida_en, s.saldo::text, f.acuerdo_id,
             f.anticipo_de, f.anticipo_factura_id, an.ncf AS anticipo_ncf,
             (SELECT x.id FROM facturas x WHERE x.anticipo_factura_id = f.id AND NOT x.anulada) AS final_id,
             f.ecf_codigo, to_char(f.ecf_firmada, 'DD/MM/YYYY HH24:MI') AS ecf_firmada, f.vendario_evento_id IS NOT NULL AS de_vendario,
             (SELECT r.numero FROM asientos r WHERE r.revierte_a = f.asiento_id AND r.estado = 'contabilizado' ORDER BY r.numero LIMIT 1) AS reverso
        FROM facturas f JOIN clientes c ON c.id = f.cliente_id
        LEFT JOIN asientos a ON a.id = f.asiento_id
        LEFT JOIN facturas o ON o.id = f.factura_origen_id
        LEFT JOIN facturas an ON an.id = f.anticipo_factura_id
        LEFT JOIN usuarios u ON u.id = f.creado_por
        LEFT JOIN usuarios ue ON ue.id = f.emitida_por
        LEFT JOIN saldos_factura s ON s.factura_id = f.id
       WHERE f.id = ${fid}`;
    if (!f) return null;
    const [desc] = await tx<{ estado: string | null; motivo: string | null; precio_motivo: string | null; pedido_por: string | null; resuelto_por: string | null }[]>`
      SELECT f.descuento_estado AS estado, f.descuento_motivo AS motivo, f.precio_motivo, up.nombre AS pedido_por, ur.nombre AS resuelto_por
        FROM facturas f LEFT JOIN usuarios up ON up.id = f.descuento_pedido_por LEFT JOIN usuarios ur ON ur.id = f.descuento_resuelto_por
       WHERE f.id = ${fid}`;
    const lineas = await tx<{ descripcion: string; cantidad: string; precio: string; descuento: string; anticipo: string; subtotal: string; impuestos: string | null; unidad: string | null }[]>`
      SELECT l.descripcion, l.cantidad::text, l.precio::text, l.descuento::text, l.anticipo::text, l.subtotal::text,
             (SELECT u.nombre FROM unidades_negocio u WHERE u.id = l.unidad_id) AS unidad,
             (SELECT string_agg(i.nombre || CASE WHEN il.monto > 0 THEN ': ' || to_char(il.monto, 'FM999,999,999,990.00') ELSE '' END, ' · '
                                ORDER BY il.tipo <> 'itbis', i.nombre)
                FROM impuestos_linea_factura il JOIN impuestos i ON i.id = il.impuesto_id WHERE il.linea_id = l.id) AS impuestos
        FROM lineas_factura l WHERE l.factura_id = ${fid} ORDER BY l.orden`;
    const porImpuesto = await tx<{ id: string; nombre: string; tasa: string; monto: string }[]>`
      SELECT i.id, i.nombre, il.tasa::text, sum(il.monto)::text AS monto
        FROM impuestos_linea_factura il JOIN impuestos i ON i.id = il.impuesto_id
       WHERE il.factura_id = ${fid} GROUP BY i.id, i.nombre, il.tasa ORDER BY sum(il.monto) DESC, i.nombre`;
    const movimientos = await tx<{ tipo: string; documento: string; enlace: string; fecha: string; monto: string; numero: number | null; detalle: string | null }[]>`
      SELECT 'Cobro' AS tipo, 'Recibo ' || c.numero AS documento, '/cobros/' || c.numero AS enlace,
             to_char(c.fecha, 'YYYY-MM-DD') AS fecha, a.monto::text AS monto, c.numero,
             concat_ws(' · ', c.forma_pago, CASE WHEN c.retencion_itbis > 0 THEN 'ITBIS retenido ' || c.retencion_itbis END,
                       CASE WHEN c.retencion_isr > 0 THEN 'ISR retenido ' || c.retencion_isr END, c.referencia) AS detalle
        FROM aplicaciones_cobro a JOIN cobros c ON c.id = a.cobro_id WHERE a.factura_id = ${fid} AND NOT c.anulado
      UNION ALL
      SELECT 'Nota de crédito', n.ncf, '/facturas/' || n.id, to_char(n.fecha, 'YYYY-MM-DD'), n.total::text, NULL, NULL
        FROM facturas n WHERE n.factura_origen_id = ${fid} AND n.estado = 'emitida' AND NOT n.anulada
      ORDER BY 4`;
    const retenciones = (await listarRetenciones(tx, hoyISO())).map((r) => ({ id: r.id, nombre: r.nombre }));
    // Anticipos del cliente con saldo (bloque 2c), para aplicarlos a esta factura.
    const [{ cliente_id }] = await tx<{ cliente_id: string }[]>`SELECT cliente_id FROM facturas WHERE id = ${fid}`;
    const anticipos = (await listarAnticipos(tx, cliente_id)).filter((a) => !a.anulado && Number(a.saldo) > 0);
    const ecf = await emisorEcf(tx, id);
    // Emisión propia (entrega E2a): con certificado se puede generar el XML firmado de prueba. E3a: firma con el de quien lo genera
    // o, si no tiene uno, con el principal de la empresa.
    const mio = await miCertificado(tx, usuario.id);
    const firmaCon = mio ?? (await certificadoActivo(tx));
    const conCertificado = firmaCon !== null;
    const envios = await enviosDeFactura(tx, fid);
    return { f, desc, lineas, porImpuesto, movimientos, anticipos, retenciones, ecf, conCertificado, envios, firmaCon, propio: !!mio };
  });
  if (!datos) notFound();
  const { f, desc, lineas, porImpuesto, movimientos, anticipos, retenciones, ecf, conCertificado, envios, firmaCon, propio } = datos;
  // Cliente sin contabilidad (n.º 9): no hay pantalla de cobros; el cobro se anota aquí.
  const conCobros = puedeVer(pestanas, "/cobros");
  const borrador = f.estado === "borrador";
  // 3c: con un descuento sin autorizar la factura espera.
  const esperaDescuento = borrador && desc.estado === "pedido";
  const conDescuento = lineas.some((l) => Number(l.descuento) > 0);
  const restado = lineas.reduce((a, l) => a + Number(l.anticipo), 0); // lo ya facturado como anticipo
  const columnas = conDescuento ? 5 : 4;
  const esNota = f.tipo_ncf === "B04" || f.tipo_ncf === "E34";
  const electronica = esEcf(f.tipo_ncf);
  // Entrega E1: la empresa emite e-CF fuera del sistema; el borrador se registra con su e-NCF.
  const dondeEmite = dondeEmiteEcf(ecf);
  const ecfVigente = f.tipo_ncf !== "SC" && (ecf.emisor_ecf && (!ecf.ecf_desde || f.fecha >= ecf.ecf_desde));
  const simbolo = f.moneda === "USD" ? "US$" : "RD$";
  const saldo = Number(f.saldo ?? 0);
  const fueraDeCierre = !empresa.fecha_bloqueo || f.fecha > empresa.fecha_bloqueo;
  const propioConAprobacion = empresa.requiere_aprobacion && f.creado_por_id === usuario.id;
  // Prioridad 2.1: con el permiso «contabilizar» con aprobación no se emite directo: se pide la aprobación y se espera.
  const pideApr = conAprobacion.includes("contabilizar");
  const apr = borrador || f.anulada === false ? await conEmpresa(id, async (tx) => { const a = await aprobacionDe(tx, "factura", fid); return { a, h: a ? await historialDe(tx, a.id) : [] }; }) : { a: null, h: [] };
  const enEspera = apr.a?.estado === "pendiente";
  const titulo = esNota ? `Nota de crédito${electronica ? " electrónica" : ""}` : f.tipo_ncf === "SC" ? "Factura" : `Factura de ${NOMBRE_NCF[f.tipo_ncf].toLowerCase()}`;
  // WhatsApp (bloque 3c): las facturas de la empresa propia a sus clientes (igualas y demás servicios).
  const propia = (await misFirmas(usuario.id)).some((x) => x.empresa_propia_id === id);
  const cotejo = borrador && propia && !esNota && !paraClientes
    ? await conEmpresa(id, async (tx) => {
      const [x] = await tx<{ cliente_id: string }[]>`SELECT cliente_id FROM facturas WHERE id = ${fid}`;
      return cotejoDeCliente(tx, x.cliente_id, hoyISO());
    })
    : null;
  const whatsapp = propia && !borrador && !esNota && !f.anulada && puede(permisos, "exportar");
  // Correo (entrega A): toda factura o nota emitida y vigente, de la empresa propia o de un cliente; el historial siempre.
  const conCorreo = !borrador && !paraClientes && !registroDeCliente && puede(permisos, "exportar");
  // Abono al facturar (Prioridad 1.2): en las facturas en pesos de las empresas propias, con las cuentas de efectivo donde puede entrar.
  const conAbono = borrador && !registroDeCliente && !esNota && f.moneda === "DOP";
  // Devolver dinero con la nota de crédito (7b): solo en la contabilidad propia, en pesos y con algo ya cobrado.
  const puedeDevolver = !borrador && !registroDeCliente && !esNota && !f.anulada && f.moneda === "DOP" && !!f.asiento;
  const cuentasEfectivo = conAbono || puedeDevolver ? await conEmpresa(id, (tx) => tx<{ id: string; codigo: string; nombre: string }[]>`
    SELECT id, codigo, nombre FROM cuentas WHERE de_detalle AND activa AND codigo LIKE '1101%' ORDER BY codigo`) : [];
  const correo = conCorreo ? await conEmpresa(id, async (tx) => ({
    preparado: f.anulada ? null : await prepararCorreo(tx, id, f.id, await plantillaCorreo(empresa.firma_id)),
    enviados: await correosDe(tx, f.id),
  })) : null;
  const ultimoNoSalio = correo?.enviados[0]?.estado === "no_salio";

  const estadoTexto = borrador ? "Borrador" : f.anulada ? "Anulada" : "Emitida";
  const estadoTono = borrador ? "aviso" : f.anulada ? "peligro" : "ok";
  const identificador = f.tipo_ncf === "SC" ? (f.ncf ? `Factura n.º ${f.ncf}` : "Sin comprobante fiscal") : f.ncf ? `${electronica ? "e-NCF" : "NCF"} ${f.ncf}` : borrador ? "Sin NCF todavía" : "";

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, registroDeCliente ? { texto: "Facturas del cliente", href: `/e/${id}/facturas-subidas?estado=todas` } : { texto: "Facturas emitidas", href: `/e/${id}/facturas${borrador ? "?estado=borradores" : ""}` }, { texto: f.ncf ?? "Borrador" }]}
      titulo={`${borrador ? "Borrador · " : ""}${titulo}`}
      descripcion={<>{f.cliente}{identificador && <> · {identificador}</>}</>}
      acciones={
        <>
          <Chip tono={estadoTono}>{estadoTexto}</Chip>
          {!borrador && <BotonImprimir />}
          {!esNota && !borrador && !f.anulada && saldo > 0 && puede(permisos, "contabilizar") && puedeVer(pestanas, "/cobros") && (
            <Link className="ui-boton primario" href={`/e/${id}/cobros/nuevo?factura=${f.id}`}><Icono nombre="mas" />Registrar cobro</Link>
          )}
          {f.asiento && puedeVer(pestanas, "/asientos") && <Link className="ui-boton" href={`/e/${id}/asientos/${f.asiento_id}`}>Ver asiento n.º {f.asiento}</Link>}
        </>
      }
    >
      <div className="no-imprimir" style={{ display: "grid", gap: 8, marginBottom: 12 }}>
        {sp.guardada && <p className="ui-nota ok">Borrador guardado. {f.tipo_ncf === "SC" ? "No tiene número ni asiento hasta que se emita." : "No tiene NCF ni asiento hasta que se emita."}</p>}
        {sp.emitida && !borrador && <p className="ui-nota ok">{esNota ? "Nota de crédito emitida" : "Factura emitida"} {f.tipo_ncf === "SC" ? "sin comprobante fiscal, n.º" : "con NCF"} {f.ncf}{f.asiento && <> y asiento n.º {f.asiento}</>}.</p>}
        {sp.anulada && <p className="ui-nota ok">Comprobante anulado.{f.tipo_ncf !== "SC" && " Va en el formato 608 del mes."}</p>}
        {sp.cobrado && <p className="ui-nota ok">Cobro (<Link href={`/e/${id}/cobros/${sp.cobrado}`}>recibo n.º {sp.cobrado}</Link>) registrado: va al 607 y al IT-1 con su fecha, forma y retenciones. El resto queda en cuentas por cobrar.</p>}
        {sp.cobro_anulado && <p className="ui-nota ok">Recibo n.º {sp.cobro_anulado} anulado.</p>}
        {f.anulada && (
          <p className="ui-nota aviso">
            Anulado{f.de_vendario ? " en Vendario" : ""}: {MOTIVOS_608[f.motivo_anulacion ?? ""] ?? f.motivo_anulacion}.{" "}
            {f.reverso ? `Se registró el asiento inverso n.º ${f.reverso}.` : f.asiento ? "El asiento también quedó anulado." : ""}
          </p>
        )}
      </div>

      <div className="ui-factura">
        <div className="ui-factura-contenido">
          {apr.a && <div className="no-imprimir"><EstadoAprobacion empresaId={id} aprobacion={apr.a} historial={apr.h} puedeAprobar={puede(permisos, "aprobar")} usuarioId={usuario.id} /></div>}
          {(f.anticipo_de || f.anticipo_factura_id) && (
            <p className="ui-nota no-imprimir">
              {f.anticipo_de
                ? <>Factura de anticipo.{f.final_id ? <> Ya se restó en la <Link href={`/e/${id}/facturas/${f.final_id}`}>factura final</Link>.</> : " La factura final, por el total del trabajo, lo restará sola."}</>
                : <>Factura final: resta el <Link href={`/e/${id}/facturas/${f.anticipo_factura_id}`}>anticipo ya facturado</Link>.</>}
            </p>
          )}
          {cotejo && !f.anticipo_de && (
            <section className="ui-panel">
              <header><h2>Cotejo con las condiciones del cliente</h2></header>
              <div className="ui-panel-cuerpo">
                <p style={{ margin: 0 }}>
                  Categoría: {cotejo.categoria ? CATEGORIAS[cotejo.categoria as keyof typeof CATEGORIAS] : "sin categoría"}
                  {cotejo.pactado && <> · iguala pactada RD${verMonto(cotejo.pactado)}</>}
                  {cotejo.lista && <> · de lista RD${verMonto(cotejo.lista)}</>}
                  {cotejo.descuento && <> · con descuento paga RD${verMonto(cotejo.descuento)}</>}
                  {cotejo.diaPago && <> · paga hasta el día {cotejo.diaPago}</>}
                </p>
                {cotejo.bajo && <p className="ui-nota aviso">La iguala pactada está por debajo del precio de su categoría.</p>}
                <p className="sub" style={{ marginBottom: 0 }}>Revisa que la factura coincida antes de emitirla.</p>
              </div>
            </section>
          )}
          {esperaDescuento && (
            <div className="ui-panel no-imprimir">
              <header><h2>Descuento esperando autorización</h2></header>
              <div className="cuerpo">
                <p style={{ marginTop: 0 }}>{desc.pedido_por ? `Lo pidió ${desc.pedido_por}` : "Pedido"}: {desc.motivo}. Mientras tanto la factura no se puede emitir.</p>
                {autorizaDescuentos ? (
                  <div className="fila">
                    <Formulario accion={resolverDescuento.bind(null, id, fid, true)} boton="Autorizar el descuento" className="fila"><span /></Formulario>
                    <Formulario accion={resolverDescuento.bind(null, id, fid, false)} boton="Rechazar (queda al precio completo)" className="fila"><span /></Formulario>
                  </div>
                ) : <p className="ui-nota">La dueña lo ve en «Por aprobar» y en sus pendientes.</p>}
              </div>
            </div>
          )}
          {autorizaDescuentos && desc.precio_motivo && <p className="ui-nota no-imprimir"><strong>Precio más alto que el de lista.</strong> Motivo: {desc.precio_motivo}. Solo lo ves tú; no sale en la factura.</p>}
          {borrador && desc.estado === "rechazado" && <p className="ui-nota aviso no-imprimir">{desc.resuelto_por ?? "La dueña"} no autorizó el descuento: la factura quedó al precio completo.</p>}
          {desc.estado === "autorizado" && <p className="ui-nota ok no-imprimir">Descuento autorizado por {desc.resuelto_por}.{desc.motivo ? ` Motivo: ${desc.motivo}.` : ""}</p>}
          {borrador && (
            <div className="ui-panel no-imprimir">
              <header><h2>Qué sigue con este borrador</h2></header>
              <div className="cuerpo">
                <div className="fila">
                  {puede(permisos, "registrar") && !enEspera && !f.anticipo_de && <Link className="ui-boton" href={`/e/${id}/facturas/${fid}/editar`}><Icono nombre="editar" />Editar</Link>}
                  {pideApr && !enEspera && !esperaDescuento && fueraDeCierre && (!electronica || f.ncf_externo) && (
                    <Formulario accion={emitirBorrador.bind(null, id, fid)} boton={apr.a?.estado === "devuelta" ? "Volver a pedir la aprobación" : "Pedir aprobación para emitir"} className="fila"><span /></Formulario>
                  )}
                  {puede(permisos, "contabilizar") && !propioConAprobacion && !esperaDescuento && fueraDeCierre && (!electronica || f.ncf_externo) && (
                    <Formulario accion={emitirBorrador.bind(null, id, fid)} boton={ecfVigente && !f.ncf_externo ? "Emitir con NCF de serie B" : "Emitir factura"} className="fila">
                      {conAbono ? <CamposAbono cuentas={cuentasEfectivo} /> : <span />}
                    </Formulario>
                  )}
                  {puede(permisos, "registrar") && !enEspera && (
                    <Formulario accion={descartarFactura.bind(null, id, fid)} boton="Descartar borrador" className="fila"><span /></Formulario>
                  )}
                </div>
                <div style={{ display: "grid", gap: 8, marginTop: 8 }}>
                  {propioConAprobacion && <p className="ui-nota">Este borrador lo registraste tú: en esta empresa debe emitirlo otra persona.</p>}
                  {!fueraDeCierre && <p className="ui-nota aviso">La fecha cae en un período cerrado: cámbiala para poder emitirla.</p>}
                  {ecfVigente && !electronica && !f.ncf_externo && (
                    <p className="ui-nota aviso">
                      Esta empresa emite factura electrónica{ecf.ecf_desde ? ` desde el ${verFecha(ecf.ecf_desde)}` : ""}: emítela en {dondeEmite} y regístrala abajo con su e-NCF.
                    </p>
                  )}
                </div>
              </div>
            </div>
          )}
          {borrador && !f.ncf_externo && ECF_DE[f.tipo_ncf] && puede(permisos, "contabilizar") && !propioConAprobacion && !esperaDescuento && fueraDeCierre && (
            <details className="ui-panel no-imprimir" open={ecfVigente || undefined}>
              <summary><strong>Registrar como e-CF emitida</strong> · si la emitiste en {dondeEmite}</summary>
              <div className="cuerpo">
                <p className="sub">
                  El sistema no envía nada a la DGII: guarda el e-NCF ({ECF_DE[f.tipo_ncf]}) para el IT-1, los reportes y los estados. La factura no va en el 607.
                  Después, adjunta abajo el PDF de la e-CF.
                </p>
                <Formulario accion={registrarEcf.bind(null, id, fid)} boton="Registrar e-CF emitida" className="fila">
                  <label style={{ flex: "1 1 200px" }}>e-NCF<input name="encf" required placeholder={`${ECF_DE[f.tipo_ncf]}0000000001`} maxLength={16} style={{ textTransform: "uppercase" }} /></label>
                  <label style={{ width: 170 }}>Código de seguridad<input name="ecf_codigo" maxLength={20} placeholder="Como sale en la factura" /></label>
                  <label>Fecha y hora de firma<input type="datetime-local" name="ecf_firmada" /></label>
                  {conAbono && <CamposAbono cuentas={cuentasEfectivo} />}
                </Formulario>
              </div>
            </details>
          )}

          <div className="documento">
            <div className="cabecera">
              <div>
                <h2>{empresa.nombre}</h2>
                {empresa.rnc && <div>RNC {empresa.rnc}</div>}
              </div>
              <div style={{ textAlign: "right" }}>
                <h2>{borrador ? `Borrador · ${titulo.toLowerCase()}` : titulo}{f.anulada && " (ANULADA)"}</h2>
                {f.ncf && electronica ? <>
                    <div>e-NCF <strong>{f.ncf}</strong></div>
                    {f.ecf_codigo && <div>Código de seguridad {f.ecf_codigo}</div>}
                    {f.ecf_firmada && <div>Firmada el {f.ecf_firmada}</div>}
                    <div className="sub" style={{ margin: 0 }}>e-CF emitida fuera del sistema</div>
                  </>
                  : f.tipo_ncf === "SC" ? <>{f.ncf && <div>N.º <strong>{f.ncf}</strong></div>}<div className="sub" style={{ margin: 0 }}>Sin comprobante fiscal</div></>
                  : f.ncf ? <><div>NCF <strong>{f.ncf}</strong></div>{f.ncf_vence ? <div>Válido hasta {verFecha(f.ncf_vence)}</div> : <div className="sub" style={{ margin: 0 }}>NCF del talonario del cliente</div>}</>
                  : f.ncf_externo ? <div className="sub" style={{ margin: 0 }}>Hecha fuera del sistema: al emitirla conserva el NCF {f.ncf_externo}</div>
                  : <div className="sub" style={{ margin: 0 }}>Sin NCF: se asigna al emitir ({f.tipo_ncf})</div>}
              </div>
            </div>
            <div className="cabecera">
              <dl>
                <dt>Cliente</dt><dd>{f.cliente}</dd>
                {f.rnc && <><dt>RNC / cédula</dt><dd>{f.rnc}</dd></>}
                {f.direccion && <><dt>Dirección</dt><dd>{f.direccion}</dd></>}
              </dl>
              <dl>
                <dt>Fecha</dt><dd>{verFecha(f.fecha)}</dd>
                {!esNota && <><dt>Vence</dt><dd>{verFecha(f.vence)}</dd></>}
                {esNota && f.origen_ncf && <><dt>NCF modificado</dt><dd><Link href={`/e/${id}/facturas/${f.origen_id}`}>{f.origen_ncf}</Link></dd></>}
                <dt>Moneda</dt><dd>{f.moneda}{f.moneda === "USD" && ` (tasa ${Number(f.tasa).toFixed(2)})`}</dd>
              </dl>
            </div>
            <div className="tabla-envoltura">
              <table>
                <thead><tr><th>Descripción</th><th className="num">Cantidad</th><th className="num">Precio</th>{conDescuento && <th className="num">Descuento</th>}<th>Impuestos</th><th className="num">Importe</th></tr></thead>
                <tbody>
                  {lineas.map((l, i) => (
                    <tr key={i}>
                      <td>{l.descripcion}{l.unidad && <span className="sub no-imprimir" style={{ margin: 0, display: "block" }}>Unidad: {l.unidad}</span>}</td>
                      <td className="num">{Number(l.cantidad).toLocaleString("es-DO", { maximumFractionDigits: 4 })}</td>
                      <td className="num">{verMonto(l.precio)}</td>
                      {conDescuento && <td className="num">{Number(l.descuento) > 0 ? `-${verMonto(l.descuento)}` : ""}</td>}
                      <td>{l.impuestos}</td>
                      <td className="num">{verMonto(Number(l.subtotal) + Number(l.anticipo))}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  {restado > 0 && <tr><td colSpan={columnas}>Menos anticipo ya facturado{f.anticipo_ncf && ` (${f.anticipo_ncf})`}</td><td className="num">-{verMonto(restado)}</td></tr>}
                  <tr><td colSpan={columnas}>Subtotal</td><td className="num">{verMonto(f.subtotal)}</td></tr>
                  {porImpuesto.filter((p) => Number(p.monto) > 0).map((p) => (
                    <tr key={p.id}><td colSpan={columnas}>{p.nombre}</td><td className="num">{verMonto(p.monto)}</td></tr>
                  ))}
                  <tr><td colSpan={columnas}>Total {simbolo}</td><td className="num">{verMonto(f.total)}</td></tr>
                </tfoot>
              </table>
            </div>
            {f.notas && <p>{f.notas}</p>}
          </div>

          {!conCobros && !esNota && !borrador && !f.anulada && saldo > 0 && puede(permisos, "contabilizar") && (
            <div className="no-imprimir">
              <PagoEnDocumento tipo="cobro" accion={cobrarFactura.bind(null, id, f.id)} saldo={f.saldo ?? "0.00"} moneda={f.moneda} retenciones={retenciones} />
            </div>
          )}
          {!esNota && !borrador && (
            <div className="no-imprimir">
              <Panel titulo="Cobros y notas de crédito">
                <div className="ui-tabla">
                  <table>
                    <tbody>
                      {movimientos.map((m, i) => (
                        <tr key={i}>
                          <td>{verFecha(m.fecha)}</td>
                          <td>
                            {m.tipo} {conCobros || m.numero === null ? <Link href={`/e/${id}${m.enlace}`}>{m.documento}</Link> : m.documento}
                            {!conCobros && m.detalle && <div className="sub" style={{ margin: 0 }}>{conNombreDeForma(m.detalle, FORMAS_COBRO)}</div>}
                            {!conCobros && m.numero !== null && puede(permisos, "revertir") && (
                              <details><summary className="sub">Anular este cobro</summary>
                                <Formulario accion={anularCobroDeFactura.bind(null, id, f.id, m.numero)} boton="Anular el cobro" className="fila">
                                  <input name="motivo" required minLength={3} maxLength={300} placeholder="Motivo" aria-label="Motivo" />
                                </Formulario>
                              </details>
                            )}
                          </td>
                          <td className="num">{verMonto(m.monto)}</td>
                        </tr>
                      ))}
                      {movimientos.length === 0 && <tr><td>Sin cobros todavía.</td></tr>}
                    </tbody>
                    {!f.anulada && <tfoot><tr><td colSpan={2}>Saldo pendiente {simbolo}</td><td className="num">{verMonto(f.saldo)}</td></tr></tfoot>}
                  </table>
                </div>
              </Panel>
            </div>
          )}

          {!borrador && !f.anulada && puedeOPide(permisos, conAprobacion, "revertir") && (
            <div className="no-imprimir" style={{ display: "grid", gap: 14 }}>
              {!esNota && f.tipo_ncf !== "SC" && (saldo > 0 || (puedeDevolver && cuentasEfectivo.length > 0)) && (
                <Panel titulo={`Nota de crédito (${electronica ? "E34" : ecfVigente ? "E34 o B04" : "B04"})`}>
                  <p className="sub">
                    Para descuentos, devoluciones o corregir un monto. Rebaja el saldo de esta factura (pendiente: {simbolo} {verMonto(f.saldo)}) y usa la tasa de impuesto de la factura.
                    {puedeDevolver && " Si el monto pasa de lo pendiente, la diferencia se le devuelve al cliente desde la cuenta que elijas."}
                    {electronica ? ` Por ser electrónica, la nota es una E34: emítela en ${dondeEmite} y escribe aquí su e-NCF.`
                      : ecfVigente ? ` Si la emitiste como e-CF en ${dondeEmite}, escribe su e-NCF (E34); si lo dejas vacío, toma un B04 del rango.` : ""}
                  </p>
                  <Formulario accion={crearNotaCredito.bind(null, id, f.id)} boton={electronica ? "Registrar nota de crédito E34" : "Emitir nota de crédito"} className="fila">
                    <label>Fecha<input type="date" name="fecha" defaultValue={hoyISO() < f.fecha ? f.fecha : hoyISO()} min={f.fecha} required /></label>
                    <label style={{ width: 160 }}>Monto sin impuestos<input name="subtotal" inputMode="decimal" required /></label>
                    <label>Impuesto
                      <select name="impuesto" defaultValue={porImpuesto[0]?.id}>
                        {porImpuesto.map((p) => <option key={p.id} value={p.id}>{p.nombre} ({verPorcentaje(p.tasa)})</option>)}
                      </select>
                    </label>
                    <label style={{ flex: "1 1 240px" }}>Motivo<input name="motivo" required placeholder="Descuento acordado, devolución…" /></label>
                    {puedeDevolver && (
                      <label style={{ flex: "1 1 240px" }}>Si hay que devolver dinero, ¿de dónde sale?
                        <select name="devolver_desde" defaultValue="">
                          <option value="">No se devuelve dinero</option>
                          {cuentasEfectivo.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                        </select>
                      </label>
                    )}
                    {(electronica || ecfVigente) && <>
                      <label style={{ flex: "1 1 180px" }}>e-NCF de la nota{!electronica && " (si es E34)"}<input name="encf" required={electronica} placeholder="E340000000001" maxLength={16} style={{ textTransform: "uppercase" }} /></label>
                      <label style={{ width: 160 }}>Código de seguridad<input name="ecf_codigo" maxLength={20} /></label>
                      <label>Fecha y hora de firma<input type="datetime-local" name="ecf_firmada" /></label>
                    </>}
                  </Formulario>
                </Panel>
              )}
              <Panel titulo="Anular comprobante">
                {paraClientes ? (
                  <p className="sub">Anular un comprobante lo hace Empire. Si hay que anularlo, pídelo en Mis solicitudes con el número del comprobante.</p>
                ) : fueraDeCierre ? (
                  <>
                    <p className="sub">
                      {electronica
                        ? `Una e-CF no se anula con el 608${esNota ? "" : ": ante la DGII se corrige con una nota de crédito E34 (o con la anulación del Facturador o del proveedor)"}. Anúlala aquí solo si se registró por error. `
                        : f.tipo_ncf === "SC" ? `La factura queda anulada${f.asiento ? " y su asiento también" : ""}. ` : `El NCF queda anulado (va en el 608)${f.asiento ? " y su asiento también" : ""}. `}
                      {esNota ? "" : "Solo se puede si no tiene cobros ni notas de crédito vigentes."}
                    </p>
                    <Formulario accion={anularComprobante.bind(null, id, f.id)} boton="Anular comprobante" className="fila">
                      <label style={{ flex: "1 1 300px" }}>Motivo (608)
                        <select name="motivo" defaultValue="04">
                          {Object.entries(MOTIVOS_608).map(([k, v]) => <option key={k} value={k}>{k} · {v}</option>)}
                        </select>
                      </label>
                    </Formulario>
                  </>
                ) : <p className="sub">Este comprobante está en un período cerrado y no se puede anular.</p>}
              </Panel>
            </div>
          )}

          {!registroDeCliente && !borrador && !esNota && !f.anulada && f.moneda === "DOP" && saldo > 0 && anticipos.length > 0 && puede(permisos, "contabilizar") && (
            <div className="no-imprimir">
              <Panel titulo="Aplicar anticipo">
                <p className="sub">El cliente tiene anticipos sin aplicar. Al aplicarlo se rebaja el saldo de esta factura con un cobro desde «Anticipos de clientes».</p>
                <Formulario accion={aplicarAnticipoAccion.bind(null, id, f.id)} boton="Aplicar anticipo" className="fila">
                  <label style={{ flex: "2 1 240px" }}>Anticipo
                    <select name="anticipo" defaultValue={anticipos[0].id}>
                      {anticipos.map((a) => <option key={a.id} value={a.id}>N.º {a.numero} del {verFecha(a.fecha)} · saldo RD${verMonto(a.saldo)}</option>)}
                    </select>
                  </label>
                  <label style={{ width: 150 }}>Monto<input name="monto" inputMode="decimal" defaultValue={Math.min(saldo, Number(anticipos[0].saldo)).toFixed(2)} required /></label>
                  <label>Fecha<input type="date" name="fecha" defaultValue={hoyISO() < f.fecha ? f.fecha : hoyISO()} min={f.fecha} required /></label>
                </Formulario>
              </Panel>
            </div>
          )}

          {!registroDeCliente && !esNota && f.moneda === "DOP" && puede(permisos, "registrar") && (
            <details className="ui-panel no-imprimir">
              <summary><strong>Repetir esta factura</strong> · crear una plantilla recurrente</summary>
              <div className="cuerpo">
                <p className="sub">
                  La plantilla copia el cliente, las líneas y los impuestos de esta factura y prepara un borrador cada vez que toca
                  (o cuando lo pidas, si es «a solicitud»). Se ve en <Link href={`/e/${id}/recurrentes`}>Facturas recurrentes</Link>.
                </p>
                <Formulario accion={crearRecurrente.bind(null, id, f.id)} boton="Crear plantilla" className="fila">
                  <label style={{ flex: "2 1 220px" }}>Nombre<input name="nombre" required maxLength={120} placeholder="Ej.: Alquiler mensual del local" /></label>
                  <label>Frecuencia
                    <select name="frecuencia" defaultValue="mensual">
                      {Object.entries(FRECUENCIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                    </select>
                  </label>
                  <label>Próxima factura<input type="date" name="proxima" defaultValue={hoyISO()} /></label>
                  <label>Hasta (opcional)<input type="date" name="hasta" /></label>
                </Formulario>
              </div>
            </details>
          )}

          {!registroDeCliente && (conCertificado || envios.length > 0) && ["B01", "B02", "B04", "E31", "E32", "E34"].includes(f.tipo_ncf) && puede(permisos, "contabilizar") && (
            <details className="ui-panel no-imprimir" id="ecf" open={!!sp.xml || undefined}>
              <summary><strong>Factura electrónica · XML de prueba</strong> · armado y firmado por el sistema</summary>
              <div className="cuerpo">
                <p className="sub">
                  Arma esta factura como e-CF en el formato de la DGII y la firma con {firmaCon
                    ? <>{propio ? "tu certificado" : "el certificado principal de la empresa"} ({firmaCon.titular})</>
                    : <>tu certificado (súbelo en <Link href={`/e/${id}/certificado`}>Mi certificado</Link>)</>}.
                  Es una prueba: usa el siguiente número del rango electrónico sin tomarlo, no se envía a la DGII y no cambia la factura.
                </p>
                {conCertificado && <Formulario accion={generarXmlPrueba.bind(null, id, f.id)} boton="Generar el XML firmado de prueba" className="fila"><span /></Formulario>}
                {envios.length > 0 && (
                  <div className="ui-tabla" style={{ marginTop: 12 }}>
                    <table>
                      <thead><tr><th>Cuándo</th><th>e-NCF</th><th>Código de seguridad</th><th>Firmado</th><th>Quién y con qué certificado</th><th>Estado</th><th /></tr></thead>
                      <tbody>
                        {envios.map((x) => (
                          <tr key={x.id} className={sp.xml === x.id ? "resaltada" : undefined}>
                            <td>{fechaHora(x.creado_en)}</td><td>{x.encf}{x.prueba && <span className="sub"> · prueba</span>}</td>
                            <td><code>{x.codigo_seguridad}</code></td><td>{x.fecha_firma}</td>
                            <td>{x.usuario ?? "—"}{x.firmante && <span className="sub"> · certificado de {x.firmante}</span>}</td>
                            <td>{x.estado === "firmado" ? "Firmado, sin enviar" : x.estado}</td>
                            <td>{puede(permisos, "exportar") && <a href={`/e/${id}/facturas/${f.id}/ecf/${x.id}`}>Descargar XML</a>}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </details>
          )}

          <div className="no-imprimir" style={{ display: "grid", gap: 14 }}>
            <DocumentosSoporte empresaId={id} entidad="factura" entidadId={fid} retirables={borrador}
              puedeAdjuntar={puede(permisos, "adjuntar") && !f.anulada} />
            {puede(permisos, "auditoria") && (
              <Panel titulo="Historial de cambios">
                <HistorialRegistro empresaId={id} registroId={fid} />
              </Panel>
            )}
          </div>
        </div>

        <aside className="ui-lateral no-imprimir" aria-label="Resumen de la factura">
          <div className="ui-panel ui-resumen">
            <header><h2>Resumen</h2><Chip tono={estadoTono}>{estadoTexto}</Chip></header>
            <div className="cuerpo">
              <dl>
                <dt>Cliente</dt><dd>{f.cliente}</dd>
                <dt>Fecha</dt><dd>{verFecha(f.fecha)}</dd>
                {!esNota && <><dt>Vence</dt><dd>{verFecha(f.vence)}</dd></>}
                <dt>Subtotal</dt><dd>{verMonto(f.subtotal)}</dd>
                <dt>ITBIS</dt><dd>{verMonto(f.itbis)}</dd>
                {Number(f.otros_impuestos) > 0 && <><dt>Otros cargos</dt><dd>{verMonto(f.otros_impuestos)}</dd></>}
              </dl>
              <dl className="total"><dt>Total {simbolo}</dt><dd>{verMonto(f.total)}</dd></dl>
              {!esNota && !borrador && !f.anulada && (
                <dl style={{ marginTop: 8 }}><dt>Saldo pendiente</dt><dd><strong>{simbolo} {verMonto(f.saldo)}</strong></dd></dl>
              )}
              <p className="sub" style={{ marginTop: 12, fontSize: ".85rem" }}>
                Registrada por {f.creado_por ?? "—"}{f.emitida_en && <> · emitida por {f.emitida_por} el {fechaHora(f.emitida_en)}</>}
              </p>
            </div>
          </div>
          {whatsapp && (
            <Panel titulo="Enviar al cliente">
              <div className="fila">
                <EnviarWhatsApp empresaId={id} clave={f.acuerdo_id ? "cobro_iguala" : "envio_factura"} docRef={{ tipo: "factura", id: f.id }} />
                {saldo > 0 && f.vence < hoyISO() && (
                  <EnviarWhatsApp empresaId={id} clave="pago_atrasado" docRef={{ tipo: "factura", id: f.id }} etiqueta="Recordar el pago atrasado" />
                )}
              </div>
            </Panel>
          )}
          {correo && (correo.preparado || correo.enviados.length > 0) && (
            <details className="ui-panel" open={ultimoNoSalio || undefined}>
              <summary>
                <strong>Enviar por correo</strong>
                {correo.enviados.length > 0 && <span className="sub"> · {correo.enviados[0].estado === "enviado" ? `enviada el ${fechaHora(correo.enviados[0].en)}` : "el último envío no salió"}</span>}
              </summary>
              <div className="cuerpo">
                {ultimoNoSalio && <p className="ui-nota aviso">No salió: {correo.enviados[0].error} Revisa y vuelve a enviarla.</p>}
                {correo.preparado && (
                  <Formulario accion={enviarFacturaPorCorreo.bind(null, id, f.id)} boton={correo.enviados.length ? "Enviar de nuevo" : "Enviar con el PDF adjunto"}>
                    <label>Para (uno o varios, separados por coma)
                      <input name="para" type="text" inputMode="email" defaultValue={correo.preparado.para} required maxLength={600} placeholder="correo@cliente.com" />
                    </label>
                    {!correo.preparado.para && <p className="sub" style={{ margin: 0 }}>{correo.preparado.cliente} no tiene correo en Clientes: escríbelo aquí (o guárdalo en su ficha para la próxima).</p>}
                    <label>Asunto<input name="asunto" defaultValue={correo.preparado.asunto} required maxLength={200} /></label>
                    <label>Texto<textarea name="texto" rows={5} defaultValue={correo.preparado.texto} required maxLength={4000} /></label>
                    <p className="sub" style={{ margin: 0 }}>
                      {propia
                        ? "Sale con la marca de Empire y el PDF de la factura adjunto."
                        : `Sale a nombre de ${empresa.nombre}, sin la marca de Empire, con el PDF adjunto.`}
                      {correo.preparado.emisor.correo
                        ? ` Si el cliente responde, la respuesta llega a ${correo.preparado.emisor.correo}.`
                        : " La ficha no tiene correo: si el cliente responde, la respuesta llega al correo del sistema. Agrégalo en Ficha de la empresa › Datos generales."}
                      {" "}El texto predeterminado («Correo: envío de factura») se cambia en Contabilidad Empire › Mensajes de cobro.
                    </p>
                  </Formulario>
                )}
                {correo.enviados.length > 0 && (
                  <div className="ui-tabla" style={{ marginTop: 12 }}>
                    <table>
                      <thead><tr><th>Cuándo</th><th>Para</th><th>Quién</th><th>Estado</th></tr></thead>
                      <tbody>
                        {correo.enviados.map((c) => (
                          <tr key={c.id}>
                            <td>{fechaHora(c.en)}</td><td>{c.para}</td><td>{c.por ?? ""}</td>
                            <td className={c.estado === "no_salio" ? "error" : undefined}>{c.estado === "enviado" ? "Enviado" : `No salió${c.error ? `: ${c.error}` : ""}`}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </details>
          )}
        </aside>
      </div>
    </Pagina>
  );
}
