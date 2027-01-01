import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Panel } from "@/app/ui/componentes";
import { verFecha, verMonto } from "@/lib/montos";
import { CLASES, claveMonto, COMPROBANTES, MESES, type Categoria } from "@/lib/presupuesto";
import { FRECUENCIAS, planDeCuotas } from "@/lib/cuotas";
import type { LineaPlan } from "@/lib/plan-pagos";
import { TIPO_DEUDA_NEGOCIO, type cuentasDePresupuesto, type Deuda, type Meta } from "@/lib/presupuesto-metas";
import type { TipoPartida } from "@/lib/presupuesto-partidas";
import type { cuentasContra } from "@/lib/deuda-asiento";
import {
  agregarCategoriaAccion, aprobarPlanAccion, cambiarCategoriaAccion, copiarAnioAccion, eliminarCategoriaAccion, guardarDeudaAccion, guardarMetaAccion,
  guardarPresupuestoAccion, quitarCategoriaAccion, quitarDeudaAccion, quitarMetaAccion, reanudarCategoriaAccion,
} from "../../../presupuesto-acciones";
import { guardarPlanAccion, quitarPlanAccion } from "../../../registrar-acciones";

// Los formularios del presupuesto, cada uno en la pantalla donde se usa (fase 2, entrega 3).
type CuentasPresupuesto = Awaited<ReturnType<typeof cuentasDePresupuesto>>;

type Cuenta = { id: string; codigo: string; nombre: string };
const opciones = (cuentas: Cuenta[]) => cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>);

const clases = Object.entries(CLASES).map(([k, v]) => <option key={k} value={k}>{v}</option>);
const frecuencias = Object.entries(FRECUENCIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>);

type Suplidor = { id: string; nombre: string };

function CamposComprobante({ c, suplidores }: { c?: Categoria; suplidores: Suplidor[] }) {
  return (
    <>
      <label>¿Lleva comprobante?
        <select key={c?.comprobante ?? "nuevo"} name="comprobante" defaultValue={c?.comprobante ?? "a_veces"}>{Object.entries(COMPROBANTES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label className="casilla" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <input type="checkbox" name="va606" value="1" defaultChecked={c?.va606} style={{ width: "auto", minHeight: 0 }} /> Va al 606
      </label>
      {suplidores.length > 0 && (
        <fieldset style={{ flex: "1 1 100%", border: 0, padding: 0, margin: 0, display: "flex", flexWrap: "wrap", gap: "4px 16px" }}>
          <legend className="sub">Proveedores de siempre</legend>
          {suplidores.map((s) => (
            <label key={s.id} style={{ flexDirection: "row", alignItems: "center", gap: 6, margin: 0 }}>
              <input type="checkbox" name="proveedores" value={s.id} defaultChecked={c?.proveedores.includes(s.id)} style={{ width: "auto", minHeight: 0 }} /> {s.nombre}
            </label>
          ))}
        </fieldset>
      )}
    </>
  );
}

// Lo pausado no sale en las listas; desde aquí vuelve.
function Pausados({ fid, lista }: { fid: string; lista: Categoria[] }) {
  const pausados = lista.filter((c) => !c.activa);
  if (!pausados.length) return null;
  return (
    <details style={{ marginTop: 12 }}>
      <summary>Pausados ({pausados.length})</summary>
      {pausados.map((c) => (
        <div key={c.id} className="fila" style={{ alignItems: "center" }}>
          <strong style={{ flex: "1 1 220px" }}>{c.nombre}</strong>
          <Formulario accion={reanudarCategoriaAccion.bind(null, fid, c.id)} boton="Reanudar" className="fila boton-chico"><></></Formulario>
          <Formulario accion={eliminarCategoriaAccion.bind(null, fid, c.id)} boton="Eliminar" className="fila boton-chico"><></></Formulario>
        </div>
      ))}
    </details>
  );
}

// Una lista de nombres creados por la firma (gastos o ingresos): crear, cambiar y quitar. La cuenta contable se pone sola.
export function Partidas({ fid, tipo, partidas: todas, cuentas, ejemplo, suplidores = [] }: { fid: string; tipo: TipoPartida; partidas: Categoria[]; cuentas: Cuenta[]; ejemplo: string; suplidores?: Suplidor[] }) {
  const que = tipo === "oficina" ? "gasto" : "ingreso";
  const partidas = todas.filter((c) => c.activa);
  return (
    <>
      <Formulario accion={agregarCategoriaAccion.bind(null, fid, tipo)} boton={`Agregar ${que}`} className="fila">
        <label style={{ flex: "2 1 240px" }}>Nombre del {que} nuevo<input name="nombre" required maxLength={80} placeholder={ejemplo} /></label>
        <label style={{ flex: "1 1 240px" }}>Cuenta contable
          <select name="cuenta" defaultValue=""><option value="">Crearla sola, con este nombre</option>{opciones(cuentas)}</select>
        </label>
        {tipo === "oficina" && <><label>Clase<select name="clase" defaultValue="variable">{clases}</select></label><CamposComprobante suplidores={suplidores} /></>}
      </Formulario>
      {partidas.length === 0 ? <p className="sub">Todavía no hay ninguno.</p> : (
        <ul className="ui-partidas">
          {partidas.map((c) => (
            <li key={c.id}>
              <details>
                <summary>
                  <span><strong>{c.nombre}</strong>{c.aplicacion && <span className="sub"> (la de la aplicación)</span>}{tipo === "oficina" && <span className="sub"> · {CLASES[c.clase]}</span>}</span>
                  {c.cuenta ? <span className="sub">Va a {c.cuenta}</span> : <Chip tono="aviso">Sin cuenta</Chip>}
                </summary>
                <div className="fila" style={{ alignItems: "flex-end" }}>
                  <Formulario accion={cambiarCategoriaAccion.bind(null, fid, c.id)} boton="Guardar" className="fila">
                    <label>Nombre<input name="nombre" defaultValue={c.nombre} required maxLength={80} aria-label={`Nombre de ${c.nombre}`} /></label>
                    <label>Cuenta contable
                      <select key={c.cuentaId ?? "sin"} name="cuenta" defaultValue={c.cuentaId ?? ""} aria-label={`Cuenta de ${c.nombre}`}>
                        {!c.cuentaId && <option value="">Sin cuenta</option>}{opciones(cuentas)}
                      </select>
                    </label>
                    {tipo === "oficina" && <><label>Clase<select key={c.clase} name="clase" defaultValue={c.clase}>{clases}</select></label><CamposComprobante c={c} suplidores={suplidores} /></>}
                  </Formulario>
                  {!c.aplicacion && <>
                    <Formulario accion={quitarCategoriaAccion.bind(null, fid, c.id)} boton="Pausar" className="fila boton-chico"><></></Formulario>
                    <Formulario accion={eliminarCategoriaAccion.bind(null, fid, c.id)} boton="Eliminar" className="fila boton-chico"><></></Formulario>
                  </>}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
      <Pausados fid={fid} lista={todas} />
    </>
  );
}

// Los campos de una línea del plan de pagos, para agregar y para cambiar.
function CamposPlan({ l, categorias, suplidores, bancos }: { l?: LineaPlan; categorias: Categoria[]; suplidores: { id: string; nombre: string }[]; bancos: Cuenta[] }) {
  return (
    <>
      <label style={{ flex: "2 1 220px" }}>Nombre<input name="nombre" required maxLength={120} defaultValue={l?.nombre} placeholder="Ej.: Alquiler de la oficina" /></label>
      <label style={{ flex: "1 1 200px" }}>Categoría (pone la cuenta)
        <select key={l?.categoria ?? "nueva"} name="categoria" required defaultValue={l?.categoria ?? ""}>
          <option value="" disabled>Elige…</option>{categorias.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}
        </select>
      </label>
      <label style={{ flex: "1 1 180px" }}>Suplidor
        <select key={l?.proveedorId ?? "sin"} name="proveedor" defaultValue={l?.proveedorId ?? ""}><option value="">Sin suplidor</option>{suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
      </label>
      <label style={{ flex: "1 1 200px" }}>Se paga desde
        <select key={l?.bancoId ?? "sin"} name="banco" defaultValue={l?.bancoId ?? ""}><option value="">El banco de siempre</option>{opciones(bancos)}</select>
      </label>
      <label style={{ width: 140 }}>Monto (RD$)<input name="monto" inputMode="decimal" required defaultValue={l ? verMonto(l.monto) : ""} /></label>
      <label>Cada cuánto<select key={l?.frecuencia ?? "mensual"} name="frecuencia" defaultValue={l?.frecuencia ?? "mensual"}>{frecuencias}</select></label>
      <label>Desde (primer pago)<input type="date" name="primera" required defaultValue={l?.primera} /></label>
      <label>Hasta (vacío: sigue)<input type="date" name="hasta" defaultValue={l?.hasta ?? ""} /></label>
    </>
  );
}

export function PanelPlan({ fid, gastos, suplidores, bancos, fijos }: { fid: string; gastos: Categoria[]; suplidores: Suplidor[]; bancos: Cuenta[]; fijos: LineaPlan[] }) {
  return (
    <Panel id="plan" titulo="Gastos fijos (monto y día de pago)" total={fijos.length}>
      <p className="sub">
        Lo fijo se escribe una sola vez: alquiler, luz, internet, teléfono, sistema, sueldos. Cada mes entra solo al presupuesto y cada fecha
        sale en «Por pagar» con su aviso. Un cambio de monto vale de este mes en adelante. Los préstamos en cuotas van en «Por pagar»,
        el ahorro en «Ahorro y metas» y el 10 % de la aplicación en <Link href={`/firma/${fid}/empire/cargo-aplicacion`}>su pantalla</Link>.
      </p>
      <Formulario accion={guardarPlanAccion.bind(null, fid, null)} boton="Agregar al plan" className="fila">
        <CamposPlan categorias={gastos.filter((c) => c.activa)} suplidores={suplidores} bancos={bancos} />
      </Formulario>
      {fijos.length > 0 && (
        <ul className="ui-partidas">
          {fijos.map((l) => (
            <li key={l.id}>
              <details>
                <summary><span><strong>{l.nombre}</strong></span><span className="sub">RD$ {verMonto(l.monto)} · {FRECUENCIAS[l.frecuencia].toLowerCase()} · desde {verFecha(l.primera)}{l.hasta && ` hasta ${verFecha(l.hasta)}`}</span></summary>
                <div className="fila" style={{ alignItems: "flex-end" }}>
                  <Formulario accion={guardarPlanAccion.bind(null, fid, l.id)} boton="Guardar" className="fila">
                    <CamposPlan l={l} categorias={gastos.filter((c) => c.activa || c.nombre === l.categoria)} suplidores={suplidores} bancos={bancos} />
                  </Formulario>
                  <Formulario accion={quitarPlanAccion.bind(null, fid, l.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function PanelMetas({ fid, metas, ahorro, tipos }: { fid: string; metas: Meta[]; ahorro: Cuenta[]; tipos: string[] }) {
  return (
    <Panel id="metas" titulo="Crear o cambiar una meta" total={metas.length}>
      <p className="sub">Para qué estás ahorrando, cuánto quieres juntar y para cuándo. El avance se ve arriba.</p>
      <Formulario accion={guardarMetaAccion.bind(null, fid, null)} boton="Agregar meta" className="fila">
        <label>Nombre<input name="nombre" required maxLength={80} placeholder="Ej.: Fondo de emergencia" /></label>
        <label>Tipo<select name="tipo" defaultValue={tipos[0]}>{tipos.map((t) => <option key={t}>{t}</option>)}</select></label>
        <label style={{ width: 140 }}>Meta (RD$)<input name="meta" inputMode="decimal" required /></label>
        <label>Fecha objetivo<input type="date" name="objetivo" /></label>
        <label style={{ width: 140 }}>Cuánto apartar<input name="aporte" inputMode="decimal" /></label>
        <label>Cada cuánto<select name="frecuencia" defaultValue="mensual">{frecuencias}</select></label>
        <label>Cuenta de ahorro
          <select name="cuenta" defaultValue=""><option value="">Sin cuenta propia</option>{opciones(ahorro)}</select>
        </label>
      </Formulario>
      {metas.length > 0 && (
        <ul className="ui-partidas">
          {metas.map((m) => (
            <li key={m.id}>
              <details>
                <summary><span><strong>{m.nombre}</strong></span><span className="sub">RD$ {verMonto(m.meta)}</span></summary>
                <div className="fila" style={{ alignItems: "flex-end" }}>
                  <Formulario accion={guardarMetaAccion.bind(null, fid, m.id)} boton="Guardar" className="fila">
                    <label>Nombre<input name="nombre" defaultValue={m.nombre} required maxLength={80} /></label>
                    <label>Tipo<select key={m.tipo} name="tipo" defaultValue={m.tipo}>{[...new Set([...tipos, m.tipo])].map((t) => <option key={t}>{t}</option>)}</select></label>
                    <label style={{ width: 140 }}>Meta (RD$)<input name="meta" inputMode="decimal" defaultValue={verMonto(m.meta)} required /></label>
                    <label>Fecha objetivo<input type="date" name="objetivo" defaultValue={m.objetivo ?? ""} /></label>
                    <label style={{ width: 140 }}>Cuánto apartar<input name="aporte" inputMode="decimal" defaultValue={m.aportePlan ? verMonto(m.aportePlan) : ""} /></label>
                    <label>Cada cuánto<select key={m.frecuencia} name="frecuencia" defaultValue={m.frecuencia}>{frecuencias}</select></label>
                    <label>Cuenta de ahorro
                      <select key={m.cuentaId ?? "sin"} name="cuenta" defaultValue={m.cuentaId ?? ""}><option value="">Sin cuenta propia</option>{opciones(ahorro)}</select>
                    </label>
                  </Formulario>
                  <Formulario accion={quitarMetaAccion.bind(null, fid, m.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export function PanelDeudas({ fid, hoy, deudas, cuentas, contra }: { fid: string; hoy: string; deudas: Deuda[]; cuentas: CuentasPresupuesto; contra: Awaited<ReturnType<typeof cuentasContra>> }) {
  return (
    <Panel id="deudas" titulo="Agregar o cambiar un préstamo" total={deudas.some((x) => !x.aprobada) ? "Hay un plan por aprobar" : deudas.length}>
      <p className="sub">
        Lo que Empire debe con un acuerdo de pago: a un banco, un suplidor o una persona. Con la fecha de la próxima cuota, cada una sale en
        «Por pagar» y en las alertas. Una factura ya registrada en Compras no se carga aquí: ya sale en «Por pagar».
      </p>
      <Formulario accion={guardarDeudaAccion.bind(null, fid, null)} boton="Agregar deuda" className="fila">
        <input type="hidden" name="tipo" value={TIPO_DEUDA_NEGOCIO} />
        <label>Suplidor
          <select name="suplidor" defaultValue="">
            <option value="">Otra persona (escríbela)</option>
            {cuentas.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
          </select>
        </label>
        <label>Nombre de la persona<input name="acreedor" maxLength={120} placeholder="Si no es un suplidor" /></label>
        <label style={{ width: 160 }}>Cuánto se debe hoy<input name="inicial" inputMode="decimal" required /></label>
        <label style={{ width: 130 }}>Cuántas cuotas<input name="cuotas" type="number" min={1} max={600} /></label>
        <label style={{ width: 130 }}>O monto de la cuota<input name="pago" inputMode="decimal" /></label>
        <label>Cada cuánto<select name="frecuencia" defaultValue="mensual">{frecuencias}</select></label>
        <label>Primera cuota<input type="date" name="proxima" required /></label>
        <label>Cuenta del préstamo
          <select name="prestamo" required defaultValue={cuentas.pasivos.find((c) => c.codigo === "210401")?.id ?? ""}><option value="" disabled>Elige…</option>{opciones(cuentas.pasivos)}</select>
        </label>
        <label>Cuenta de intereses
          <select name="interes" required defaultValue={cuentas.intereses.find((c) => c.codigo === "620102")?.id ?? ""}><option value="" disabled>Elige…</option>{opciones(cuentas.intereses)}</select>
        </label>
        <label style={{ flex: "1 1 260px" }}>Asiento: contra qué cuenta entra
          <select name="contra" defaultValue=""><option value="">Hacerlo después</option>{opciones(contra)}</select>
        </label>
        <label>Fecha del asiento<input type="date" name="fecha_asiento" defaultValue={hoy} /></label>
        <p className="sub" style={{ flex: "1 1 100%" }}>
          Las dos cuentas ya vienen puestas. «Contra qué cuenta» es el banco donde cayó el préstamo, lo que se compró o el gasto que quedó
          debiendo; si ya se debía desde antes, pregúntale a la contadora. Las que queden sin asiento salen en <Link href={`/firma/${fid}/empire/reportes/contabilidad#revision`}>Reportes › Contabilidad</Link>.
        </p>
      </Formulario>
      {deudas.filter((x) => !x.aprobada).map((x) => {
        const plan = planDeCuotas(x.primera, x.saldo, x.pagoMensual, x.frecuencia);
        return (
          <div key={x.id} className="ui-pila" style={{ margin: "14px 0" }}>
            <p className="ui-nota aviso" style={{ margin: 0 }}>
              Plan de {x.acreedor}: {plan.length} {plan.length === 1 ? "cuota" : "cuotas"}, {FRECUENCIAS[x.frecuencia].toLowerCase()}. Revísalo; hasta que lo apruebes no sale en el presupuesto ni en «Por pagar».
            </p>
            <div className="ui-tabla" style={{ maxHeight: 260 }}>
              <table>
                <thead><tr><th>Cuota</th><th>Fecha</th><th className="num">Monto (RD$)</th></tr></thead>
                <tbody>{plan.map((c, i) => <tr key={c.fecha}><td>{i + 1}</td><td>{verFecha(c.fecha)}</td><td className="num">{verMonto(c.monto)}</td></tr>)}</tbody>
              </table>
            </div>
            <Formulario accion={aprobarPlanAccion.bind(null, fid, x.id)} boton="Aprobar el plan" className="fila"><span /></Formulario>
          </div>
        );
      })}
      {deudas.length > 0 && (
        <ul className="ui-partidas">
          {deudas.map((x) => (
            <li key={x.id}>
              <details>
                <summary><span><strong>{x.acreedor}</strong></span><span className="sub">Se deben RD$ {verMonto(x.saldo)} · cuota RD$ {verMonto(x.pagoMensual)} · {FRECUENCIAS[x.frecuencia].toLowerCase()}{x.aprobada ? "" : " · falta aprobar el plan"}</span></summary>
                <div className="fila" style={{ alignItems: "flex-end" }}>
                  <Formulario accion={guardarDeudaAccion.bind(null, fid, x.id)} boton="Guardar" className="fila">
                    <input type="hidden" name="tipo" value={TIPO_DEUDA_NEGOCIO} />
                    <input type="hidden" name="prestamo" value={cuentas.pasivos.find((c) => `${c.codigo} · ${c.nombre}` === x.cuentaPrestamo)?.id ?? ""} />
                    <input type="hidden" name="interes" value={cuentas.intereses.find((c) => `${c.codigo} · ${c.nombre}` === x.cuentaInteres)?.id ?? ""} />
                    <label>Suplidor
                      <select key={x.proveedorId ?? "sin"} name="suplidor" defaultValue={x.proveedorId ?? ""}>
                        <option value="">Otra persona (escríbela)</option>
                        {cuentas.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                      </select>
                    </label>
                    <label>Nombre de la persona<input name="acreedor" defaultValue={x.proveedorId ? "" : x.acreedor} maxLength={120} placeholder="Si no es un suplidor" /></label>
                    <label style={{ width: 160 }}>Lo que se debía al cargarla<input name="inicial" inputMode="decimal" defaultValue={verMonto(x.inicial)} /></label>
                    <label style={{ width: 130 }}>Cuota<input name="pago" inputMode="decimal" defaultValue={verMonto(x.pagoMensual)} /></label>
                    <label>Cada cuánto<select key={x.frecuencia} name="frecuencia" defaultValue={x.frecuencia}>{frecuencias}</select></label>
                    <label>Próxima cuota<input key={x.cuota?.fecha ?? x.primera ?? "sin"} type="date" name="proxima" defaultValue={x.cuota?.fecha ?? (x.aprobada ? "" : x.primera ?? "")} /></label>
                    <p className="sub">Cuentas: {x.cuentaPrestamo} · {x.cuentaInteres}. Para cambiarlas, quita la deuda y agrégala de nuevo.</p>
                  </Formulario>
                  <Formulario accion={quitarDeudaAccion.bind(null, fid, x.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

// Lo que se espera cobrar y gastar en el mes, escrito a mano. En ahorro, deudas y gastos fijos ya cuenta lo comprometido.
export function PanelMontos({ fid, anio, mes, gastos, ingresos, plan, escritos }: {
  fid: string; anio: number; mes: number; gastos: Categoria[]; ingresos: { nombre: string; sugerido?: bigint }[];
  plan: { oficina: Map<string, bigint[]>; ahorro: bigint[]; deuda: bigint[] }; escritos: Map<string, bigint>;
}) {
  const casilla = (lista: string, categoria: string) => {
    const v = escritos.get(claveMonto(lista, categoria, mes)) ?? 0n;
    return <input key={`${anio}-${mes}`} name={`m|${lista}|${categoria}`} inputMode="decimal" defaultValue={v ? verMonto(v) : ""} aria-label={`Presupuestado ${categoria === "Total" ? lista : categoria}`} style={{ width: 130, textAlign: "right" }} />;
  };
  return (
    <Panel id="montos" titulo={`Escribir los montos de ${MESES[mes - 1].toLowerCase()} ${anio}`} total="Ingresos y gastos">
      <Formulario key={`${anio}-${mes}`} accion={guardarPresupuestoAccion.bind(null, fid, anio, mes)} boton="Guardar los montos del mes" className="">
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Ingreso</th><th /><th className="num">Esperado (RD$)</th></tr></thead>
            <tbody>
              {ingresos.map((x) => <tr key={x.nombre}><td>{x.nombre}{!!x.sugerido && <div className="sub" style={{ margin: 0 }}>Igualas facturadas del mes: {verMonto(x.sugerido)}</div>}</td><td /><td className="num">{casilla("ingreso", x.nombre)}</td></tr>)}
            </tbody>
            <thead><tr><th>Gasto de oficina</th><th>Clase</th><th className="num">Presupuestado (RD$)</th></tr></thead>
            <tbody>
              {gastos.filter((c) => c.activa).map((c) => <tr key={c.id}><td>{c.nombre}{(plan.oficina.get(c.nombre)?.[mes - 1] ?? 0n) > 0n && <div className="sub" style={{ margin: 0 }}>De los gastos fijos: {verMonto(plan.oficina.get(c.nombre)![mes - 1])}</div>}</td><td>{CLASES[c.clase]}</td><td className="num">{casilla("oficina", c.nombre)}</td></tr>)}
              {([["ahorro", "Ahorro del mes"], ["deuda", "Pago de deudas del mes"]] as const).map(([lista, nombre]) => (
                <tr key={lista}>
                  <td>{nombre}{plan[lista][mes - 1] > 0n && <div className="sub" style={{ margin: 0 }}>Ya comprometido: {verMonto(plan[lista][mes - 1])}</div>}</td>
                  <td>—</td><td className="num">{casilla(lista, "Total")}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "10px 0 8px" }}>
          <input type="checkbox" name="todos" style={{ width: "auto" }} /> Repetir estos montos en los 12 meses de {anio}
        </label>
      </Formulario>
      <Formulario accion={copiarAnioAccion.bind(null, fid, anio)} boton="Copiar" className="fila">
        <label>Empezar {anio} con lo del año<input name="desde" type="number" min={2000} max={2100} defaultValue={anio - 1} style={{ width: 110 }} /></label>
      </Formulario>
    </Panel>
  );
}
