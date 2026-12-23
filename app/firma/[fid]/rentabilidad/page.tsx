import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { moverMes, nombreMes, verTiempo } from "@/lib/bitacora";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { calcularRentabilidad, estadoDeMargen, leerPeriodo, margen, type Rentabilidad } from "@/lib/rentabilidad";
import { Configurar } from "./configurar";

export const metadata = { title: "Rentabilidad · Empire Tax & Legal" };

type Busqueda = { mes?: string; anio?: string; de?: string; a?: string; ver?: string };

// Rentabilidad por cliente (rediseño, entrega 13): lo facturado menos lo que cuesta atenderlo, con los gastos del Presupuesto repartidos
// entre el tiempo de los trabajos. Solo administradoras que ven el negocio.
export default async function PantallaRentabilidad({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Busqueda> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const hoy = hoyISO();
  const p = leerPeriodo(sp.mes, sp.anio, hoy, sp.de, sp.a);
  const config = sp.ver === "config";
  const base = `/firma/${fid}/rentabilidad`;
  const nombrePeriodo = p.tipo === "mes" ? nombreMes(p.mes) : p.tipo === "anio" ? `el año ${p.anio}` : `${nombreMes(p.desde.slice(0, 7))} a ${nombreMes(p.hasta.slice(0, 7))}`;

  const pestanas = (
    <nav className="ui-pastillas" aria-label="Secciones" style={{ marginBottom: 12 }}>
      <Link className="ui-pastilla" href={base} aria-current={!config ? "true" : undefined}>Por cliente</Link>
      <Link className="ui-pastilla" href={`${base}?ver=config`} aria-current={config ? "true" : undefined}>Tiempos y costos</Link>
    </nav>
  );
  const migas = [{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Rentabilidad" }];
  if (config) {
    return (
      <Pagina migas={migas} titulo="Rentabilidad" descripcion="Cuánto tarda cada servicio y cada tarea fija, y lo que se asigna a cada persona. Con esto se calcula lo que cuesta atender a cada cliente.">
        {pestanas}
        <Configurar fid={fid} propiaId={firma.empresa_propia_id} />
      </Pagina>
    );
  }

  const clientes = (await clientesDeFirma(fid, usuario.id, true, true)).filter((c) => !c.propia);
  const r = await calcularRentabilidad({ firmaId: fid, propiaId: firma.empresa_propia_id, clientes, periodo: p });
  const suma = r.filas.reduce((s, f) => ({ facturado: s.facturado + f.facturado, cobrado: s.cobrado + f.cobrado, minutos: s.minutos + f.minutos, costo: s.costo + (f.costo ?? 0n) }),
    { facturado: 0n, cobrado: 0n, minutos: 0, costo: 0n });
  const hayCosto = r.costoHora !== null;
  const ganancia = hayCosto ? suma.facturado - suma.costo : null;
  const marcados = r.filas.filter((f) => ["perdida", "poco"].includes(estadoDeMargen(f.facturado, f.ganancia, r.margenMinimo) ?? "")).length;

  return (
    <Pagina
      migas={migas}
      titulo="Rentabilidad"
      descripcion={`Lo que se le facturó a cada cliente en ${nombrePeriodo} (sin ITBIS), menos lo que costó atenderlo: los gastos pagados del Presupuesto repartidos entre el tiempo de los trabajos hechos. Solo la ven las administradoras.`}
    >
      {pestanas}
      <nav className="ui-filtros" aria-label="Período">
        <Link className="ui-boton chico" href={`${base}?mes=${moverMes(p.mes, -1)}`}>← {nombreMes(moverMes(p.mes, -1))}</Link>
        <Link className={`ui-boton chico${p.tipo === "mes" ? " primario" : ""}`} href={`${base}?mes=${p.mes}`}>{nombreMes(p.mes)}</Link>
        <Link className="ui-boton chico" href={`${base}?mes=${moverMes(p.mes, 1)}`}>{nombreMes(moverMes(p.mes, 1))} →</Link>
        <Link className={`ui-boton chico${p.tipo === "anio" ? " primario" : ""}`} href={`${base}?anio=${p.anio}`}>Todo {p.anio}</Link>
      </nav>
      <form className="ui-filtros" aria-label="Rango de meses">
        <label>Desde<input type="month" name="de" defaultValue={p.desde.slice(0, 7)} required /></label>
        <label>Hasta<input type="month" name="a" defaultValue={p.hasta.slice(0, 7)} required /></label>
        <button className="ui-boton chico">Ver el rango</button>
      </form>

      <Cifras>
        <Cifra etiqueta="Facturado a clientes" valor={`RD$${verMonto(suma.facturado)}`} nota={`Cobrado RD$${verMonto(suma.cobrado)}`} />
        <Cifra etiqueta="Costo de la hora" valor={r.costoHora === null ? "—" : `RD$${verMonto(r.costoHora)}`}
          nota={r.costoHora === null ? (r.minutos === 0 ? "No hay tiempo de trabajos" : "No hay gastos pagados") : r.fijo ? "Fijo, escrito por ti" : "Gastos ÷ horas de trabajo"} />
        <Cifra etiqueta="Ganancia" valor={ganancia === null ? "—" : `RD$${verMonto(ganancia)}`}
          nota={ganancia !== null && margen(suma.facturado, ganancia) !== null ? `${margen(suma.facturado, ganancia)} % de lo facturado` : undefined}
          tono={ganancia !== null && ganancia < 0n ? "peligro" : "neutro"} />
        <Cifra etiqueta="Con pérdida o poco margen" valor={hayCosto ? marcados : "—"} tono={marcados ? "peligro" : "neutro"} nota={`Menos de ${r.margenMinimo} %`} />
      </Cifras>

      <div className="ui-pila">
        {r.sinEstandar.length > 0 && (
          <div className="ui-nota aviso">
            Hay trabajos hechos que no suman tiempo porque no se anotó y no tienen tiempo estándar:{" "}
            {r.sinEstandar.slice(0, 6).map((x) => `${x.que} (${x.veces})`).join(", ")}{r.sinEstandar.length > 6 ? ` y ${r.sinEstandar.length - 6} más` : ""}.{" "}
            <Link href={`${base}?ver=config`}>Poner los tiempos</Link>
          </div>
        )}
        <Gastos r={r} fid={fid} />

        {r.filas.length === 0 ? (
          <div className="ui-panel"><Vacio titulo="No hay facturas ni trabajos en este período" texto="Prueba con otro mes o mira todo el año." /></div>
        ) : (
          <div className="ui-tabla">
            <table>
              <thead>
                <tr><th>Cliente</th><th className="num">Iguala</th><th className="num">Servicios</th><th className="num">Total</th><th className="num">Tiempo</th><th className="num">Costo</th><th className="num">Ganancia</th><th className="num">Margen</th></tr>
              </thead>
              <tbody>
                {r.filas.map((f) => {
                  const estado = estadoDeMargen(f.facturado, f.ganancia, r.margenMinimo);
                  const rojo = estado === "perdida" || estado === "poco";
                  const m = f.ganancia === null ? null : margen(f.facturado, f.ganancia);
                  return (
                    <tr key={f.empresaId}>
                      <td>
                        <Link href={`/e/${f.empresaId}/bitacora?mes=${p.mes}`}>{f.nombre}</Link>{" "}
                        {estado === "perdida" && <Chip tono="peligro">Pérdida</Chip>}
                        {estado === "poco" && <Chip tono="peligro">Poco margen</Chip>}
                        {f.trabajos.length > 0 ? (
                          <details>
                            <summary className="sub">{f.trabajos.length === 1 ? "1 trabajo" : `${f.trabajos.length} trabajos`}</summary>
                            <ul className="sub" style={{ margin: "4px 0 0", paddingLeft: 18 }}>
                              {f.trabajos.map((t, i) => <li key={i}>{verFecha(t.fecha)} · {t.que} · {verTiempo(t.minutos)} ({t.anotado ? "anotado" : "estándar"})</li>)}
                            </ul>
                          </details>
                        ) : <div className="sub" style={{ margin: 0 }}>Sin tiempo de trabajos</div>}
                      </td>
                      <td className="num">{verMonto(f.iguala)}</td>
                      <td className="num">{verMonto(f.servicios)}</td>
                      <td className="num">{verMonto(f.facturado)}</td>
                      <td className="num">{f.minutos ? verTiempo(f.minutos) : "—"}</td>
                      <td className="num">{f.costo === null ? "—" : verMonto(f.costo)}</td>
                      <td className="num" style={rojo ? { color: "var(--peligro)" } : undefined}>{f.ganancia === null ? "—" : verMonto(f.ganancia)}</td>
                      <td className="num" style={rojo ? { color: "var(--peligro)" } : undefined}>{m === null ? "—" : `${m} %`}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr>
                  <th>Total</th>
                  <th className="num">{verMonto(r.filas.reduce((s, f) => s + f.iguala, 0n))}</th>
                  <th className="num">{verMonto(r.filas.reduce((s, f) => s + f.servicios, 0n))}</th>
                  <th className="num">{verMonto(suma.facturado)}</th>
                  <th className="num">{suma.minutos ? verTiempo(suma.minutos) : "—"}</th>
                  <th className="num">{hayCosto ? verMonto(suma.costo) : "—"}</th>
                  <th className="num">{ganancia === null ? "—" : verMonto(ganancia)}</th>
                  <th className="num">{ganancia === null || margen(suma.facturado, ganancia) === null ? "—" : `${margen(suma.facturado, ganancia)} %`}</th>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </div>
    </Pagina>
  );
}

// De dónde sale el costo de la hora.
function Gastos({ r, fid }: { r: Rentabilidad; fid: string }) {
  const porDia = r.diasLaborables ? r.gastos.total / BigInt(r.diasLaborables) : null;
  return (
    <Panel titulo="De dónde sale el costo" total={`RD$ ${verMonto(r.gastos.total)}`} acciones={<Link className="ui-boton chico" href={`/firma/${fid}/empire/presupuesto`}>Presupuesto</Link>}>
      <p style={{ marginTop: 0 }}>
        Gastos pagados RD${verMonto(r.gastos.total)}
        {porDia !== null && <> · {r.diasLaborables} días laborables · RD${verMonto(porDia)} por día</>}
        {" "}· {r.minutos ? `${verTiempo(r.minutos)} de trabajos` : "sin tiempo de trabajos"}.
        {r.fijo && " Se está usando el costo por hora que escribiste, no estos gastos."}
      </p>
      {r.gastos.categorias.length > 0 && (
        <div className="ui-tabla">
          <table>
            <tbody>{r.gastos.categorias.map((c) => <tr key={c.nombre}><td>{c.nombre}</td><td className="num">{verMonto(c.monto)}</td></tr>)}</tbody>
          </table>
        </div>
      )}
      <p className="sub" style={{ marginBottom: 0 }}>No entran el ITBIS ni el impuesto sobre la renta, ni el ahorro, los pagos de deudas o los gastos personales. Si el período no ha terminado, faltan los gastos que aún no se pagan.</p>
    </Panel>
  );
}
