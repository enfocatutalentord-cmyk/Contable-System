import Link from "next/link";
import { Cifra, Cifras, Panel, Vacio } from "@/app/ui/componentes";
import { Barras } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { aConsulta, lasPrimeras, type Consulta } from "@/lib/negocio";
import { reporteDescuentos } from "@/lib/negocio-reportes";
import { comparado, entrarAlNegocio, MarcoNegocio, rd, SinEmpresa } from "../comun";

export const metadata = { title: "Descuentos · Empire Tax & Legal" };

const parte = (de: bigint, total: bigint) => (total > 0n ? `${Number((de * 1000n) / total) / 10} %` : "—");

export default async function Descuentos({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, filtro, hoy } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const r = await conEmpresa(propia, (tx) => reporteDescuentos(tx, periodo, filtro));

  return (
    <MarcoNegocio fid={fid} actual="descuentos" periodo={periodo} filtro={filtro} hoy={hoy} opciones={r.opciones}
      descripcion="Cuánto se descontó en las facturas emitidas, a quién y quién lo autorizó.">
      <Cifras>
        <Cifra etiqueta="Descontado" valor={rd(r.total)} nota={comparado(r.total, r.antes.map((a) => ({ texto: a.texto, monto: a.total })))} />
        <Cifra etiqueta="Facturas con descuento" valor={r.descuentos.length} />
        <Cifra etiqueta="Descuento promedio" valor={parte(r.total, r.antesDeDescontar)} nota="Sobre lo que habrían costado esos servicios" />
      </Cifras>

      {r.descuentos.length === 0 ? (
        <div className="ui-panel"><Vacio titulo="No se dio ningún descuento en este período" texto="Los descuentos salen aquí cuando se emite la factura que los lleva." /></div>
      ) : (
        <>
          <div className="gf-rejilla">
            <Panel titulo="A quién">
              <Barras barras={lasPrimeras(r.porCliente).map((c) => ({ ...c, href: c.clave === "resto" ? undefined : `/firma/${fid}/negocio/descuentos?${aConsulta(periodo, { clienteId: c.clave, tipoCliente: null })}` }))} />
            </Panel>
            <Panel titulo="Quién lo autorizó">
              <Barras barras={r.porQuien} />
            </Panel>
          </div>
          <Panel titulo="Uno por uno" total={`RD$ ${verMonto(r.total)}`}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Fecha</th><th>Factura</th><th>Cliente</th><th className="num">Antes</th><th className="num">Descuento</th><th className="num">%</th><th>Motivo</th><th>Autorizó</th></tr></thead>
                <tbody>
                  {r.descuentos.map((d) => (
                    <tr key={d.facturaId}>
                      <td>{verFecha(d.fecha)}</td>
                      <td><Link href={`/e/${propia}/facturas/${d.facturaId}`}>{d.ncf ?? "Ver"}</Link></td>
                      <td>{d.cliente}</td>
                      <td className="num">{d.moneda === "DOP" ? "" : "US$"}{verMonto(d.antes)}</td>
                      <td className="num">{d.moneda === "DOP" ? "" : "US$"}{verMonto(d.descuento)}</td>
                      <td className="num">{parte(d.descuento, d.antes)}</td>
                      <td>{d.motivo ?? "—"}</td>
                      <td>{d.autorizo ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr><th colSpan={3}>Total en pesos</th><th className="num">{verMonto(r.antesDeDescontar)}</th><th className="num">{verMonto(r.total)}</th><th colSpan={3} /></tr></tfoot>
              </table>
            </div>
            {r.otraMoneda > 0 && <p className="sub" style={{ margin: "10px 0 0" }}>Los totales y las gráficas son solo de las facturas en pesos.</p>}
          </Panel>
        </>
      )}
      <p className="sub" style={{ margin: 0 }}>No incluye el 10 % de fidelidad del mes de aniversario: ese va dentro del precio de la iguala.</p>
    </MarcoNegocio>
  );
}
