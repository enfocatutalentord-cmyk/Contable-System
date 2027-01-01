import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { cuentaBancaria, listarMovimientos } from "@/lib/bancos";
import { lineasPendientes, listarReglas, sugerir } from "@/lib/conciliacion";
import { hechasDe, resumenConciliar } from "@/lib/conciliar";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { iaDisponible } from "@/lib/lectura-ia";
import { aCentavos, verFecha, verMonto } from "@/lib/montos";
import { puedeSubirPresupuesto } from "@/lib/regla-presupuesto";
import { conciliarMovimiento, registrarDesdeBanco } from "@/app/e/[id]/bancos-acciones";
import { cerrarConciliar, quitarCierreConciliar, subirEstado, unirAccion } from "../../../../conciliar-acciones";

export const metadata = { title: "Conciliar cuenta · Empire Tax & Legal" };
export const maxDuration = 120; // leer un PDF puede tardar

export default async function ConciliarCuenta({ params, searchParams }: {
  params: Promise<{ fid: string; cid: string }>; searchParams: Promise<{ importados?: string; unidos?: string; aviso?: string }>;
}) {
  const { fid, cid } = await params;
  const sp = await searchParams;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId || !esUuid(cid)) notFound();
  const d = await conEmpresa(empresaId, async (tx) => {
    const c = await cuentaBancaria(tx, cid).catch(() => null);
    if (!c) return null;
    const resumen = await resumenConciliar(tx, cid);
    const movimientos = await listarMovimientos(tx, cid, { estado: "pendiente", desde: null, hasta: null });
    const lineas = movimientos.length ? await lineasPendientes(tx, cid) : [];
    const reglas = await listarReglas(tx);
    const sugerencias = sugerir(movimientos.map((m) => ({ id: m.id, fecha: m.fecha, descripcion: m.descripcion, referencia: m.referencia, monto: aCentavos(m.monto), cuenta_bancaria_id: cid })), lineas, reglas);
    const cuentas = (await listarCuentas(tx)).filter((x) => x.de_detalle && x.activa && x.id !== c.cuenta_id);
    return { c, resumen, movimientos, sugerencias, cuentas, hechas: await hechasDe(tx, cid), subir: await puedeSubirPresupuesto(tx, true) };
  });
  if (!d) notFound();
  const { c, resumen, movimientos, sugerencias, cuentas, hechas } = d;
  const usd = c.moneda === "USD" ? "US$ " : "";
  const p = resumen?.reporte;
  const transito = p ? [...p.depositosTransito, ...p.pagosTransito] : [];
  const comision = cuentas.find((x) => x.codigo === "620101")?.id ?? "";
  const listo = !!p && p.pendientesMes === 0 && (!p.comparable || p.diferencia === 0n);

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Bancos" }, { texto: "Conciliar", href: `/firma/${fid}/empire/conciliar` }, { texto: c.nombre }]}
      titulo={`Conciliar ${c.nombre}`}
      aLaVista
      descripcion={`${c.banco}${c.numero ? ` · ****${c.numero}` : ""}${resumen ? ` · último movimiento del banco: ${verFecha(resumen.hasta)}` : ""}`}
    >
      {sp.importados && <p className="ui-nota ok" role="status">Se importaron {sp.importados} movimientos; {sp.unidos ?? 0} se unieron solos con lo registrado.</p>}
      {sp.aviso === "conciliado" && <p className="ui-nota ok" role="status">Movimiento unido.</p>}
      {sp.aviso === "registrado" && <p className="ui-nota ok" role="status">Registrado y unido.</p>}
      <div style={{ display: "grid", gap: 14 }}>
      {resumen && p && (
        <Cifras>
          <Cifra etiqueta="Saldo según el banco" valor={`${usd}${verMonto(p.saldoBanco)}`} />
          <Cifra etiqueta={`Saldo en el sistema${usd ? " (RD$)" : ""}`} valor={verMonto(p.saldoLibros)} />
          {p.comparable && <Cifra etiqueta="Diferencia" valor={verMonto(p.saldoBanco - p.saldoLibros)} nota={p.diferencia !== 0n ? `sin explicar: ${verMonto(p.diferencia)}` : p.pendientesMes ? "falta registrar lo de abajo" : p.saldoBanco === p.saldoLibros ? "cuadra" : "explicada por lo que está en tránsito"}
            tono={listo ? "ok" : "peligro"} />}
          <Cifra etiqueta="Movimientos que cuadran" valor={`${resumen.conciliados} de ${resumen.total}`} tono={p.pendientesMes ? "aviso" : "ok"} />
        </Cifras>
      )}

      <Panel titulo="Subir el estado de cuenta" abierto={!resumen}>
        <Formulario accion={subirEstado.bind(null, fid, cid)} boton="Subir y revisar" className="fila">
          <label style={{ flex: "2 1 320px" }}>Archivo del banco (PDF, Excel, CSV u OFX, hasta 4 MB)
            <input type="file" name="archivo" required accept=".pdf,.xlsx,.csv,.txt,.ofx,.qfx,application/pdf,text/csv" />
          </label>
        </Formulario>
        <p className="sub" style={{ marginBottom: 0 }}>
          {iaDisponible() ? "Un PDF se envía a Google para leerlo; revisa la vista previa contra el papel." : "Para leer PDF falta la llave de IA en este ambiente: sube el Excel o el CSV."}
        </p>
      </Panel>

      {resumen && (
        <>
          <Panel titulo="Está en el banco y no en el sistema" total={movimientos.length} abierto>
            {movimientos.length === 0 ? <Vacio icono="check" titulo="Todo lo del banco está registrado" /> : (
              <>
                <Formulario accion={unirAccion.bind(null, fid, cid)} boton="Unir lo que coincide" className="fila"><span /></Formulario>
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Fecha</th><th>Descripción</th><th className="num">Entra</th><th className="num">Sale</th><th>Qué hacer</th></tr></thead>
                    <tbody>
                      {movimientos.map((m) => {
                        const s = sugerencias.get(m.id);
                        const sale = aCentavos(m.monto) < 0n;
                        const cuenta = s?.tipo === "regla" ? s.regla.cuenta_id : sale ? comision : "";
                        return (
                          <tr key={m.id}>
                            <td>{verFecha(m.fecha)}</td>
                            <td>{m.descripcion}{m.referencia && <div className="sub" style={{ margin: 0 }}>Ref. {m.referencia}</div>}</td>
                            <td className="num">{sale ? "" : <>{usd}{verMonto(m.monto)}</>}</td>
                            <td className="num">{sale ? <>{usd}{verMonto(m.monto.slice(1))}</> : ""}</td>
                            <td style={{ minWidth: 300 }}>
                              {s?.tipo === "lineas" ? (
                                <>
                                  <div><Chip tono="aviso">Posible</Chip> {s.lineas.map((l) => l.documento ?? l.concepto).join(", ")}</div>
                                  <Formulario accion={conciliarMovimiento.bind(null, empresaId, m.id)} boton="Sí, es este" className="fila">
                                    <input type="hidden" name="volver" value="conciliar" />
                                    {s.lineas.map((l) => <input key={l.id} type="hidden" name="linea" value={l.id} />)}
                                  </Formulario>
                                </>
                              ) : (
                                <Formulario accion={registrarDesdeBanco.bind(null, empresaId, m.id)} boton={sale ? "Registrar como gasto" : "Registrar como ingreso"} className="fila">
                                  <input type="hidden" name="volver" value="conciliar" />
                                  <input type="hidden" name="concepto" value={(s?.tipo === "regla" ? s.regla.concepto : m.descripcion).slice(0, 200)} />
                                  <label style={{ flex: "1 1 200px" }}>Cuenta
                                    <select name="cuenta_id" required defaultValue={cuenta}>
                                      <option value="" disabled>Elige…</option>
                                      {cuentas.map((x) => <option key={x.id} value={x.id}>{x.codigo} · {x.nombre}</option>)}
                                    </select>
                                  </label>
                                  {usd && <label style={{ flex: "0 1 100px" }}>Tasa<input name="tasa" inputMode="decimal" required /></label>}
                                  {d.subir && <SubirPresupuesto />}
                                </Formulario>
                              )}
                              <Link href={`/e/${empresaId}/bancos/${cid}/m/${m.id}`}>Otra opción</Link>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </Panel>

          <Panel titulo="Está en el sistema y no en el banco" total={transito.length} abierto={transito.length > 0}>
            {transito.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nada: el banco refleja todo lo registrado hasta esa fecha.</p> : (
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Fecha</th><th>Registro</th><th className="num">Monto</th><th>Qué es</th></tr></thead>
                  <tbody>
                    {transito.map((x) => (
                      <tr key={x.id}>
                        <td>{verFecha(x.fecha)}</td>
                        <td>{x.documento ?? x.concepto}<div className="sub" style={{ margin: 0 }}>Asiento {x.numero}{x.referencia ? ` · ref. ${x.referencia}` : ""}</div></td>
                        <td className="num">{verMonto(x.monto)}</td>
                        <td>{x.monto > 0n ? "Depósito en tránsito" : "Pago en tránsito"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <div className="ui-panel"><div className="cuerpo">
            {resumen.cerrada ? <p style={{ margin: 0 }}><Chip tono="ok">Cerrada hasta el {verFecha(resumen.hasta)}</Chip></p>
              : listo ? <Formulario accion={cerrarConciliar.bind(null, fid, cid)} boton="Cerrar conciliación" className="fila"><span /></Formulario>
              : <p className="sub" style={{ margin: 0 }}>«Cerrar conciliación» aparece cuando todo se explica.</p>}
          </div></div>
        </>
      )}

      <Panel titulo="Conciliaciones cerradas" total={hechas.length}>
        {hechas.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía ninguna.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Hasta</th><th className="num">Banco</th><th className="num">Sistema</th><th>Quién</th><th /></tr></thead>
              <tbody>
                {hechas.map((h, i) => (
                  <tr key={h.id}>
                    <td>{verFecha(h.hasta)}</td><td className="num">{verMonto(h.saldo_banco)}</td><td className="num">{verMonto(h.saldo_libros)}</td><td>{h.quien}</td>
                    <td>{i === 0 && <Formulario accion={quitarCierreConciliar.bind(null, fid, cid, h.id)} boton="Quitar" className="fila"><span /></Formulario>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <p className="sub" style={{ margin: 0 }}>
        <Link href={`/e/${empresaId}/bancos/${cid}`}>Movimientos y archivos subidos</Link> · <Link href={`/e/${empresaId}/bancos/${cid}/conciliacion`}>Reporte del mes (PDF y Excel)</Link>
      </p>
      </div>
    </Pagina>
  );
}
