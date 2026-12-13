import Link from "next/link";
import { Fragment } from "react";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { FORMAS_COBRO_CARGO, listarCargos } from "@/lib/cargos";
import { listarCuentas } from "@/lib/cuentas";
import { deudaPorCliente, TRAMOS } from "@/lib/cxc";
import { conEmpresa } from "@/lib/db";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { fechaValida } from "@/lib/reportes";
import { aPesos, tasaDeTexto } from "@/lib/ventas";
import { cobrarCargoAccion } from "../pago-impuesto-acciones";

export const metadata = { title: "Cuentas por cobrar · Empire Tax & Legal" };

// Cuentas por cobrar (Prioridad 1.2 del prompt de Patricia, 20-nov-2026): qué debe cada cliente, con sus facturas pendientes, los abonos,
// el saldo y los días de atraso, como el «Aged Receivables» de Xero. Cada cliente abre su estado de cuenta y cada factura su registro.
export default async function CuentasPorCobrar({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ corte?: string; detalle?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, permisos, pestanas } = await accesoEmpresa(id);
  const corte = fechaValida(sp.corte) ? sp.corte : hoyISO();
  const detalle = sp.detalle === "1";
  const { deudas, cargos, bancos } = await conEmpresa(id, async (tx) => ({
    deudas: await deudaPorCliente(tx, corte), cargos: await listarCargos(tx),
    bancos: (await listarCuentas(tx)).filter((c) => c.tipo === "activo" && c.de_detalle && c.activa && c.codigo.startsWith("11")),
  }));
  const hoy = hoyISO();
  // «El cliente pagó» en un paso, con su voucher (rediseño por menú, entrega B).
  const cobra = puede(permisos, "contabilizar") && puedeVer(pestanas, "/cobros");
  const porCobrar = cargos.filter((c) => c.estado === "pendiente");
  const suma = (f: (d: (typeof deudas)[number]) => bigint) => deudas.reduce((s, d) => s + f(d), 0n);
  const tramos = TRAMOS.map((_, i) => suma((d) => d.tramos[i]));
  const atraso = (dias: number) => (dias > 0 ? <Chip tono={dias > 60 ? "peligro" : "aviso"}>{dias} días</Chip> : <Chip tono="ok">Al día</Chip>);

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Cuentas por cobrar" }]}
      titulo="Cuentas por cobrar"
      descripcion={`Lo que debe cada cliente de ${empresa.nombre} al ${verFecha(corte)}: toda factura a un cliente queda a crédito aquí hasta que se le aplica el pago (cada pago da su recibo). Los días de atraso son los de su factura más vieja. Valores en pesos (las facturas en dólares a la tasa de la factura).`}
      acciones={<>
        {puede(permisos, "exportar") && <a className="ui-boton" href={`/e/${id}/exportar/antiguedad?corte=${corte}`}>Descargar Excel</a>}
        <Link className="ui-boton" href={`/e/${id}/cxc/estado`}>Estado de cuenta</Link>
        <Link className="ui-boton primario" href={`/e/${id}/cobros/nuevo`}>Aplicar un pago</Link>
      </>}
    >
      <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
        <label>Al<input type="date" name="corte" defaultValue={corte} /></label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <input type="checkbox" name="detalle" value="1" defaultChecked={detalle} style={{ minHeight: 0 }} /> Ver cada factura
        </label>
        <button className="ui-boton">Ver</button>
      </form>
      <Cifras>
        <Cifra etiqueta="Total por cobrar" valor={verMonto(suma((d) => d.saldo))} nota={`${deudas.length} cliente${deudas.length === 1 ? "" : "s"}`} />
        {TRAMOS.map((t, i) => <Cifra key={t} etiqueta={t} valor={verMonto(tramos[i])} tono={i >= 3 && tramos[i] > 0n ? "peligro" : "neutro"} />)}
      </Cifras>

      <div className="ui-pila">
        <Panel titulo="Por cliente" total={`${deudas.length} ${deudas.length === 1 ? "cliente" : "clientes"}`} abierto={!!(sp.corte || detalle)}>
          {deudas.length === 0 ? (
            <Vacio icono="check" titulo="Ningún cliente debe nada a esa fecha" />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead>
                  <tr><th>Cliente</th><th className="num">Facturas pendientes</th><th className="num">Facturado</th><th className="num">Abonos y notas</th>
                    <th className="num">Saldo</th><th>Atraso</th>{cobra && <th />}</tr>
                </thead>
                <tbody>
                  {deudas.map((d) => (
                    <Fragment key={d.clienteId}>
                      <tr className={detalle ? "grupo" : undefined}>
                        <td><Link href={`/e/${id}/cxc/estado?cliente=${d.clienteId}&hasta=${corte}`}>{d.cliente}</Link></td>
                        <td className="num">{d.facturas}</td>
                        <td className="num">{verMonto(d.facturado)}</td>
                        <td className="num">{verMonto(d.abonado, true)}</td>
                        <td className="num"><strong>{verMonto(d.saldo)}</strong></td>
                        <td>{atraso(d.diasAtraso)}</td>
                        {cobra && <td className="num"><Link className="ui-boton chico" href={`/e/${id}/cxc/pagar?cliente=${d.clienteId}`}>Registrar pago</Link></td>}
                      </tr>
                      {detalle && d.detalle.map((f) => {
                        const total = aPesos(aCentavos(f.total), tasaDeTexto(f.tasa));
                        return (
                          <tr key={f.id}>
                            <td style={{ paddingLeft: 28 }}>
                              <Link href={`/e/${id}/facturas/${f.id}`}>{f.ncf}</Link>
                              <span className="sub"> · del {verFecha(f.fecha)} · vence {verFecha(f.vence)}{f.moneda === "USD" && ` · US$ ${verMonto(f.saldo)}`}</span>
                            </td>
                            <td />
                            <td className="num">{verMonto(total)}</td>
                            <td className="num">{verMonto(total - f.saldoPesos, true)}</td>
                            <td className="num">{verMonto(f.saldoPesos)}</td>
                            <td>{atraso(f.dias)}</td>
                            {cobra && <td className="num">{f.moneda === "DOP" && <Link href={`/e/${id}/cxc/pagar?cliente=${d.clienteId}&factura=${f.id}`}>Pagó esta</Link>}</td>}
                          </tr>
                        );
                      })}
                    </Fragment>
                  ))}
                </tbody>
                {deudas.length > 0 && (
                  <tfoot>
                    <tr><td>Total</td><td className="num">{deudas.reduce((s, d) => s + d.facturas, 0)}</td><td className="num">{verMonto(suma((d) => d.facturado))}</td>
                      <td className="num">{verMonto(suma((d) => d.abonado))}</td><td className="num">{verMonto(suma((d) => d.saldo))}</td><td />{cobra && <td />}</tr>
                  </tfoot>
                )}
              </table>
            </div>
          )}
        </Panel>

        {cargos.length > 0 && (
          <Panel titulo="Impuestos pagados por cuenta de clientes" total={`RD$ ${verMonto(porCobrar.reduce((s, c) => s + aCentavos(c.monto), 0n))} por cobrar`}>
            <p className="sub" style={{ marginTop: 0 }}>
              Impuestos que Empire adelantó por un cliente. No llevan comprobante fiscal: se cobran con un recibo propio. Por cobrar: RD${verMonto(porCobrar.reduce((s, c) => s + aCentavos(c.monto), 0n))}.
            </p>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>N.º</th><th>Cliente</th><th>Concepto</th><th>Fecha</th><th className="num">Monto</th><th>Estado</th><th /></tr></thead>
                <tbody>
                  {cargos.map((c) => (
                    <Fragment key={c.id}>
                      <tr style={c.estado === "cobrado" ? { opacity: 0.7 } : undefined}>
                        <td>{c.numero}</td><td>{c.cliente}</td><td>{c.concepto}</td><td>{verFecha(c.fecha)}</td><td className="num">{verMonto(c.monto)}</td>
                        <td>{c.estado === "cobrado" ? <><Chip tono="ok">Cobrado</Chip> <span className="sub">{verFecha(c.cobrado_en)}{c.cobro_forma ? ` · ${FORMAS_COBRO_CARGO[c.cobro_forma] ?? c.cobro_forma}` : ""}</span></> : <Chip tono="aviso">Por cobrar</Chip>}</td>
                        <td className="num">{c.estado === "cobrado" && puede(permisos, "exportar") && <a href={`/e/${id}/exportar/recibo-cargo?id=${c.id}&formato=pdf`}>Recibo PDF</a>}</td>
                      </tr>
                      {c.estado === "pendiente" && puede(permisos, "contabilizar") && (
                        <tr>
                          <td colSpan={7}>
                            <details>
                              <summary>Cobrar el cargo {c.numero}</summary>
                              <Formulario accion={cobrarCargoAccion.bind(null, id, c.id)} boton="Registrar cobro" className="fila">
                                <label>Fecha del cobro<input type="date" name="fecha" defaultValue={hoy} max={hoy} required /></label>
                                <label>Forma
                                  <select name="forma" defaultValue="transferencia">{Object.entries(FORMAS_COBRO_CARGO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
                                </label>
                                <label style={{ flex: "1 1 220px" }}>Entró a
                                  <select name="cuenta_cobro" defaultValue="" required><option value="" disabled>Elige banco o caja</option>{bancos.map((b) => <option key={b.id} value={b.id}>{b.codigo} · {b.nombre}</option>)}</select>
                                </label>
                                <label style={{ flex: "1 1 160px" }}>Referencia<input name="referencia" maxLength={100} /></label>
                              </Formulario>
                            </details>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
