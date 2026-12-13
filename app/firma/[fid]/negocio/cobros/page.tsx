import Link from "next/link";
import { Cifra, Cifras, Panel, Vacio } from "@/app/ui/componentes";
import { Barras, ColumnasPorMes } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { verFecha, verMonto } from "@/lib/montos";
import { aConsulta, lasPrimeras, nombreDeMes, periodoDe, type Consulta } from "@/lib/negocio";
import { reporteCobros } from "@/lib/negocio-clientes";
import { comparado, entrarAlNegocio, MarcoNegocio, rd, SinEmpresa } from "../comun";

export const metadata = { title: "Cobros · Empire Tax & Legal" };

export default async function Cobros({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, filtro, hoy, usuario } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const empresas = await clientesDeFirma(fid, usuario.id, true, true);
  const activas = new Set(empresas.filter((c) => !c.propia && c.activa && c.estado_cliente !== "retirado" && c.estado_cliente !== "prospecto").map((c) => c.id));
  const r = await conEmpresa(propia, (tx) => reporteCobros(tx, periodo, filtro, hoy, activas));
  const aCobros = (id: string) => `/e/${propia}/cxc/lista?cliente=${id}`;
  const dentro = new Set(periodo.meses);
  const deudores = r.filas.filter((f) => f.pendiente > 0n).map((f) => ({ clave: f.clienteId, nombre: f.cliente, monto: f.pendiente }));

  return (
    <MarcoNegocio fid={fid} actual="cobros" periodo={periodo} filtro={filtro} hoy={hoy} opciones={r.opciones}
      descripcion="Cuánto se facturó, cuánto se cobró, quién debe y cuánto tarda cada cliente en pagar.">
      <Cifras>
        <Cifra etiqueta="Facturado" valor={rd(r.facturado)} nota={comparado(r.facturado, r.antes.map((a) => ({ texto: a.texto, monto: a.facturado })))} />
        <Cifra etiqueta="Cobrado a facturas" valor={rd(r.cobrado)} nota={comparado(r.cobrado, r.antes.map((a) => ({ texto: a.texto, monto: a.cobrado })))} />
        <Cifra etiqueta="Pendiente hoy" valor={rd(r.pendiente)} nota="Todo lo que deben, de cualquier fecha" tono={r.pendiente > 0n ? "aviso" : "neutro"} />
        <Cifra etiqueta="Días en pagar" valor={r.promedio === null ? "—" : r.promedio} nota="Promedio desde la fecha de la factura" />
      </Cifras>

      <Panel titulo="Facturado y cobrado, mes por mes">
        <ColumnasPorMes nombres={["Facturado", "Cobrado", "Diferencia"]} puntos={r.meses.map((m) => ({
          clave: m.mes, corto: nombreDeMes(m.mes).slice(0, 3), largo: nombreDeMes(m.mes), ingresos: m.facturado, gastos: m.cobrado,
          marcado: dentro.has(m.mes), href: `/firma/${fid}/negocio/cobros?${aConsulta(periodoDe("mes", m.mes), filtro)}`,
        }))} />
        <details style={{ marginTop: 12 }}>
          <summary>Ver los números</summary>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Mes</th><th className="num">Facturado</th><th className="num">Cobrado</th></tr></thead>
              <tbody>{r.meses.map((m) => <tr key={m.mes}><td style={{ textTransform: "capitalize" }}>{nombreDeMes(m.mes)}</td><td className="num">{verMonto(m.facturado)}</td><td className="num">{verMonto(m.cobrado)}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </Panel>

      <Panel titulo="Quién debe más">
        <Barras barras={lasPrimeras(deudores, 10).map((d) => ({ ...d, href: d.clave === "resto" ? undefined : aCobros(d.clave) }))} vacio="Nadie debe nada." />
      </Panel>

      <Panel titulo="Cliente por cliente" total={r.filas.length}>
        {r.filas.length === 0 ? <Vacio titulo="No hay clientes con ese filtro" texto="Quita el filtro para ver todos." /> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th className="num">Facturado</th><th className="num">Cobrado</th><th className="num">Pendiente hoy</th><th className="num">Días en pagar</th><th className="num">Promesas incumplidas</th></tr></thead>
              <tbody>
                {r.filas.map((f) => (
                  <tr key={f.clienteId}>
                    <td><Link href={aCobros(f.clienteId)}>{f.cliente}</Link></td>
                    <td className="num">{verMonto(f.facturado)}</td>
                    <td className="num">{verMonto(f.cobrado)}</td>
                    <td className="num">{verMonto(f.pendiente)}</td>
                    <td className="num">{f.promedio ?? "—"}</td>
                    <td className="num">{f.incumplidas || "—"}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th>Total</th><th className="num">{verMonto(r.facturado)}</th><th className="num">{verMonto(r.cobrado)}</th><th className="num">{verMonto(r.pendiente)}</th><th className="num">{r.promedio ?? "—"}</th><th className="num">{r.promesas.length || "—"}</th></tr></tfoot>
            </table>
          </div>
        )}
      </Panel>

      <Panel titulo="Cuántas veces se cobró cada factura" total={r.facturas.length}>
        {r.facturas.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay facturas de este período ni pendientes.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Factura</th><th>Cliente</th><th>Fecha</th><th className="num">Total</th><th className="num">Debe</th><th className="num">Veces cobrada</th></tr></thead>
              <tbody>
                {r.facturas.map((f) => (
                  <tr key={f.id}>
                    <td><Link href={`/e/${propia}/facturas/${f.id}`}>{f.ncf}</Link></td>
                    <td>{f.cliente}</td>
                    <td>{verFecha(f.fecha)}</td>
                    <td className="num">{verMonto(f.total)}</td>
                    <td className="num">{verMonto(f.saldo)}</td>
                    <td className="num">{f.veces}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sub" style={{ margin: "10px 0 0" }}>Salen las del período y las que siguen sin pagar. «Veces cobrada» son los días en que se anotó un cobro o se le envió el mensaje.</p>
      </Panel>

      <div className="gf-rejilla">
        <Panel titulo="Promesas de pago incumplidas" total={r.promesas.length}>
          {r.promesas.length === 0 ? <p className="sub" style={{ margin: 0 }}>Ninguna en este período.</p> : (
            <ul className="ui-partidas">{r.promesas.map((x, i) => <li key={i} className="ui-partida-fija"><strong>{x.cliente}</strong><span className="sub">Para el {verFecha(x.fecha)} · {x.nota}</span></li>)}</ul>
          )}
        </Panel>
        <Panel titulo="Suspensiones y activaciones" total={r.suspensiones.length + r.activaciones.length}>
          {r.suspensiones.length + r.activaciones.length === 0 ? <p className="sub" style={{ margin: 0 }}>Ninguna en este período.</p> : (
            <ul className="ui-partidas">
              {r.suspensiones.map((s) => <li key={`s${s.id}`} className="ui-partida-fija"><strong>{s.cliente}</strong><span className="sub">Suspendido el {verFecha(s.desde)}</span></li>)}
              {r.activaciones.map((s) => <li key={`a${s.id}`} className="ui-partida-fija"><strong>{s.cliente}</strong><span className="sub">Activado el {verFecha(s.levantada!)} {s.como === "pago" ? "al pagar" : "con autorización"}</span></li>)}
            </ul>
          )}
        </Panel>
      </div>
    </MarcoNegocio>
  );
}
