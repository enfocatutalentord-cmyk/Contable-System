import { ColumnasPorMes } from "@/app/ui/graficas";
import { verMonto } from "@/lib/montos";
import { nombreDeMes, periodoDe, aConsulta, type MesDinero, type PeriodoNegocio } from "@/lib/negocio";

// La gráfica de los doce meses y su tabla. Al tocar un mes se abre ese mes.
export function Evolucion({ fid, ruta, periodo, meses, abierta = false }: { fid: string; ruta: string; periodo: PeriodoNegocio; meses: MesDinero[]; abierta?: boolean }) {
  const dentro = new Set(periodo.meses);
  const tabla = (
    <div className="ui-tabla">
      <table>
        <thead><tr><th>Mes</th><th className="num">Ingresos</th><th className="num">Gastos</th><th className="num">Utilidad</th><th className="num">Ahorro</th><th className="num">Abonos a deudas</th></tr></thead>
        <tbody>
          {meses.map((m) => (
            <tr key={m.mes} style={dentro.has(m.mes) ? { fontWeight: 700 } : undefined}>
              <td style={{ textTransform: "capitalize", whiteSpace: "nowrap" }}>{nombreDeMes(m.mes)}</td>
              <td className="num">{verMonto(m.ingresos)}</td>
              <td className="num">{verMonto(m.gastos)}</td>
              <td className="num" style={m.utilidad < 0n ? { color: "var(--peligro)" } : undefined}>{verMonto(m.utilidad)}</td>
              <td className="num">{verMonto(m.ahorro)}</td>
              <td className="num">{verMonto(m.deuda)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <>
      <ColumnasPorMes puntos={meses.map((m) => ({
        clave: m.mes, corto: nombreDeMes(m.mes).slice(0, 3), largo: nombreDeMes(m.mes), ingresos: m.ingresos, gastos: m.gastos,
        marcado: dentro.has(m.mes), href: `/firma/${fid}/negocio${ruta}?${aConsulta(periodoDe("mes", m.mes))}`,
      }))} />
      {abierta ? <div style={{ marginTop: 14 }}>{tabla}</div> : <details style={{ marginTop: 12 }}><summary>Ver los números</summary>{tabla}</details>}
    </>
  );
}
