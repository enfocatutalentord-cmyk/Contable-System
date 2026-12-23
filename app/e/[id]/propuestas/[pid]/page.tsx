import Link from "next/link";
import { notFound } from "next/navigation";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa, esUuid, misFirmas } from "@/lib/acceso";
import { clientesDeFirma } from "@/lib/firma";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { listarAnticipos } from "@/lib/anticipos";
import { cantidadTexto } from "@/lib/calculos";
import { conEmpresa, conEmpresas } from "@/lib/db";
import { rastroDePropuestas } from "@/lib/propuestas-flujo";
import { listarImpuestos } from "@/lib/fiscal";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { aLinea, cotizacionesGuardadas, descuentoAEmprendedor, ESTADOS_PROPUESTA, lineasDe, montoAnticipo, totalesPropuesta, type CotizacionGuardada } from "@/lib/propuestas";
import { datosFormulario } from "../../facturas/datos-formulario";
import {
  aceptarPropuestaAccion, cambiarEstadoPropuesta, duplicarPropuestaAccion, facturarAnticipoPropuestaAccion, guardarCotizacionEnExpediente, guardarPropuestaAccion,
  propuestaAFactura, propuestaAIguala, rechazarPropuestaAccion,
} from "../../propuestas-acciones";
import { FormularioPropuesta } from "../formulario-propuesta";

export const metadata = { title: "Propuesta · Empire Tax & Legal" };

export default async function Propuesta({ params, searchParams }: {
  params: Promise<{ id: string; pid: string }>; searchParams: Promise<{ editar?: string }>;
}) {
  const { id, pid } = await params;
  const { editar } = await searchParams;
  if (!esUuid(pid)) notFound();
  const { permisos, usuario, adminFirma } = await accesoEmpresa(id);
  const propia = (await misFirmas(usuario.id)).some((x) => x.empresa_propia_id === id); // WhatsApp (bloque 3c)
  const hoy = hoyISO();
  const r = await conEmpresa(id, async (tx) => {
    const [p] = await tx<{
      numero: number; cliente_id: string; cliente: string; categoria: string | null; rnc: string | null; fecha: string; valida_hasta: string; estado: string; requisitos: string | null; procedimiento: string | null; etapas: string | null;
      anticipo_pct: string; forma_pago: string | null; entrega: string | null; notas: string | null; factura_id: string | null; acuerdo_id: string | null; vinculada: string | null; motivo_rechazo: string | null;
    }[]>`
      SELECT p.numero, p.cliente_id, c.nombre AS cliente, categoria_vigente(c) AS categoria, c.rnc, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, to_char(p.valida_hasta, 'YYYY-MM-DD') AS valida_hasta,
             p.estado, p.requisitos, p.procedimiento, p.etapas, p.anticipo_pct::text, p.forma_pago, to_char(p.entrega, 'YYYY-MM-DD') AS entrega, p.notas, p.factura_id, p.acuerdo_id, c.empresa_vinculada_id AS vinculada, p.motivo_rechazo
        FROM propuestas p JOIN clientes c ON c.id = p.cliente_id WHERE p.id = ${pid}`;
    if (!p) return null;
    const lineas = await lineasDe(tx, pid);
    const impuestos = new Map((await listarImpuestos(tx)).map((i) => [i.id, i]));
    const anticipos = (await listarAnticipos(tx, p.cliente_id)).filter((a) => !a.anulado);
    return { p, lineas, impuestos, anticipos, form: editar ? await datosFormulario(tx, hoy) : null };
  });
  if (!r) notFound();
  const { p, lineas, impuestos } = r;
  // Cotización en el expediente del cliente (su empresa en la firma): solo si el cliente está enlazado y esta persona lo ve.
  let cotizaciones: CotizacionGuardada[] = [];
  let puedeGuardarCotizacion = false;
  if (propia && p.vinculada && p.estado !== "borrador") {
    const firma = (await misFirmas(usuario.id)).find((x) => x.empresa_propia_id === id);
    if (firma && (await clientesDeFirma(firma.id, usuario.id, firma.administrador)).some((c) => c.id === p.vinculada)) {
      const acc = await accesoEmpresa(p.vinculada);
      puedeGuardarCotizacion = puede(permisos, "exportar") && puede(acc.permisos, "adjuntar");
      cotizaciones = await conEmpresa(p.vinculada, (tx) => cotizacionesGuardadas(tx, p.vinculada!, p.numero));
    }
  }
  const t = totalesPropuesta(lineas.map(aLinea), impuestos);
  const anticipo = montoAnticipo(t.total, p.anticipo_pct);
  const abierta = p.estado === "borrador" || p.estado === "enviada";
  const vencida = abierta && p.valida_hasta < hoy;
  const registra = puede(permisos, "registrar");
  const deEsta = r.anticipos.filter((a) => a.propuesta === p.numero);
  const rastro = (await conEmpresas((tx, en) => rastroDePropuestas(tx, en, id, [{ id: pid, vinculada: p.vinculada }]))).get(pid)!;
  const conAnticipo = Number(p.anticipo_pct) > 0 && Number(p.anticipo_pct) < 100;

  if (r.form && abierta && registra) {
    return (
      <Pagina
        migas={[{ texto: "Facturación" }, { texto: "Propuestas", href: `/e/${id}/propuestas` }, { texto: `n.º ${p.numero}`, href: `/e/${id}/propuestas/${pid}` }, { texto: "Editar" }]}
        titulo={`Editar propuesta n.º ${p.numero}`}
      >
        <FormularioPropuesta accion={guardarPropuestaAccion.bind(null, id, pid)} clientes={r.form.clientes} servicios={r.form.servicios}
          impuestos={r.form.impuestos} impuestoPorDefecto={r.form.impuestoPorDefecto} unidades={r.form.unidades} hoy={hoy}
          inicial={{
            cliente: p.cliente_id, fecha: p.fecha, validaHasta: p.valida_hasta, requisitos: p.requisitos ?? "", procedimiento: p.procedimiento ?? "", etapas: p.etapas ?? "", anticipo: String(Number(p.anticipo_pct)),
            formaPago: p.forma_pago ?? "", entrega: p.entrega ?? "", notas: p.notas ?? "",
            lineas: lineas.map((l) => ({
              servicioId: l.servicio_id ?? "", descripcion: l.descripcion, cantidad: String(Number(l.cantidad)), precio: l.precio_lista,
              descuento: Number(l.descuento) ? l.descuento : "", impuesto: l.impuesto_id, adicional: l.impuesto_adicional_id ?? "", unidad: l.unidad_id ?? "",
            })),
          }} />
      </Pagina>
    );
  }

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Propuestas", href: `/e/${id}/propuestas` }, { texto: `n.º ${p.numero}` }]}
      titulo={`Propuesta n.º ${p.numero}`}
      descripcion={<>
        {p.cliente}{p.rnc && ` · RNC ${p.rnc}`} · {verFecha(p.fecha)} · válida hasta {verFecha(p.valida_hasta)} ·{" "}
        <Chip tono={vencida || p.estado === "rechazada" ? "peligro" : p.estado === "aceptada" ? "ok" : p.estado === "enviada" ? "info" : "aviso"}>{vencida ? "Vencida" : ESTADOS_PROPUESTA[p.estado]}</Chip>
      </>}
      acciones={<>
        {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/propuesta?id=${pid}`} />}
        {registra && <Formulario accion={duplicarPropuestaAccion.bind(null, id, pid)} boton="Duplicar" className="fila boton-chico"><span /></Formulario>}
        {abierta && registra && <Link className="ui-boton" href={`/e/${id}/propuestas/${pid}?editar=1`}>Editar</Link>}
      </>}
    >
      <div className="ui-pila">
        {descuentoAEmprendedor(p.categoria, lineas) && (
          <p className="ui-nota aviso">Este cliente es Emprendedor: la lista de precios dice que su precio es fijo, sin negociación. Esta propuesta tiene descuento.</p>
        )}
        {propia && p.estado !== "rechazada" && puede(permisos, "exportar") && (
          <div><EnviarWhatsApp empresaId={id} clave="propuesta" docRef={{ tipo: "propuesta", id: pid }} /></div>
        )}

        {rastro.origen !== "Directa" && rastro.empresaId && (
          <p className="ui-nota">Viene de: <Link href={rastro.tramiteId && rastro.origen === "Trámite" ? `/e/${rastro.empresaId}/solicitudes/${rastro.solicitudId}`
            : rastro.formularioId ? `/e/${rastro.empresaId}/solicitudes/levantamiento/${rastro.formularioId}` : `/e/${rastro.empresaId}/solicitudes/${rastro.solicitudId}`}>
            {rastro.origen === "Levantamiento" ? "un levantamiento" : rastro.origen === "Trámite" ? "un trámite" : "una solicitud"}</Link></p>
        )}
        <Panel titulo="Servicios">
          <div className="ui-tabla">
        <table>
          <thead><tr><th>Servicio</th><th className="num">Cantidad</th><th className="num">Precio de lista</th><th className="num">Descuento</th><th className="num">Precio final</th></tr></thead>
          <tbody>
            {lineas.map((l, i) => {
              const x = aLinea(l);
              return (
                <tr key={i}>
                  <td>{l.descripcion}</td>
                  <td className="num">{Number(cantidadTexto(x.cantidad)).toLocaleString("es-DO", { maximumFractionDigits: 4 })}</td>
                  <td className="num">{verMonto(l.precio_lista)}</td>
                  <td className="num">{verMonto(l.descuento, true) || "—"}</td>
                  <td className="num">{verMonto(deCentavos(x.precioLista - x.descuento))}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot>
            <tr><td colSpan={2}>Totales</td><td className="num">{verMonto(t.lista)}</td><td className="num">{verMonto(t.descuento)}</td><td className="num">{verMonto(t.subtotal)}</td></tr>
            <tr><td colSpan={4}>Impuestos</td><td className="num">{verMonto(t.impuestos)}</td></tr>
            <tr><td colSpan={4}><strong>Total</strong></td><td className="num"><strong>{verMonto(t.total)}</strong></td></tr>
          </tfoot>
        </table>
          </div>
          <dl className="ui-datos" style={{ marginTop: 14 }}>
            <dt>Anticipo</dt><dd>{Number(p.anticipo_pct)} % · RD${verMonto(anticipo)}</dd>
            <dt>Forma de pago</dt><dd>{p.forma_pago ?? "—"}</dd>
            <dt>Entrega estimada</dt><dd>{p.entrega ? verFecha(p.entrega) : "—"}</dd>
          </dl>
        </Panel>

        {(p.procedimiento || p.etapas) && (
          <Panel titulo="Cómo se hace el trabajo">
            {p.procedimiento && <p style={{ whiteSpace: "pre-wrap", marginTop: 0 }}>{p.procedimiento}</p>}
            {p.etapas && <ol style={{ margin: 0, paddingLeft: 20 }}>{p.etapas.split("\n").filter((x) => x.trim()).map((x, i) => <li key={i}>{x}</li>)}</ol>}
          </Panel>
        )}

        {(p.requisitos || p.notas) && (
          <Panel titulo={p.requisitos ? "Requisitos" : "Notas"}>
            {p.requisitos && <p style={{ whiteSpace: "pre-wrap", marginTop: 0 }}>{p.requisitos}</p>}
            {p.notas && <p className="sub" style={{ whiteSpace: "pre-wrap", margin: 0 }}>{p.notas}</p>}
          </Panel>
        )}

        {propia && p.vinculada && p.estado !== "borrador" && (cotizaciones.length > 0 || puedeGuardarCotizacion) && (
          <Panel titulo="Cotización en el expediente del cliente">
          <p className="sub">La propuesta en PDF, tal como está hoy, se guarda en la carpeta <strong>06 · Solicitudes</strong> del expediente de {p.cliente}. Cada vez que se guarda queda una copia nueva.</p>
          <ul style={{ margin: "0 0 10px", paddingLeft: 18 }}>
            {cotizaciones.map((g) => (
              <li key={g.id}>
                <a href={`/e/${p.vinculada}/documentos/${g.id}`} target="_blank" rel="noreferrer">{g.descripcion.replace("Cotización · ", "")}</a>
                <span className="sub"> · guardada por {g.quien}, {g.subido_en.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" })}</span>
              </li>
            ))}
            {cotizaciones.length === 0 && <li className="sub">Todavía no se ha guardado.</li>}
          </ul>
          {puedeGuardarCotizacion && <Formulario accion={guardarCotizacionEnExpediente.bind(null, id, pid)} boton="Guardar la cotización en el expediente" className="fila"><span /></Formulario>}
          <p style={{ margin: "8px 0 0" }}><Link href={`/e/${p.vinculada}/expediente`}>Abrir el expediente del cliente</Link></p>
          </Panel>
        )}

        {puede(permisos, "exportar") && (
          <details className="ui-panel">
            <summary><strong>Vista previa del PDF</strong></summary>
            <iframe title={`PDF de la propuesta n.º ${p.numero}`} src={`/e/${id}/exportar/propuesta?id=${pid}&formato=pdf&ver=1`} loading="lazy" style={{ width: "100%", height: 560, border: 0 }} />
          </details>
        )}

        {registra && (
          <Panel titulo="Siguiente paso">
          {abierta && (
            <div className="fila">
              {p.estado === "borrador" && <Formulario accion={cambiarEstadoPropuesta.bind(null, id, pid, "enviada")} boton="Marcar como enviada" className="fila"><span /></Formulario>}
            </div>
          )}
          {abierta && (
            <>
              <details style={{ marginTop: 10 }}>
                <summary>El cliente la aceptó</summary>
                <Formulario accion={aceptarPropuestaAccion.bind(null, id, pid)} boton="Marcar como aceptada" className="formulario">
                  {p.vinculada && !rastro.solicitudId && (
                    <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="abrir" value="1" defaultChecked style={{ minHeight: 0 }} /> Abrir la solicitud del trabajo (desde ella se puede crear el trámite)</label>
                  )}
                  {conAnticipo && puede(permisos, "registrar") && (
                    <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="anticipo" value="1" defaultChecked style={{ minHeight: 0 }} /> Preparar la factura del anticipo ({Number(p.anticipo_pct)} %)</label>
                  )}
                  <p className="sub" style={{ margin: 0 }}>Si el cliente era un prospecto, pasa a ser cliente. Para una iguala, desmarca el anticipo.</p>
                </Formulario>
              </details>
              <details style={{ marginTop: 10 }}>
                <summary>La rechazó</summary>
                <Formulario accion={rechazarPropuestaAccion.bind(null, id, pid)} boton="Marcar como rechazada" className="formulario">
                  <label>Por qué la rechazó<input name="motivo" maxLength={500} required /></label>
                  {rastro.solicitudId && <p className="sub" style={{ margin: 0 }}>Su solicitud queda «Descartada por el cliente».</p>}
                </Formulario>
              </details>
            </>
          )}
          {p.estado === "aceptada" && !p.factura_id && !p.acuerdo_id && (
            <div className="fila">
              <Formulario accion={propuestaAFactura.bind(null, id, pid)} boton={rastro.anticipo ? "Crear la factura final (resta el anticipo)" : "Convertir en factura (por el total)"} className="fila"><span /></Formulario>
              {!rastro.anticipo && conAnticipo && <Formulario accion={facturarAnticipoPropuestaAccion.bind(null, id, pid)} boton={`Facturar el anticipo (${Number(p.anticipo_pct)} %)`} className="fila"><span /></Formulario>}
              {rastro.anticipo ? null : adminFirma ? (
                <Formulario accion={propuestaAIguala.bind(null, id, pid)} boton="Convertir en iguala" className="fila">
                  <label>Inicio del contrato<input type="date" name="inicio" defaultValue={hoy} required /></label>
                </Formulario>
              ) : <p className="sub">La iguala la crea una administradora.</p>}
            </div>
          )}
          {p.factura_id && <p>Facturada: <Link href={`/e/${id}/facturas/${p.factura_id}`}>ver la factura</Link>.</p>}
          {p.acuerdo_id && <p>Convertida en iguala: <Link href={`/e/${id}/igualas?editar=${p.acuerdo_id}`}>ver el acuerdo</Link>.</p>}
          {rastro.anticipo && <p>Anticipo facturado: <Link href={`/e/${id}/facturas/${rastro.anticipo.id}`}>{rastro.anticipo.ncf ?? "factura en borrador"}</Link>.</p>}
          {rastro.solicitudId && rastro.empresaId && <p>Trabajo: <Link href={`/e/${rastro.empresaId}/solicitudes/${rastro.solicitudId}`}>ver la solicitud</Link>.</p>}
          {p.estado === "rechazada" && <p className="sub">El cliente la rechazó{p.motivo_rechazo && `: ${p.motivo_rechazo}`}.</p>}
          {p.estado !== "rechazada" && !rastro.anticipo && !p.factura_id && anticipo > 0n && puede(permisos, "contabilizar") && (
            <p>
              <Link className="ui-boton" href={`/e/${id}/anticipos?propuesta=${pid}&cliente=${p.cliente_id}&monto=${deCentavos(anticipo)}`}>
                Ya pagó sin factura: registrar RD${verMonto(anticipo)}
              </Link>
            </p>
          )}
          {deEsta.length > 0 && (
            <p className="sub">Anticipos de esta propuesta: {deEsta.map((a) => `n.º ${a.numero} por RD$${verMonto(a.monto)} (saldo RD$${verMonto(a.saldo)})`).join(" · ")}</p>
          )}
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
