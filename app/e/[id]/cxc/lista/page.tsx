import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { ESTADOS_PROMESA, historialDePago, listaDeCobros, SITUACIONES, type FilaCobro, type Movimiento, type Situacion } from "@/lib/cobranza";
import { conEmpresa } from "@/lib/db";
import { nombrePeriodo } from "@/lib/igualas";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { listarSuspensiones, queFalta, resumenSuspension } from "@/lib/suspensiones";
import { PestanasFacturacion } from "../../facturacion-pestanas";
import { PestanasPagos } from "../../cobros/pestanas-pagos";
import { anotarCobroAccion, hacerCargoAccion, levantarSuspensionAccion } from "../../cobranza-acciones";

export const metadata = { title: "Lista de cobros · Empire Tax & Legal" };

const TONO: Record<Situacion, Tono> = { suspendido: "peligro", pendiente: "aviso", promesa: "info", al_dia: "ok" };
const TONO_PROMESA: Record<string, Tono> = { vigente: "info", cumplida: "ok", incumplida: "peligro", cambiada: "neutro" };
const TIPO_MOVIMIENTO: Record<Movimiento["tipo"], string> = { nota: "Nota", mensaje: "Mensaje de cobro", pago: "Pago" };
const FILTROS = { todos: "Todos", hoy: "Para hoy", suspendido: "Suspendidos", pendiente: "Pendientes", promesa: "Con promesa", al_dia: "Al día" } as const;
type Filtro = keyof typeof FILTROS;
const meses = (f: FilaCobro) => f.meses.map((m) => nombrePeriodo(m.periodo)).join(", ");

// Lista de cobros (reconstrucción, entrega 2b): a quién cobrarle, cuánto debe y de qué meses, qué dijo la última vez y cómo paga.
export default async function ListaDeCobros({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ ver?: string; q?: string; cliente?: string; empresa?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { permisos, pestanas, autorizaDescuentos } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const base = `/e/${id}/cxc/lista`;

  // Desde la ficha o el resumen de un cliente se llega con su empresa: se busca cómo está en la facturación.
  if (sp.empresa && esUuid(sp.empresa)) {
    const [c] = await conEmpresa(id, (tx) => tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_vinculada_id = ${sp.empresa!} AND empresa_id = ${id}`);
    redirect(c ? `${base}?cliente=${c.id}` : base);
  }

  if (sp.cliente) {
    if (!esUuid(sp.cliente)) notFound();
    const d = await conEmpresa(id, async (tx) => {
      const [fila] = await listaDeCobros(tx, hoy, sp.cliente);
      return fila ? { fila, h: await historialDePago(tx, sp.cliente!, hoy), suspensiones: await listarSuspensiones(tx, { clienteId: sp.cliente }) } : null;
    });
    if (!d) notFound();
    const { fila, h, suspensiones } = d;
    const abierta = suspensiones.find((s) => !s.levantada);
    const anteriores = suspensiones.filter((s) => s.levantada);
    return (
      <Pagina
        migas={[{ texto: "Facturación" }, { texto: "Por cobrar", href: base }, { texto: fila.cliente }]}
        titulo={fila.cliente}
        descripcion="Cómo va su cobro y cómo paga. Es información interna: no sale en el reporte ni en la aplicación del cliente."
        acciones={<>
          <Link className="ui-boton" href={`/e/${id}/cxc/estado?cliente=${fila.clienteId}`}>Estado de cuenta</Link>
          {puede(permisos, "contabilizar") && puedeVer(pestanas, "/cobros") && fila.saldo > 0n && <Link className="ui-boton primario" href={`/e/${id}/cxc/pagar?cliente=${fila.clienteId}`}>Registrar pago</Link>}
        </>}
      >
        <p style={{ marginTop: 0 }}>
          <Chip tono={TONO[fila.situacion]}>{SITUACIONES[fila.situacion]}</Chip>{" "}
          {fila.seguimiento && <Chip tono={fila.paraHoy ? "peligro" : "neutro"}>Seguimiento el {verFecha(fila.seguimiento.seguimiento!)}</Chip>}{" "}
          {fila.inactivo && <Chip>Inactivo</Chip>}
        </p>
        <Cifras>
          <Cifra etiqueta="Debe" valor={`RD$${verMonto(fila.saldo)}`} nota={fila.saldo > 0n ? meses(fila) : undefined} tono={fila.diasAtraso > 0 ? "peligro" : "neutro"} />
          <Cifra etiqueta="Pagado en total" valor={`RD$${verMonto(fila.pagado)}`} nota={fila.ultimoPago ? `Último el ${verFecha(fila.ultimoPago)}` : "Sin pagos todavía"} />
          <Cifra etiqueta="Tarda en pagar" valor={h.promedio === null ? "—" : `${h.promedio} día${h.promedio === 1 ? "" : "s"}`} nota="En promedio, desde la fecha de la factura" />
          <Cifra etiqueta="Promesas incumplidas" valor={h.promesas.incumplidas} nota={`${h.promesas.cumplidas} cumplida${h.promesas.cumplidas === 1 ? "" : "s"}`} tono={h.promesas.incumplidas ? "peligro" : "neutro"} />
        </Cifras>

        <div className="ui-pila">
          {abierta && (
            <Panel titulo="Suspendido por falta de pago">
              <p style={{ marginTop: 0 }}>Desde el {verFecha(abierta.desde)}. {abierta.detalle}.</p>
              <p className="ui-nota aviso">
                No se le prepara iguala ni se le abren trabajos nuevos. {queFalta(abierta).replace(/^./, (c) => c.toUpperCase())}.
              </p>
              <div className="ui-fila" style={{ marginTop: 10 }}>
                {abierta.cargo_id && puedeVer(pestanas, "/facturas") && (
                  <Link className="ui-boton" href={`/e/${id}/facturas/${abierta.cargo_id}`}>Cargo de activación{abierta.cargo_ncf ? ` ${abierta.cargo_ncf}` : " (borrador)"} · RD${verMonto(abierta.cargo_total!)}</Link>
                )}
                {!abierta.cargo_id && puede(permisos, "registrar") && <Formulario accion={hacerCargoAccion.bind(null, id, abierta.id)} boton="Hacer el cargo de activación" className="fila"><span /></Formulario>}
              </div>
              {autorizaDescuentos && puede(permisos, "registrar") && (
                <details style={{ marginTop: 12 }}>
                  <summary>Quitar la suspensión sin esperar el pago</summary>
                  <Formulario accion={levantarSuspensionAccion.bind(null, id, abierta.id)} boton="Quitar la suspensión" className="">
                    <label>Por qué<input name="motivo" required minLength={5} maxLength={500} /></label>
                  </Formulario>
                  <p className="sub" style={{ marginBottom: 0 }}>La deuda y el cargo de activación se quedan como están. Se vuelve a suspender cuando venza otra factura de iguala sin pagar.</p>
                </details>
              )}
            </Panel>
          )}

          {anteriores.length > 0 && (
            <Panel titulo="Suspensiones anteriores">
              <ul style={{ margin: 0, paddingLeft: 18 }}>{anteriores.map((s) => <li key={s.id}>{resumenSuspension(s)}.</li>)}</ul>
            </Panel>
          )}

          {puede(permisos, "registrar") && (
            <Panel titulo="Anotar lo que dijo">
              <Formulario accion={anotarCobroAccion.bind(null, id, fila.clienteId)} boton="Guardar la nota" className="">
                <label>Qué dijo el cliente o qué se acordó
                  <textarea name="nota" rows={3} maxLength={2000} required placeholder="Ej.: dice que deposita el viernes" />
                </label>
                <div className="fila" style={{ alignItems: "flex-end" }}>
                  <label>Volver a darle seguimiento el (opcional)<input type="date" name="seguimiento" min={hoy} /></label>
                  <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="promesa" value="1" style={{ minHeight: 0 }} /> Prometió pagar ese día</label>
                </div>
              </Formulario>
              <p className="sub" style={{ marginBottom: 0 }}>La fecha sale ese día en la agenda y en las alertas. Al guardar otra nota, el seguimiento anterior queda hecho.</p>
            </Panel>
          )}

          <Panel titulo="Historial de cobro">
            {h.movimientos.length === 0 ? <Vacio icono="documento" titulo="Todavía no hay notas, mensajes ni pagos" /> : (
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Fecha</th><th>Qué</th><th>Detalle</th><th className="num">Monto</th></tr></thead>
                  <tbody>
                    {h.movimientos.map((m, i) => (
                      <tr key={i}>
                        <td style={{ whiteSpace: "nowrap" }}>{verFecha(m.fecha)}</td>
                        <td>{TIPO_MOVIMIENTO[m.tipo]}</td>
                        <td style={{ whiteSpace: "pre-wrap", minWidth: 220 }}>
                          {m.texto}
                          {(m.seguimiento || m.promesa) && (
                            <div className="sub" style={{ margin: "2px 0 0" }}>
                              {m.seguimiento && `${m.promesa ? "Prometió pagar" : "Seguimiento"} el ${verFecha(m.seguimiento)} `}
                              {m.promesa && <Chip tono={TONO_PROMESA[m.promesa]}>{ESTADOS_PROMESA[m.promesa]}</Chip>}
                            </div>
                          )}
                          {m.autor && <div className="sub" style={{ margin: 0 }}>{m.autor}</div>}
                        </td>
                        <td className="num">{m.monto === null ? "" : verMonto(m.monto)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          {h.facturas.length > 0 && (
            <Panel titulo="Sus facturas">
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Factura</th><th>Fecha</th><th className="num">Total</th><th className="num">Pendiente</th><th>Pagada el</th><th className="num">Días</th><th className="num">Veces cobrada</th></tr></thead>
                  <tbody>
                    {h.facturas.map((f) => (
                      <tr key={f.id}>
                        <td><Link href={`/e/${id}/facturas/${f.id}`}>{f.ncf}</Link></td>
                        <td style={{ whiteSpace: "nowrap" }}>{verFecha(f.fecha)}</td>
                        <td className="num">{verMonto(f.total)}</td>
                        <td className="num">{verMonto(f.saldo, true)}</td>
                        <td>{f.pagada ? verFecha(f.pagada) : f.saldo > 0n ? <Chip tono="aviso">Sin pagar</Chip> : "Saldada con nota"}</td>
                        <td className="num">{f.dias ?? "—"}</td>
                        <td className="num">{f.veces}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sub" style={{ marginBottom: 0 }}>«Veces cobrada» son los días distintos en que se anotó una nota o se envió un mensaje de cobro mientras estaba sin pagar. Montos en pesos.</p>
            </Panel>
          )}
        </div>
      </Pagina>
    );
  }

  const todas = await conEmpresa(id, (tx) => listaDeCobros(tx, hoy));
  const ver: Filtro = sp.ver && sp.ver in FILTROS ? (sp.ver as Filtro) : "todos";
  const q = (sp.q ?? "").trim().toLocaleLowerCase("es");
  const cumple = (f: FilaCobro, k: Filtro) => k === "todos" || (k === "hoy" ? f.paraHoy : f.situacion === k);
  const visibles = todas.filter((f) => cumple(f, ver) && (!q || f.cliente.toLocaleLowerCase("es").includes(q)));
  const cuantos = (k: Filtro) => todas.filter((f) => cumple(f, k)).length;

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Abonos y pagos", href: `/e/${id}/cobros` }, { texto: "Por cobrar" }]}
      titulo="Por cobrar"
      descripcion="Cada cliente con su situación: lo que debe y de qué meses, lo que ha pagado y su última nota. Entra a un cliente para anotar lo que dijo y cuándo volver a llamarlo."
      acciones={<Link className="ui-boton" href={`/e/${id}/cxc`}>Por antigüedad</Link>}
    >
      <PestanasFacturacion id={id} actual="pagos" pestanas={pestanas} />
      <PestanasPagos id={id} actual="cobrar" pestanas={pestanas} />
      <Cifras>
        <Cifra etiqueta="Por cobrar" valor={`RD$${verMonto(todas.reduce((s, f) => s + f.saldo, 0n))}`} nota={`${todas.filter((f) => f.saldo > 0n).length} cliente(s)`} />
        <Cifra etiqueta="Suspendidos" valor={cuantos("suspendido")} href={`${base}?ver=suspendido`} activa={ver === "suspendido"} tono={cuantos("suspendido") ? "peligro" : "neutro"} />
        <Cifra etiqueta="Para hoy" valor={cuantos("hoy")} href={`${base}?ver=hoy`} activa={ver === "hoy"} tono={cuantos("hoy") ? "peligro" : "neutro"} nota="Seguimientos de hoy o atrasados" />
        <Cifra etiqueta="Pendientes" valor={cuantos("pendiente")} href={`${base}?ver=pendiente`} activa={ver === "pendiente"} />
        <Cifra etiqueta="Con promesa de pago" valor={cuantos("promesa")} href={`${base}?ver=promesa`} activa={ver === "promesa"} />
      </Cifras>
      <form method="get" action={base} className="ui-filtros">
        {ver !== "todos" && <input type="hidden" name="ver" value={ver} />}
        <label style={{ flex: "1 1 220px" }}>Cliente<input name="q" defaultValue={sp.q ?? ""} placeholder="Buscar por nombre" /></label>
        <button className="ui-boton">Buscar</button>
      </form>
      <nav className="ui-pastillas" style={{ marginBottom: 14 }} aria-label="Situación">
        {(Object.keys(FILTROS) as Filtro[]).map((k) => (
          <Link key={k} className="ui-pastilla" aria-current={ver === k ? "true" : undefined} href={k === "todos" ? base : `${base}?ver=${k}`}>{FILTROS[k]} ({cuantos(k)})</Link>
        ))}
      </nav>
      {visibles.length === 0 ? (
        <div className="ui-panel"><Vacio icono="check" titulo={todas.length ? "Nadie en esta vista" : "Todavía no hay clientes que cobrar"} /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cliente</th><th>Situación</th><th className="num">Debe</th><th>De qué meses</th><th className="num">Ha pagado</th><th>Última nota</th></tr></thead>
            <tbody>
              {visibles.map((f) => (
                <tr key={f.clienteId}>
                  <td>
                    <Link href={`${base}?cliente=${f.clienteId}`}><strong>{f.cliente}</strong></Link>
                    {f.inactivo && <div><Chip>Inactivo</Chip></div>}
                  </td>
                  <td>
                    <Chip tono={TONO[f.situacion]}>{SITUACIONES[f.situacion]}</Chip>
                    {f.seguimiento && <div className="sub" style={{ margin: "2px 0 0", color: f.paraHoy ? "var(--peligro)" : undefined }}>Seguimiento el {verFecha(f.seguimiento.seguimiento!)}</div>}
                  </td>
                  <td className="num">{verMonto(f.saldo, true)}{f.diasAtraso > 0 && <div className="sub" style={{ margin: 0 }}>{f.diasAtraso} días de atraso</div>}</td>
                  <td>{f.saldo > 0n ? meses(f) : "—"}</td>
                  <td className="num">{verMonto(f.pagado, true)}{f.ultimoPago && <div className="sub" style={{ margin: 0 }}>{verFecha(f.ultimoPago)}</div>}</td>
                  <td style={{ minWidth: 200 }}>{f.ultimaNota ? <>{f.ultimaNota.nota.length > 110 ? `${f.ultimaNota.nota.slice(0, 110)}…` : f.ultimaNota.nota}<div className="sub" style={{ margin: 0 }}>{verFecha(f.ultimaNota.fecha)}</div></> : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
