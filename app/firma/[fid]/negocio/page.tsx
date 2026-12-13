import Link from "next/link";
import { Cifra, Cifras, Panel } from "@/app/ui/componentes";
import { Barras } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { verMonto } from "@/lib/montos";
import { aConsulta, lasPrimeras, type Consulta } from "@/lib/negocio";
import { reporteResumen } from "@/lib/negocio-reportes";
import { comparado, entrarAlNegocio, MarcoNegocio, rd, SinEmpresa } from "./comun";
import { Evolucion } from "./evolucion";

export const metadata = { title: "Reportes del negocio · Empire Tax & Legal" };

export default async function ReportesDelNegocio({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, hoy } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const r = await conEmpresa(propia, (tx) => reporteResumen(tx, periodo));
  const q = aConsulta(periodo);
  const base = `/firma/${fid}/negocio`;

  return (
    <MarcoNegocio fid={fid} actual="resumen" periodo={periodo} filtro={{ clienteId: null, tipoCliente: null }} hoy={hoy}
      descripcion="Cómo va Empire, con números. Los ingresos son lo cobrado y los gastos lo pagado, igual que en el presupuesto. Solo lo ve quien ve el negocio.">
      <Cifras>
        <Cifra etiqueta="Ingresos (lo cobrado)" valor={rd(r.totales.ingresos)} href={`${base}/ingresos?${q}`}
          nota={comparado(r.totales.ingresos, r.antes.map((a) => ({ texto: a.texto, monto: a.totales.ingresos })))} />
        <Cifra etiqueta="Gastos (lo pagado)" valor={rd(r.totales.gastos)} href={`${base}/gastos?${q}`}
          nota={comparado(r.totales.gastos, r.antes.map((a) => ({ texto: a.texto, monto: a.totales.gastos })))} />
        <Cifra etiqueta="Utilidad" valor={rd(r.totales.utilidad)} href={`${base}/gastos?${q}`} tono={r.totales.utilidad < 0n ? "peligro" : "ok"}
          nota={comparado(r.totales.utilidad, r.antes.map((a) => ({ texto: a.texto, monto: a.totales.utilidad })))} />
        <Cifra etiqueta="Descuentos dados" valor={rd(r.descontado)} href={`${base}/descuentos?${q}`}
          nota={comparado(r.descontado, r.antes.map((a) => ({ texto: a.texto, monto: a.descontado })))} />
      </Cifras>

      <Panel titulo="Ingresos y gastos, mes por mes">
        <Evolucion fid={fid} ruta="" periodo={periodo} meses={r.meses} />
      </Panel>

      <div className="gf-rejilla">
        <Panel titulo="De dónde vino el dinero" acciones={<Link href={`${base}/ingresos?${q}`}>Ver todo</Link>}>
          <Barras barras={lasPrimeras(r.porServicio)} vacio="No se cobró nada en este período." />
        </Panel>
        <Panel titulo="Quiénes más pagaron" acciones={<Link href={`${base}/ingresos?${q}`}>Ver todos</Link>}>
          <Barras barras={lasPrimeras(r.porCliente).map((c) => ({ ...c, href: c.clave === "resto" ? undefined : `${base}/ingresos?${aConsulta(periodo, { clienteId: c.clave, tipoCliente: null })}` }))}
            vacio="Ningún cliente pagó en este período." />
        </Panel>
        <Panel titulo="En qué se gastó" acciones={<Link href={`${base}/gastos?${q}`}>Contra el presupuesto</Link>}>
          <Barras barras={lasPrimeras(r.porGasto.map((g) => ({ clave: g.categoria, nombre: g.categoria, monto: g.real })))} vacio="No se pagó ningún gasto en este período." />
        </Panel>
        <Panel titulo="Los bancos al final del período" total={r.bancos.length}>
          {r.bancos.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no hay movimientos en bancos ni en caja.</p> : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuenta</th><th className="num">Saldo</th></tr></thead>
                <tbody>{r.bancos.map((b) => <tr key={b.id}><td>{b.nombre}</td><td className="num" style={b.saldo < 0n ? { color: "var(--peligro)" } : undefined}>{verMonto(b.saldo)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </MarcoNegocio>
  );
}
