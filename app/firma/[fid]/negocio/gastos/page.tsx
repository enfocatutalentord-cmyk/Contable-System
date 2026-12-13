import { Chip, Cifra, Cifras, Panel, type Tono } from "@/app/ui/componentes";
import { Medidor } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { type Consulta } from "@/lib/negocio";
import { reporteGastos } from "@/lib/negocio-reportes";
import { estadoPartida } from "@/lib/presupuesto";
import { comparado, entrarAlNegocio, MarcoNegocio, rd, SinEmpresa } from "../comun";
import { Evolucion } from "../evolucion";

export const metadata = { title: "Ingresos y gastos · Empire Tax & Legal" };

const tono: Record<ReturnType<typeof estadoPartida>, Tono> = { "Sin presupuesto": "neutro", Excedido: "peligro", "Cerca del límite": "aviso", Dentro: "ok" };

export default async function IngresosYGastos({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, hoy } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const r = await conEmpresa(propia, (tx) => reporteGastos(tx, periodo, hoy));
  const presupuestado = r.totales.presupuestado;

  return (
    <MarcoNegocio fid={fid} actual="gastos" periodo={periodo} filtro={{ clienteId: null, tipoCliente: null }} hoy={hoy}
      descripcion="Lo que entró contra lo que se pagó, el presupuesto contra lo real, lo que quedó sin pagar y el saldo de cada banco.">
      <Cifras>
        <Cifra etiqueta="Ingresos" valor={rd(r.totales.ingresos)} nota={comparado(r.totales.ingresos, r.antes.map((a) => ({ texto: a.texto, monto: a.totales.ingresos })))} />
        <Cifra etiqueta="Gastos pagados" valor={rd(r.totales.gastos)}
          nota={presupuestado > 0n ? `De ${rd(presupuestado)} presupuestados` : "Sin presupuesto cargado en este período"} tono={presupuestado > 0n && r.totales.gastos > presupuestado ? "peligro" : "neutro"} />
        <Cifra etiqueta="Utilidad" valor={rd(r.totales.utilidad)} tono={r.totales.utilidad < 0n ? "peligro" : "ok"} nota="Ingresos menos gastos, antes de ahorro y deudas" />
        <Cifra etiqueta="Sin pagar" valor={rd(r.totalSinPagar)} nota={`Lo que vence hasta el ${verFecha(periodo.hasta)}`} tono={r.totalSinPagar > 0n ? "aviso" : "neutro"} />
      </Cifras>

      <Panel titulo="Mes por mes">
        <Evolucion fid={fid} ruta="/gastos" periodo={periodo} meses={r.meses} abierta />
      </Panel>

      <Panel titulo="Presupuesto contra lo gastado" total={r.categorias.length}>
        {r.categorias.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay gastos ni presupuesto en este período.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Categoría</th><th style={{ width: "22%" }} aria-label="Avance" /><th className="num">Presupuesto</th><th className="num">Gastado</th><th className="num">Queda</th><th>Estado</th></tr></thead>
              <tbody>
                {r.categorias.map((c) => {
                  const e = estadoPartida(c.presupuesto, c.real);
                  return (
                    <tr key={c.categoria}>
                      <td>{c.categoria}</td>
                      <td><Medidor real={c.real} presupuesto={c.presupuesto} /></td>
                      <td className="num">{verMonto(c.presupuesto)}</td>
                      <td className="num">{verMonto(c.real)}</td>
                      <td className="num" style={c.presupuesto - c.real < 0n ? { color: "var(--peligro)" } : undefined}>{c.presupuesto > 0n ? verMonto(c.presupuesto - c.real) : "—"}</td>
                      <td><Chip tono={tono[e]}>{e}</Chip></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <p className="sub" style={{ margin: "10px 0 0" }}>La raya de cada barra marca lo presupuestado.</p>
      </Panel>

      <Panel titulo="Lo que quedó sin pagar" total={r.sinPagar.length}>
        {r.sinPagar.length === 0 ? <p className="sub" style={{ margin: 0 }}>No queda nada por pagar de lo que vence hasta el {verFecha(periodo.hasta)}.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>A quién</th><th>Qué es</th><th>Vence</th><th className="num">Monto</th></tr></thead>
              <tbody>
                {r.sinPagar.map((x, i) => (
                  <tr key={i}>
                    <td>{x.quien}</td><td>{x.detalle}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{verFecha(x.fecha)} {x.fecha < hoy && <Chip tono="peligro">Vencido</Chip>}</td>
                    <td className="num">{verMonto(x.monto)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot><tr><th colSpan={3}>Total</th><th className="num">{verMonto(r.totalSinPagar)}</th></tr></tfoot>
            </table>
          </div>
        )}
      </Panel>

      <Panel titulo="Saldo de cada banco" total={r.bancos.length}>
        {r.bancos.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no hay movimientos en bancos ni en caja.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cuenta</th><th className="num">Entró en el período</th><th className="num">Salió en el período</th><th className="num">Saldo al final</th></tr></thead>
              <tbody>
                {r.bancos.map((b) => (
                  <tr key={b.id}><td>{b.nombre}</td><td className="num">{verMonto(b.entradas)}</td><td className="num">{verMonto(b.salidas)}</td>
                    <td className="num" style={b.saldo < 0n ? { color: "var(--peligro)" } : undefined}>{verMonto(b.saldo)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="sub" style={{ margin: "10px 0 0" }}>Son los saldos según la contabilidad.</p>
      </Panel>
    </MarcoNegocio>
  );
}
