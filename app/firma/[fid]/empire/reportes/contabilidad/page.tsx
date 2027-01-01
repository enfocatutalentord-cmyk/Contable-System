import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { cuentasContra } from "@/lib/deuda-asiento";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { periodoReporte, reporteEmpire, revisionContable } from "@/lib/reportes-empire";
import { asentarDeudaAccion, deudaRegistradaAccion } from "../../../../reportes-empire-acciones";

export const metadata = { title: "Contabilidad: reportes · Empire Tax & Legal" };

// Reportes de Empire (reconstrucción 4c): quiénes deben, qué hay que pagar, en qué se gastó, los estados financieros y la revisión de que
// todo tenga su asiento. Solo quien ve el negocio.
export default async function ReportesEmpire({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; periodo?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma } = await accesoFirma(fid, true, true);
  const hoy = hoyISO();
  const p = periodoReporte(sp.mes, sp.periodo, hoy);
  const propia = firma.empresa_propia_id;
  const migas = [{ texto: "Contabilidad" }, { texto: "Reportes", href: `/firma/${fid}/empire/reportes` }, { texto: "Contabilidad" }];

  if (!propia) {
    return (
      <Pagina migas={migas} titulo="Reporte de contabilidad">
        <p className="ui-nota aviso">Primero marca la empresa que factura a los clientes de la firma en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>.</p>
      </Pagina>
    );
  }

  const d = await conEmpresa(propia, async (tx) => ({
    r: await reporteEmpire(tx, { desde: p.desde, hasta: p.hasta, corte: hoy }),
    rev: await revisionContable(tx, hoy),
    contra: await cuentasContra(tx),
  }));
  const { r, rev } = d;
  const e = `/e/${propia}`;
  const enlace = (mes: string, anio = p.anio) => `/firma/${fid}/empire/reportes/contabilidad?mes=${mes}${anio ? "&periodo=anio" : ""}`;
  const archivo = (formato: string) => `/firma/${fid}/empire/reportes/contabilidad/archivo?mes=${p.mes}${p.anio ? "&periodo=anio" : ""}&formato=${formato}`;
  const nombrePeriodo = p.anio ? `enero a ${nombreMes(p.mes)}` : nombreMes(p.mes);
  const descuadres = rev.cuadres.filter((c) => c.registro !== c.contabilidad).length;
  const porRevisar = rev.sinAsiento.length + rev.deudasSinAsiento.length + descuadres;

  return (
    <Pagina
      migas={migas}
      titulo="Reporte de contabilidad"
      descripcion="Quiénes deben, qué hay que pagar, en qué se gastó y cómo va la empresa, según la contabilidad. Lo que deben y hay que pagar es a hoy."
      acciones={<>
        <a className="ui-boton" href={archivo("xlsx")}>Excel</a>
        <a className="ui-boton" href={archivo("pdf")} target="_blank" rel="noreferrer">PDF</a>
      </>}
    >
      <nav className="ui-filtros" aria-label="Período">
        <Link className="ui-boton chico" href={enlace(moverMes(p.mes, -1))}>← {nombreMes(moverMes(p.mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombrePeriodo}</strong>
        <Link className="ui-boton chico" href={enlace(moverMes(p.mes, 1))}>{nombreMes(moverMes(p.mes, 1))} →</Link>
        <Link className="ui-boton chico" href={enlace(p.mes, !p.anio)}>{p.anio ? "Ver solo el mes" : "Ver el año hasta aquí"}</Link>
      </nav>

      <Cifras>
        <Cifra etiqueta="Por cobrar" valor={`RD$${verMonto(r.totalDeben)}`} href="#deben" />
        <Cifra etiqueta="Por pagar" valor={`RD$${verMonto(r.totalPorPagar)}`} href="#pagar" />
        <Cifra etiqueta={r.resultado.utilidad < 0n ? "Pérdida del período" : "Ganancia del período"} valor={`RD$${verMonto(r.resultado.utilidad < 0n ? -r.resultado.utilidad : r.resultado.utilidad)}`} tono={r.resultado.utilidad < 0n ? "peligro" : "ok"} href="#resultado" />
        <Cifra etiqueta="Por revisar en la contabilidad" valor={porRevisar} tono={porRevisar ? "aviso" : "ok"} href="#revision" />
      </Cifras>

      <div className="ui-pila">
        <Panel id="deben" titulo="Quiénes deben" total={`RD$ ${verMonto(r.totalDeben)}`} acciones={<Link className="ui-boton chico" href={`${e}/cxc`}>Cuentas por cobrar</Link>}>
          {r.totalDeben === 0n ? <Vacio icono="factura" titulo="Nadie debe" texto="No hay facturas pendientes de cobro." /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th className="num">Facturas</th><th className="num">Días de atraso</th><th className="num">Debe (RD$)</th></tr></thead>
                <tbody>
                  {r.deben.map((c, i) => (
                    <tr key={i}><td>{c.cliente}</td><td className="num">{c.facturas}</td><td className="num">{c.diasAtraso > 0 ? c.diasAtraso : "—"}</td><td className="num">{verMonto(c.saldo)}</td></tr>
                  ))}
                  {r.adelantado > 0n && <tr><td colSpan={3}>Impuestos adelantados por clientes, sin devolver</td><td className="num">{verMonto(r.adelantado)}</td></tr>}
                </tbody>
                <tfoot><tr><th colSpan={3}>Total</th><th className="num">{verMonto(r.totalDeben)}</th></tr></tfoot>
              </table>
            </div>
          )}
        </Panel>

        <Panel id="pagar" titulo="Qué hay que pagar" total={`RD$ ${verMonto(r.totalPorPagar)}`} acciones={<Link className="ui-boton chico" href={`/firma/${fid}/empire/presupuesto?ver=por-pagar`}>Pagar desde el presupuesto</Link>}>
          {r.porPagar.length === 0 ? <Vacio icono="factura" titulo="Nada pendiente" texto="No hay facturas de suplidores, gastos anotados, cuotas ni impuestos por pagar." /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>A quién o qué</th><th>Clase</th><th>Fecha</th><th className="num">Monto (RD$)</th></tr></thead>
                <tbody>
                  {r.porPagar.map((x, i) => (
                    <tr key={i}>
                      <td>{x.quien}{x.detalle && <div className="sub" style={{ margin: 0 }}>{x.detalle}</div>}</td>
                      <td>{x.clase}</td>
                      <td>{x.fecha ? <>{verFecha(x.fecha)}{x.fecha < hoy && <> <Chip tono="peligro">Vencida</Chip></>}</> : "—"}</td>
                      <td className="num">{verMonto(x.monto)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th colSpan={3}>Total</th><th className="num">{verMonto(r.totalPorPagar)}</th></tr></tfoot>
              </table>
            </div>
          )}
        </Panel>

        <Panel titulo={`En qué se gastó · ${nombrePeriodo}`} total={`RD$ ${verMonto(r.gastos.reduce((a, g) => a + g.monto, 0n))}`}>
          {r.gastos.length === 0 ? <Vacio icono="documento" titulo="Sin gastos" texto="No hay costos ni gastos en este período." /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuenta</th><th className="num">Monto (RD$)</th></tr></thead>
                <tbody>
                  {r.gastos.map((g) => <tr key={g.codigo}><td>{g.codigo} · {g.cuenta}</td><td className="num">{verMonto(g.monto)}</td></tr>)}
                </tbody>
                <tfoot><tr><th>Total</th><th className="num">{verMonto(r.resultado.costos + r.resultado.gastos)}</th></tr></tfoot>
              </table>
            </div>
          )}
        </Panel>

        <Panel id="presupuesto" titulo={`Presupuestado contra real · ${nombrePeriodo}`} total={`RD$ ${verMonto(r.presupuesto.reduce((a, x) => a + x.real, 0n))}`} acciones={<Link className="ui-boton chico" href={`/firma/${fid}/empire/presupuesto`}>Presupuesto del mes</Link>}>
          {r.presupuesto.length === 0 ? <Vacio icono="documento" titulo="Sin presupuesto ni gastos" texto="No hay montos ni pagos en este período." /> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Concepto</th><th className="num">Presupuestado (RD$)</th><th className="num">Real (RD$)</th><th className="num">Diferencia</th></tr></thead>
                <tbody>
                  {r.presupuesto.map((x) => <tr key={x.concepto}><td>{x.concepto}</td><td className="num">{verMonto(x.presupuestado)}</td><td className="num">{verMonto(x.real)}</td><td className="num">{verMonto(x.real - x.presupuestado)}</td></tr>)}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel id="ingresos" titulo={`Ingresos por cliente · ${nombrePeriodo}`} total={`RD$ ${verMonto(r.ingresosClientes.reduce((a, c) => a + c.cobrado, 0n))}`}>
          {r.ingresosClientes.length === 0 ? <Vacio icono="documento" titulo="Sin cobros" texto="No se cobró ninguna factura en este período." /> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Cliente</th><th className="num">Cobrado (RD$)</th></tr></thead>
              <tbody>{r.ingresosClientes.map((c) => <tr key={c.cliente}><td>{c.cliente}</td><td className="num">{verMonto(c.cobrado)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>

        <Panel id="compras" titulo={`Compras por suplidor · ${nombrePeriodo}`} total={`RD$ ${verMonto(r.compras.reduce((a, c) => a + c.monto, 0n))}`}>
          {r.compras.length === 0 ? <Vacio icono="factura" titulo="Sin compras" texto="No hay facturas de suplidores registradas en este período." /> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Suplidor</th><th className="num">Facturas</th><th className="num">Total (RD$)</th></tr></thead>
              <tbody>{r.compras.map((c) => <tr key={c.proveedor}><td>{c.proveedor}</td><td className="num">{c.facturas}</td><td className="num">{verMonto(c.monto)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>

        <Panel id="bancos" titulo={`Flujo de caja y bancos · ${nombrePeriodo}`} total={`RD$ ${verMonto(r.bancos.reduce((a, b) => a + b.saldo, 0n))}`} acciones={<Link className="ui-boton chico" href={`${e}/bancos`}>Bancos</Link>}>
          <div className="ui-tabla"><table>
            <thead><tr><th>Cuenta</th><th className="num">Entró</th><th className="num">Salió</th><th className="num">Saldo al final</th></tr></thead>
            <tbody>{r.bancos.map((b) => <tr key={b.id}><td>{b.codigo} · {b.nombre}</td><td className="num">{verMonto(b.entradas)}</td><td className="num">{verMonto(b.salidas)}</td><td className="num">{verMonto(b.saldo)}</td></tr>)}</tbody>
          </table></div>
        </Panel>

        <Panel id="resultado" titulo="Estados financieros" total={`RD$ ${verMonto(r.resultado.utilidad)}`} acciones={<Link className="ui-boton chico" href={`${e}/estados`}>Ver completos</Link>}>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Resultado de {nombrePeriodo}</th><th className="num">RD$</th></tr></thead>
              <tbody>
                <tr><td>Ingresos</td><td className="num">{verMonto(r.resultado.ingresos)}</td></tr>
                <tr><td>(−) Costos</td><td className="num">{verMonto(r.resultado.costos)}</td></tr>
                <tr><td>(−) Gastos</td><td className="num">{verMonto(r.resultado.gastos)}</td></tr>
                <tr style={{ fontWeight: 700 }}><td>{r.resultado.utilidad < 0n ? "Pérdida" : "Ganancia"}</td><td className="num">{verMonto(r.resultado.utilidad)}</td></tr>
              </tbody>
              <thead><tr><th>Situación al {verFecha(p.hasta)}</th><th /></tr></thead>
              <tbody>
                <tr><td>Activos (lo que tiene)</td><td className="num">{verMonto(r.situacion.activos)}</td></tr>
                <tr><td>Pasivos (lo que debe)</td><td className="num">{verMonto(r.situacion.pasivos)}</td></tr>
                <tr><td>Patrimonio</td><td className="num">{verMonto(r.situacion.patrimonio)}</td></tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel id="revision" titulo="Revisión: que todo tenga su asiento" total={porRevisar ? `${porRevisar} por revisar` : "Al día"}>
          {porRevisar === 0 && rev.porTerminar.length === 0 && <p className="ui-nota">Todo lo registrado está en la contabilidad y las cuentas cuadran.</p>}

          {rev.sinAsiento.length > 0 && (
            <ul className="ui-nota aviso">
              {rev.sinAsiento.map((x) => <li key={x.texto}><Link href={`${e}${x.ruta}`}>{x.texto}: {x.cuantos}</Link></li>)}
            </ul>
          )}

          {rev.deudasSinAsiento.length > 0 && (
            <>
              <h3 style={{ marginTop: 0 }}>Deudas sin asiento</h3>
              {rev.deudasSinAsiento.map((x) => (
                <div key={x.id} style={{ marginBottom: 14 }}>
                  <p style={{ margin: "0 0 6px" }}><strong>{x.acreedor}</strong> · RD${verMonto(x.monto)} · cuenta del préstamo {x.prestamo}</p>
                  <Formulario accion={asentarDeudaAccion.bind(null, fid, x.id)} boton="Hacer el asiento" className="fila">
                    <label style={{ flex: "1 1 260px" }}>Contra qué cuenta entra
                      <select name="contra" required defaultValue=""><option value="" disabled>Elige…</option>{d.contra.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
                    </label>
                    <label>Fecha<input type="date" name="fecha" required defaultValue={hoy} /></label>
                  </Formulario>
                  <Formulario accion={deudaRegistradaAccion.bind(null, fid, x.id)} boton="Ya está en la contabilidad" className="fila boton-chico"><></></Formulario>
                </div>
              ))}
            </>
          )}

          {rev.cuadres.length > 0 && (
            <>
              <h3>Lo registrado contra su cuenta contable</h3>
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Qué</th><th className="num">Según los documentos</th><th className="num">Según la contabilidad</th><th className="num">Diferencia</th><th>Estado</th></tr></thead>
                  <tbody>
                    {rev.cuadres.map((c) => (
                      <tr key={c.nombre}>
                        <td><Link href={`${e}${c.ruta}`}>{c.nombre}</Link></td>
                        <td className="num">{verMonto(c.registro)}</td><td className="num">{verMonto(c.contabilidad)}</td><td className="num">{verMonto(c.registro - c.contabilidad)}</td>
                        <td>{c.registro === c.contabilidad ? <Chip tono="ok">Cuadra</Chip> : <Chip tono="peligro">No cuadra</Chip>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sub">Una diferencia puede venir de un asiento hecho a mano en esa cuenta o de un saldo que se debía antes de usar el sistema. Revísala con la contadora.</p>
            </>
          )}

          {rev.porTerminar.length > 0 && (
            <>
              <h3>Por terminar</h3>
              <ul style={{ margin: 0, paddingLeft: 20 }}>
                {rev.porTerminar.map((x) => <li key={x.texto}><Link href={`${e}${x.ruta}`}>{x.texto}: {x.cuantos}</Link></li>)}
              </ul>
            </>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
