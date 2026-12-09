import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { cuentasContra } from "@/lib/deuda-asiento";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verMonto } from "@/lib/montos";
import { categoriasDe, sembrarCategorias, type Categoria } from "@/lib/presupuesto";
import { cuentasDePresupuesto, listarDeudas, listarMetas, TIPOS_META, TIPO_DEUDA_NEGOCIO } from "@/lib/presupuesto-metas";
import { cuentasDeIngreso, type TipoPartida } from "@/lib/presupuesto-partidas";
import { cuentasParaSalida } from "@/lib/salidas";
import { USOS_BANCO, type UsoBanco } from "@/lib/uso-banco";
import {
  agregarCategoriaAccion, cambiarCategoriaAccion, crearCuentasAccion, guardarDeudaAccion, guardarMetaAccion, quitarCategoriaAccion,
  quitarDeudaAccion, quitarMetaAccion,
} from "../../../../presupuesto-acciones";
import { PestanasPresupuesto } from "../pestanas";

export const metadata = { title: "Configuración del presupuesto · Empire Tax & Legal" };

type Cuenta = { id: string; codigo: string; nombre: string };
const opciones = (cuentas: Cuenta[]) => cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>);

// Una lista de nombres creados por la firma (gastos o ingresos): crear, cambiar y quitar. La cuenta contable se pone sola.
function Partidas({ fid, tipo, partidas, cuentas, ejemplo }: { fid: string; tipo: TipoPartida; partidas: Categoria[]; cuentas: Cuenta[]; ejemplo: string }) {
  const que = tipo === "oficina" ? "gasto" : "ingreso";
  return (
    <>
      <Formulario accion={agregarCategoriaAccion.bind(null, fid, tipo)} boton={`Agregar ${que}`} className="fila">
        <label style={{ flex: "2 1 240px" }}>Nombre del {que} nuevo<input name="nombre" required maxLength={80} placeholder={ejemplo} /></label>
        <label style={{ flex: "1 1 240px" }}>Cuenta contable
          <select name="cuenta" defaultValue=""><option value="">Crearla sola, con este nombre</option>{opciones(cuentas)}</select>
        </label>
      </Formulario>
      {partidas.length === 0 ? <p className="sub">Todavía no hay ninguno.</p> : (
        <ul className="ui-partidas">
          {partidas.map((c) => (
            <li key={c.id}>
              <details>
                <summary>
                  <span><strong>{c.nombre}</strong>{c.aplicacion && <span className="sub"> (la de la aplicación)</span>}</span>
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
                  </Formulario>
                  {!c.aplicacion && <Formulario accion={quitarCategoriaAccion.bind(null, fid, c.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>}
                </div>
              </details>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}

// Donde la firma crea con sus palabras todo lo que lleva el presupuesto (pedido del 9-dic-2026). Solo administradores.
export default async function ConfiguracionPresupuesto({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  const migas = [{ texto: "Contabilidad" }, { texto: "Presupuesto", href: `/firma/${fid}/empire/presupuesto` }, { texto: "Configuración" }];
  if (!empresaId) {
    return (
      <Pagina migas={migas} titulo="Presupuesto">
        <p className="ui-nota aviso">Primero elige la empresa que factura en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>: el presupuesto es el de esa empresa.</p>
      </Pagina>
    );
  }
  const hoy = hoyISO();
  const d = await conEmpresa(empresaId, async (tx) => {
    await sembrarCategorias(tx, empresaId);
    return {
      gastos: await categoriasDe(tx, "oficina"), ingresos: await categoriasDe(tx, "ingreso"),
      opciones: await cuentasParaSalida(tx), cuentasIngreso: await cuentasDeIngreso(tx),
      metas: (await listarMetas(tx, hoy)).filter((m) => m.activa),
      deudas: (await listarDeudas(tx, hoy)).filter((x) => x.activa && x.deNegocio),
      cuentas: await cuentasDePresupuesto(tx), contra: await cuentasContra(tx),
    };
  });
  const sinCuenta = d.gastos.filter((c) => !c.cuentaId);
  const e = `/e/${empresaId}`;

  return (
    <Pagina migas={migas} titulo="Presupuesto"
      descripcion="Crea aquí, con tus palabras, todo lo que lleva el presupuesto. Cada cosa queda unida sola a la contabilidad: cuando la eliges para anotar algo, su asiento sale sin que tengas que buscar cuentas.">
      <PestanasPresupuesto firmaId={fid} actual="configuracion" />
      <div className="ui-pila">
        <Panel id="gastos" titulo="Gastos de la oficina">
          <p className="sub">Alquiler, luz, nómina, combustible… Cada uno sale en el presupuesto del mes y en la lista al anotar un gasto. Quitar uno solo lo esconde: lo ya gastado se sigue viendo.</p>
          {sinCuenta.length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <Formulario accion={crearCuentasAccion.bind(null, fid)} boton={sinCuenta.length === 1 ? "Crearle su cuenta" : "Crearles su cuenta"} className="fila">
                <p className="ui-nota aviso" style={{ flex: "1 1 100%", margin: 0 }}>
                  {sinCuenta.length === 1 ? "Este gasto todavía no tiene" : "Estos gastos todavía no tienen"} cuenta contable: {sinCuenta.map((c) => c.nombre).join(", ")}.
                </p>
              </Formulario>
            </div>
          )}
          <Partidas fid={fid} tipo="oficina" partidas={d.gastos} cuentas={d.opciones.gastos} ejemplo="Ej.: Agua y café" />
        </Panel>

        <Panel id="ingresos" titulo="Ingresos">
          <p className="sub">Lo que cobras de tus facturas (igualas y servicios) entra solo al presupuesto. Crea aquí los nombres de lo que entra por otro lado, como talleres o actividades, y anótalo en «El mes».</p>
          <Partidas fid={fid} tipo="ingreso" partidas={d.ingresos} cuentas={d.cuentasIngreso} ejemplo="Ej.: Talleres y actividades" />
        </Panel>

        <Panel id="metas" titulo="Metas de ahorro">
          <p className="sub">Para qué estás ahorrando, cuánto quieres juntar y para cuándo. El avance se ve en «El mes».</p>
          <Formulario accion={guardarMetaAccion.bind(null, fid, null)} boton="Agregar meta" className="fila">
            <label>Nombre<input name="nombre" required maxLength={80} placeholder="Ej.: Fondo de emergencia" /></label>
            <label>Tipo<input name="tipo" list="tipos-meta" maxLength={40} defaultValue="Otro" /></label>
            <label style={{ width: 140 }}>Meta (RD$)<input name="meta" inputMode="decimal" required /></label>
            <label>Fecha objetivo<input type="date" name="objetivo" /></label>
            <label>Cuenta de ahorro
              <select name="cuenta" defaultValue=""><option value="">Sin cuenta propia</option>{opciones(d.cuentas.ahorro)}</select>
            </label>
          </Formulario>
          {d.metas.length > 0 && (
            <ul className="ui-partidas">
              {d.metas.map((m) => (
                <li key={m.id}>
                  <details>
                    <summary><span><strong>{m.nombre}</strong></span><span className="sub">RD$ {verMonto(m.meta)}</span></summary>
                    <div className="fila" style={{ alignItems: "flex-end" }}>
                      <Formulario accion={guardarMetaAccion.bind(null, fid, m.id)} boton="Guardar" className="fila">
                        <label>Nombre<input name="nombre" defaultValue={m.nombre} required maxLength={80} /></label>
                        <label>Tipo<input name="tipo" list="tipos-meta" defaultValue={m.tipo} maxLength={40} /></label>
                        <label style={{ width: 140 }}>Meta (RD$)<input name="meta" inputMode="decimal" defaultValue={verMonto(m.meta)} required /></label>
                        <label>Fecha objetivo<input type="date" name="objetivo" defaultValue={m.objetivo ?? ""} /></label>
                        <label>Cuenta de ahorro
                          <select key={m.cuentaId ?? "sin"} name="cuenta" defaultValue={m.cuentaId ?? ""}><option value="">Sin cuenta propia</option>{opciones(d.cuentas.ahorro)}</select>
                        </label>
                      </Formulario>
                      <Formulario accion={quitarMetaAccion.bind(null, fid, m.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
          <datalist id="tipos-meta">{TIPOS_META.map((t) => <option key={t} value={t} />)}</datalist>
        </Panel>

        <Panel id="deudas" titulo="Deudas del negocio">
          <p className="sub">
            Lo que Empire debe con un acuerdo de pago: a un banco, un suplidor o una persona. Con la fecha de la próxima cuota, cada una sale en
            «Por pagar» y en las alertas. Una factura ya registrada en Compras no se carga aquí: ya sale en «Por pagar».
          </p>
          <Formulario accion={guardarDeudaAccion.bind(null, fid, null)} boton="Agregar deuda" className="fila">
            <input type="hidden" name="tipo" value={TIPO_DEUDA_NEGOCIO} />
            <label>Suplidor
              <select name="suplidor" defaultValue="">
                <option value="">Otra persona (escríbela)</option>
                {d.cuentas.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </select>
            </label>
            <label>Nombre de la persona<input name="acreedor" maxLength={120} placeholder="Si no es un suplidor" /></label>
            <label style={{ width: 160 }}>Cuánto se debe hoy<input name="inicial" inputMode="decimal" required /></label>
            <label style={{ width: 130 }}>Cuota mensual<input name="pago" inputMode="decimal" required /></label>
            <label>Próxima cuota<input type="date" name="proxima" required /></label>
            <label>Cuenta del préstamo
              <select name="prestamo" required defaultValue={d.cuentas.pasivos.find((c) => c.codigo === "210401")?.id ?? ""}><option value="" disabled>Elige…</option>{opciones(d.cuentas.pasivos)}</select>
            </label>
            <label>Cuenta de intereses
              <select name="interes" required defaultValue={d.cuentas.intereses.find((c) => c.codigo === "620102")?.id ?? ""}><option value="" disabled>Elige…</option>{opciones(d.cuentas.intereses)}</select>
            </label>
            <label style={{ flex: "1 1 260px" }}>Asiento: contra qué cuenta entra
              <select name="contra" defaultValue=""><option value="">Hacerlo después</option>{opciones(d.contra)}</select>
            </label>
            <label>Fecha del asiento<input type="date" name="fecha_asiento" defaultValue={hoy} /></label>
            <p className="sub" style={{ flex: "1 1 100%" }}>
              Las dos cuentas ya vienen puestas. «Contra qué cuenta» es el banco donde cayó el préstamo, lo que se compró o el gasto que quedó
              debiendo; si ya se debía desde antes, pregúntale a la contadora. Las que queden sin asiento salen en <Link href={`/firma/${fid}/empire/reportes#revision`}>Reportes de Empire</Link>.
            </p>
          </Formulario>
          {d.deudas.length > 0 && (
            <ul className="ui-partidas">
              {d.deudas.map((x) => (
                <li key={x.id}>
                  <details>
                    <summary><span><strong>{x.acreedor}</strong></span><span className="sub">Se deben RD$ {verMonto(x.saldo)} · cuota RD$ {verMonto(x.pagoMensual)}</span></summary>
                    <div className="fila" style={{ alignItems: "flex-end" }}>
                      <Formulario accion={guardarDeudaAccion.bind(null, fid, x.id)} boton="Guardar" className="fila">
                        <input type="hidden" name="tipo" value={TIPO_DEUDA_NEGOCIO} />
                        <input type="hidden" name="prestamo" value={d.cuentas.pasivos.find((c) => `${c.codigo} · ${c.nombre}` === x.cuentaPrestamo)?.id ?? ""} />
                        <input type="hidden" name="interes" value={d.cuentas.intereses.find((c) => `${c.codigo} · ${c.nombre}` === x.cuentaInteres)?.id ?? ""} />
                        <label>Suplidor
                          <select key={x.proveedorId ?? "sin"} name="suplidor" defaultValue={x.proveedorId ?? ""}>
                            <option value="">Otra persona (escríbela)</option>
                            {d.cuentas.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                          </select>
                        </label>
                        <label>Nombre de la persona<input name="acreedor" defaultValue={x.proveedorId ? "" : x.acreedor} maxLength={120} placeholder="Si no es un suplidor" /></label>
                        <label style={{ width: 160 }}>Lo que se debía al cargarla<input name="inicial" inputMode="decimal" defaultValue={verMonto(x.inicial)} /></label>
                        <label style={{ width: 130 }}>Cuota mensual<input name="pago" inputMode="decimal" defaultValue={verMonto(x.pagoMensual)} /></label>
                        <label>Próxima cuota<input key={x.cuota?.fecha ?? "sin"} type="date" name="proxima" defaultValue={x.cuota?.fecha ?? ""} /></label>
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

        <Panel id="bancos" titulo="Bancos y caja" acciones={<Link className="ui-boton chico" href={`${e}/bancos`}>Agregar o cambiar un banco</Link>}>
          <p className="sub">De aquí sale y aquí entra el dinero cuando anotas algo en el presupuesto.</p>
          <ul className="ui-partidas">
            {d.opciones.efectivo.map((c) => (
              <li key={c.id} className="ui-partida-fija">
                <span><strong>{c.nombre}</strong></span>
                <span className="sub">{c.codigo}{c.uso ? ` · ${USOS_BANCO[c.uso as UsoBanco]}` : ""}</span>
              </li>
            ))}
          </ul>
        </Panel>
      </div>
    </Pagina>
  );
}
