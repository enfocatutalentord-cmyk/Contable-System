import Link from "next/link";
import { Fragment } from "react";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { TRAMOS } from "@/lib/cxc";
import { antiguedadCxp } from "@/lib/cxp";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { listarDeudas } from "@/lib/presupuesto-metas";
import { fechaValida } from "@/lib/reportes";

export const metadata = { title: "Cuentas por pagar · Empire Tax & Legal" };

export default async function AntiguedadCxp({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ corte?: string; detalle?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, empire } = await accesoEmpresa(id);
  const corte = fechaValida(sp.corte) ? sp.corte : hoyISO();
  const detalle = sp.detalle === "1";
  const { filas, totales, total, deudas } = await conEmpresa(id, async (tx) => ({
    ...(await antiguedadCxp(tx, corte)),
    // Lo que se debe según el Registro del presupuesto (punto 4 del 12-dic): con su suplidor y su saldo.
    deudas: empire ? (await listarDeudas(tx, hoyISO())).filter((x) => x.activa && x.deNegocio && x.saldo > 0n) : [],
  }));

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Cuentas por pagar" }]}
      titulo="Cuentas por pagar"
      descripcion={`${empresa.nombre} · lo que se debe a proveedores al ${verFecha(corte)}, según los días vencidos de cada compra. Valores en pesos (las compras en dólares a la tasa de la compra).`}
      acciones={<>
        <a className="ui-boton" href={`/e/${id}/exportar/antiguedad-cxp?corte=${corte}`}>Descargar Excel</a>
        <a className="ui-boton" href={`/e/${id}/exportar/antiguedad-cxp?corte=${corte}&formato=pdf`}>PDF</a>
        <Link className="ui-boton primario" href={`/e/${id}/cxp/estado`}>Estado de cuenta</Link>
      </>}
    >
      <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
        <label>Al<input type="date" name="corte" defaultValue={corte} /></label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <input type="checkbox" name="detalle" value="1" defaultChecked={detalle} style={{ minHeight: 0 }} /> Ver cada compra
        </label>
        <button className="ui-boton">Ver</button>
      </form>
      <Cifras>
        <Cifra etiqueta="Total por pagar" valor={verMonto(total)} nota={`${filas.length} proveedor${filas.length === 1 ? "" : "es"}`} />
        {TRAMOS.map((t, i) => <Cifra key={t} etiqueta={t} valor={verMonto(totales[i])} tono={i >= 3 && totales[i] > 0n ? "peligro" : "neutro"} />)}
      </Cifras>
      <Panel titulo="Por proveedor" total={`RD$ ${verMonto(total)}`}>
        {filas.length === 0 ? (
          <Vacio icono="check" titulo="No hay cuentas por pagar a esa fecha" />
        ) : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Proveedor</th>{TRAMOS.map((t) => <th key={t} className="num">{t}</th>)}<th className="num">Total</th></tr></thead>
              <tbody>
                {filas.map((f) => (
                  <Fragment key={f.proveedorId}>
                    <tr className={detalle ? "grupo" : undefined}>
                      <td><Link href={`/e/${id}/cxp/estado?proveedor=${f.proveedorId}&hasta=${corte}`}>{f.proveedor}</Link></td>
                      {f.tramos.map((t, i) => <td key={i} className="num">{verMonto(t, true)}</td>)}
                      <td className="num">{verMonto(f.total)}</td>
                    </tr>
                    {detalle && f.compras.map((fa) => (
                      <tr key={fa.id}>
                        <td style={{ paddingLeft: 28 }}>
                          <Link href={`/e/${id}/compras/${fa.id}`}>{fa.ncf}</Link>
                          <span className="sub"> · vence {verFecha(fa.vence)}{fa.moneda === "USD" && ` · US$ ${verMonto(fa.saldo)}`}</span>{fa.dias > 0 && <> <Chip tono={fa.dias > 60 ? "peligro" : "aviso"}>{fa.dias} días vencida</Chip></>}
                        </td>
                        {TRAMOS.map((_, i) => <td key={i} className="num">{i === (fa.dias <= 0 ? 0 : fa.dias <= 30 ? 1 : fa.dias <= 60 ? 2 : fa.dias <= 90 ? 3 : 4) ? verMonto(fa.saldoPesos) : ""}</td>)}
                        <td />
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
              <tfoot>
                <tr><td>Total</td>{totales.map((t, i) => <td key={i} className="num">{verMonto(t)}</td>)}<td className="num">{verMonto(total)}</td></tr>
              </tfoot>
            </table>
          </div>
        )}
      </Panel>
      {deudas.length > 0 && (
        <Panel titulo="Deudas con plan de pago" total={deudas.length}>
          <p className="sub">Las anotadas en el Registro del presupuesto, con su saldo de hoy. No suman en la tabla de arriba, que es de compras.</p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>A quién</th><th>Próxima cuota</th><th className="num">Cuota (RD$)</th><th className="num">Saldo (RD$)</th></tr></thead>
              <tbody>
                {deudas.map((x) => (
                  <tr key={x.id}>
                    <td>{x.acreedor}</td>
                    <td>{x.cuota ? verFecha(x.cuota.fecha) : x.aprobada ? "—" : <Chip tono="aviso">Plan por aprobar</Chip>}</td>
                    <td className="num">{verMonto(x.pagoMensual)}</td><td className="num">{verMonto(x.saldo)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><td colSpan={3}>Total</td><td className="num">{verMonto(deudas.reduce((a, x) => a + x.saldo, 0n))}</td></tr></tfoot>
            </table>
          </div>
        </Panel>
      )}
    </Pagina>
  );
}
