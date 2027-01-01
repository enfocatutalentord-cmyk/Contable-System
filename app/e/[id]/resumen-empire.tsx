import Link from "next/link";
import { Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { ColumnasPorMes, Medidor } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { verFecha, verMonto } from "@/lib/montos";
import { moverMeses, nombreDeMes } from "@/lib/negocio";
import { periodoReporte } from "@/lib/reportes-empire";
import { resumenContable } from "@/lib/resumen-contable";

// Resumen de Contabilidad (fase 2, entrega 9). Solo lo ve quien administra y ve el negocio; no se escribe nada aquí.
export async function ResumenEmpire({ id, firmaId, hoy, mes, periodo, arriba }: {
  id: string; firmaId: string; hoy: string; mes?: string; periodo?: string; arriba: React.ReactNode;
}) {
  const p = periodoReporte(mes, periodo, hoy);
  const r = await conEmpresa(id, (tx) => resumenContable(tx, { desde: p.desde, hasta: p.hasta, hoy }));
  const nombre = p.anio ? `el año ${p.mes.slice(0, 4)}` : nombreDeMes(p.mes);
  const consulta = (m: string, anio = p.anio) => `mes=${m}${anio ? "&periodo=anio" : ""}`;
  const firma = `/firma/${firmaId}`;
  const presupuesto = `${firma}/empire/presupuesto`;
  const delMes = `anio=${p.mes.slice(0, 4)}&mes=${Number(p.mes.slice(5, 7))}`;
  const paso = p.anio ? 12 : 1;
  return (
    <Pagina migas={[{ texto: "Contabilidad" }, { texto: "Resumen" }]} titulo="Resumen"
      descripcion={`Cómo va la firma en ${nombre}. Los ingresos son lo cobrado y los gastos lo pagado. Sale de la facturación, el presupuesto, los bancos, los impuestos y los empleados.`}
      acciones={<a className="ui-boton" href={`${firma}/empire/resumen?${consulta(p.mes)}`} target="_blank" rel="noreferrer">PDF</a>}>
      {arriba}
      <nav className="ui-pastillas" aria-label="Período" style={{ marginBottom: 14, alignItems: "center", flexWrap: "wrap" }}>
        <Link className="ui-pastilla" href={`/e/${id}?${consulta(moverMeses(p.mes, -paso))}`} aria-label="Anterior">←</Link>
        <strong style={{ minWidth: 150, textAlign: "center" }}>{nombre.charAt(0).toUpperCase() + nombre.slice(1)}</strong>
        <Link className="ui-pastilla" href={`/e/${id}?${consulta(moverMeses(p.mes, paso))}`} aria-label="Siguiente">→</Link>
        <Link className="ui-pastilla" href={`/e/${id}?${consulta(p.mes, false)}`} aria-current={!p.anio ? "page" : undefined}>Mes</Link>
        <Link className="ui-pastilla" href={`/e/${id}?${consulta(p.mes, true)}`} aria-current={p.anio ? "page" : undefined}>Año</Link>
      </nav>
      <Cifras>
        <Cifra etiqueta="Ingresos cobrados" valor={verMonto(r.cobrado)} nota={`facturado ${verMonto(r.facturado)}`} href={`/e/${id}/facturas/reportes`} />
        <Cifra etiqueta="Gastos pagados" valor={verMonto(r.gastos)} nota={r.presupuestado ? `presupuestado ${verMonto(r.presupuestado)}` : "sin presupuesto"}
          tono={r.presupuestado && r.gastos > r.presupuestado ? "aviso" : "neutro"} href={`${presupuesto}?ver=presupuesto&${delMes}`} />
        <Cifra etiqueta={p.anio ? "Ganancia del año" : "Ganancia del mes"} valor={verMonto(r.ganancia)} nota={`en lo que va del año ${verMonto(r.gananciaAnio)}`}
          tono={r.ganancia < 0n ? "peligro" : "ok"} href={`${firma}/negocio/gastos?p=${p.anio ? "anio" : "mes"}&m=${p.mes}`} />
        <Cifra etiqueta="Dinero en bancos" valor={verMonto(r.bancos)} nota={r.conciliadoHasta ? `conciliado hasta ${verFecha(r.conciliadoHasta)}` : "sin conciliaciones"} href={`/e/${id}/bancos`} />
      </Cifras>

      <div className="ui-pila">
        {r.avisos.length > 0 && (
          <div className="ui-nota aviso">
            <strong>Avisos de contabilidad</strong>
            <ul style={{ margin: "6px 0 0", paddingLeft: 20 }}>
              {r.avisos.map((a, i) => <li key={i}><Link href={a.ruta === "conciliar" ? `${firma}/empire/conciliar` : `/e/${id}${a.ruta}`}>{a.texto}</Link></li>)}
            </ul>
          </div>
        )}
        <Panel titulo="Presupuesto contra lo real" total={r.presupuestado ? `RD$ ${verMonto(r.gastos)} de ${verMonto(r.presupuestado)}` : `RD$ ${verMonto(r.gastos)}`}>
          {r.categorias.length === 0 ? <p className="sub" style={{ margin: 0 }}>Sin gastos ni montos presupuestados en {nombre}.</p> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Categoría</th><th style={{ width: "40%" }}>Avance</th><th className="num">Gastado</th><th className="num">Presupuestado</th></tr></thead>
              <tbody>
                {r.categorias.map((c) => {
                  const llego = c.presupuesto > 0n && c.real >= c.presupuesto;
                  return (
                    <tr key={c.categoria}>
                      <td>{c.categoria}{llego && <> <small style={{ color: "var(--dorado, #b88a40)" }}>· {c.real > c.presupuesto ? "pasó" : "llegó"}</small></>}</td>
                      <td><Medidor real={c.real} presupuesto={c.presupuesto} /></td>
                      <td className="num">{verMonto(c.real)}</td>
                      <td className="num">{verMonto(c.presupuesto)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table></div>
          )}
        </Panel>
        <Panel titulo="Últimos 12 meses">
          <ColumnasPorMes nombres={["Ingresos", "Gastos", "Ganancia"]} puntos={r.meses.map((m) => ({
            clave: m.mes, corto: nombreDeMes(m.mes).slice(0, 3), largo: nombreDeMes(m.mes), ingresos: m.ingresos, gastos: m.gastos,
            marcado: m.mes >= p.desde.slice(0, 7) && m.mes <= p.mes, href: `/e/${id}?${consulta(m.mes, false)}`,
          }))} />
        </Panel>
        <Panel titulo="Por cobrar" total={`RD$ ${verMonto(r.porCobrar.total)}`} acciones={<Link className="ui-boton chico" href={`/e/${id}/cxc`}>Ver todo</Link>}>
          <Cifras>
            <Cifra etiqueta="Vencido" valor={verMonto(r.porCobrar.vencido)} tono={r.porCobrar.vencido > 0n ? "peligro" : "neutro"} />
            <Cifra etiqueta="Por vencer" valor={verMonto(r.porCobrar.porVencer)} />
          </Cifras>
          {r.porCobrar.clientes.length > 0 && (
            <div className="ui-tabla"><table>
              <thead><tr><th>Los que más deben</th><th className="num">Días de atraso</th><th className="num">Debe</th></tr></thead>
              <tbody>{r.porCobrar.clientes.map((c) => <tr key={c.cliente}><td>{c.cliente}</td><td className="num">{c.diasAtraso > 0 ? c.diasAtraso : 0}</td><td className="num">{verMonto(c.saldo)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>
        <Panel titulo="Próximos pagos" total={r.porPagar.length ? `${r.porPagar.length}` : "ninguno"} acciones={<Link className="ui-boton chico" href={`${presupuesto}?ver=pagar`}>Por pagar</Link>}>
          {r.porPagar.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay pagos anotados.</p> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Fecha</th><th>A quién</th><th>Qué</th><th className="num">Monto</th></tr></thead>
              <tbody>{r.porPagar.map((x, i) => <tr key={i}><td>{verFecha(x.fecha)}</td><td>{x.quien}</td><td>{x.detalle}</td><td className="num">{verMonto(x.monto)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>
        <Panel titulo="Impuestos del mes" total={r.impuestos.length ? `${r.impuestos.length}` : "ninguno"} acciones={<Link className="ui-boton chico" href={`/e/${id}/dgii`}>Reportes DGII</Link>}>
          {r.impuestos.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay impuestos confirmados en el perfil fiscal.</p> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Impuesto</th><th>Fecha</th><th>Estado</th><th className="num">Monto</th></tr></thead>
              <tbody>{r.impuestos.map((x, i) => <tr key={i}><td>{x.concepto}</td><td>{x.fecha ? verFecha(x.fecha) : "—"}</td><td>{x.estado}</td><td className="num">{x.monto === null ? "—" : verMonto(x.monto)}</td></tr>)}</tbody>
            </table></div>
          )}
        </Panel>
        <Panel titulo="Nómina del mes (estimada)" total={r.nomina.empleados ? `RD$ ${verMonto(r.nomina.neto)} neto` : "sin empleados"}>
          {r.nomina.empleados === 0 ? <p className="sub" style={{ margin: 0 }}>Empire no tiene empleados registrados.</p> : (
            <>
              <Cifras>
                <Cifra etiqueta="Empleados" valor={r.nomina.empleados} nota={r.nomina.sinSueldo ? `${r.nomina.sinSueldo} sin sueldo escrito` : undefined} />
                <Cifra etiqueta="Sueldos" valor={verMonto(r.nomina.sueldos)} />
                <Cifra etiqueta="Descuentos" valor={verMonto(r.nomina.descuentos)} nota="AFP, salud e ISR" />
                <Cifra etiqueta="Neto" valor={verMonto(r.nomina.neto)} />
              </Cifras>
              <p className="sub" style={{ margin: 0 }}>Calculada con los sueldos registrados hoy; no es la nómina pagada. Esa llega con Laboral dentro de Contabilidad.</p>
            </>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
