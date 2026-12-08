import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { Chip, Cifra, Cifras, Pagina, Panel, type Tono } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { FORMAS_PAGO } from "@/lib/compras";
import { deudaPorCliente } from "@/lib/cxc";
import { cuentasContra } from "@/lib/deuda-asiento";
import { conEmpresa } from "@/lib/db";
import { esLaborable } from "@/lib/dias-laborables";
import { estadoResultados, inicioEjercicio } from "@/lib/estados";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import {
  categoriasDe, claveMonto, desviacion, diasDelMes, estadoPartida, GRUPOS_INGRESO, igualasEsperadas, ingresosDelAnio, MESES, metaDiaria, metaQuincenal,
  montosDelAnio, necesidadDelMes, realDelAnio, sembrarCategorias, sumar, totalIngresos, type GrupoIngreso,
} from "@/lib/presupuesto";
import { bancosDelPresupuesto, comprasPorPagar, estadoDeBanco } from "@/lib/presupuesto-centro";
import { cuentasDePresupuesto, ingresosPorCliente, listarDeudas, listarMetas, TIPOS_META, TIPO_DEUDA_NEGOCIO } from "@/lib/presupuesto-metas";
import { listarPendientes } from "@/lib/presupuesto-pendientes";
import { fueraDelMes, reglaPresupuesto } from "@/lib/regla-presupuesto";
import { cuentasParaSalida } from "@/lib/salidas";
import { feriadosDe } from "@/lib/tramites";
import { cuentaDeAhorro, cuentaParaPagar, USOS_BANCO } from "@/lib/uso-banco";
import {
  agregarCategoriaAccion, anotarAhorroAccion, cambiarCategoriaAccion, copiarAnioAccion, guardarDeudaAccion, guardarMetaAccion, guardarPresupuestoAccion,
  quitarCategoriaAccion, quitarDeudaAccion, quitarMetaAccion, reglaPresupuestoAccion, subirALoGastadoAccion,
} from "../../../presupuesto-acciones";
import { anotarGastoAccion, descartarPendienteAccion, marcarPagadoAccion, pagarCompraAccion, pagarCuotaAccion } from "../../../pendientes-acciones";
import { NuevoGasto } from "./nuevo-gasto";

export const metadata = { title: "Presupuesto · Empire Tax & Legal" };

const tono: Record<ReturnType<typeof estadoPartida>, Tono> = { "Sin presupuesto": "neutro", Excedido: "peligro", "Cerca del límite": "aviso", Dentro: "ok" };
// Las formas con las que se paga de un toque desde aquí (las demás, en Pagos).
const FORMAS_RAPIDAS = ["02", "01", "03"];

// El presupuesto de Empire como centro (rediseño por menú, entrega E): lo que entra, lo que hay que pagar, lo que se gasta y cómo cuadran los
// bancos, mes por mes. Es el mismo registro de la contabilidad: cada pago cae en su cuenta y mueve su banco. Solo administradores.
export default async function Presupuesto({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ anio?: string; mes?: string; pago?: string; salida?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma } = await accesoFirma(fid, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId) {
    return (
      <Pagina migas={[{ texto: "Contabilidad" }, { texto: "Presupuesto" }]} titulo="Presupuesto">
        <p className="ui-nota aviso">Primero elige la empresa que factura en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>: el presupuesto es el de esa empresa.</p>
      </Pagina>
    );
  }
  const hoy = hoyISO();
  const anio = /^\d{4}$/.test(sp.anio ?? "") ? Number(sp.anio) : Number(hoy.slice(0, 4));
  const mes = /^\d{1,2}$/.test(sp.mes ?? "") && Number(sp.mes) >= 1 && Number(sp.mes) <= 12 ? Number(sp.mes) : anio === Number(hoy.slice(0, 4)) ? Number(hoy.slice(5, 7)) : 1;
  const mm = String(mes).padStart(2, "0");
  const inicioMes = `${anio}-${mm}-01`, finMes = `${anio}-${mm}-${String(diasDelMes(anio, mes)).padStart(2, "0")}`;
  const feriados = await feriadosDe(fid);

  const d = await conEmpresa(empresaId, async (tx) => {
    await sembrarCategorias(tx, empresaId);
    const [{ mes_cierre }] = await tx<{ mes_cierre: number }[]>`SELECT mes_cierre FROM empresas WHERE id = ${empresaId}`;
    return {
      categorias: await categoriasDe(tx, "oficina", false),
      montos: await montosDelAnio(tx, anio), real: await realDelAnio(tx, anio), ingresos: await ingresosDelAnio(tx, anio),
      esperado: await igualasEsperadas(tx, `${anio}${mm}`),
      compras: await comprasPorPagar(tx),
      pendientes: (await listarPendientes(tx)).filter((g) => g.tipo === "oficina"),
      opciones: await cuentasParaSalida(tx),
      cobrar: await deudaPorCliente(tx, hoy),
      resultado: await estadoResultados(tx, [
        { titulo: MESES[mes - 1], desde: inicioMes, hasta: finMes },
        { titulo: "Acumulado del ejercicio", desde: inicioEjercicio(finMes, mes_cierre), hasta: finMes },
      ], "cuentas"),
      bancos: await bancosDelPresupuesto(tx, inicioMes, finMes),
      metas: await listarMetas(tx, hoy), deudas: await listarDeudas(tx, hoy), cuentas: await cuentasDePresupuesto(tx), contra: await cuentasContra(tx),
      clientes: await ingresosPorCliente(tx, inicioMes, finMes),
      regla: await reglaPresupuesto(tx), fuera: await fueraDelMes(tx, anio, mes),
    };
  });

  const categorias = d.categorias.filter((c) => c.activa);
  const presup = (lista: string, categoria: string, m = mes) => d.montos.get(claveMonto(lista, categoria, m)) ?? 0n;
  const real = d.real[mes - 1];
  const ing = d.ingresos[mes - 1];
  const deCategoria = (mapa: Map<string, bigint>, nombre: string) =>
    [...mapa].reduce((a, [k, v]) => (k.trim().toUpperCase() === nombre.trim().toUpperCase() ? a + v : a), 0n);
  const realOficina = sumar(real.oficina);
  const presOficina = categorias.reduce((a, c) => a + presup("oficina", c.nombre), 0n);
  const presAhorro = presup("ahorro", "Total"), presDeuda = presup("deuda", "Total");
  const totalIng = totalIngresos(ing);
  const netoOficina = totalIng - realOficina;
  const disponible = netoOficina - real.ahorro - real.deuda;
  const excesoOficina = [...real.oficina].reduce((a, [k, v]) => { const p = presup("oficina", k); return a + (v > p ? v - p : 0n); }, 0n);

  // Lo que hay que pagar (facturas de suplidores y gastos anotados) y lo que deben los clientes, a hoy.
  // 4b: de cada deuda con fechas, lo atrasado o la próxima cuota.
  const conCuota = d.deudas.filter((x) => x.activa && x.deNegocio && x.cuota);
  const porPagar = d.compras.reduce((a, c) => a + c.saldoPesos, 0n) + d.pendientes.reduce((a, g) => a + g.monto, 0n)
    + conCuota.reduce((a, x) => a + x.cuota!.debe, 0n);
  const vencido = d.compras.filter((c) => c.vence < hoy).reduce((a, c) => a + c.saldoPesos, 0n)
    + d.pendientes.filter((g) => g.fecha < hoy).reduce((a, g) => a + g.monto, 0n)
    + conCuota.filter((x) => x.cuota!.atrasadas > 0).reduce((a, x) => a + x.cuota!.debe, 0n);
  const porCobrar = d.cobrar.reduce((a, c) => a + c.saldo, 0n);

  // El 10 % de la aplicación: lo cobrado por el cargo contra lo gastado en la categoría de la aplicación.
  const app = d.categorias.find((c) => c.aplicacion);
  const gastoApp = (m: number) => (app ? deCategoria(d.real[m - 1].oficina, app.nombre) : 0n);
  const hastaElMes = Array.from({ length: mes }, (_, i) => i + 1);
  const appCobradoAnio = hastaElMes.reduce((a, m) => a + d.ingresos[m - 1].cargo_app, 0n);
  const appGastadoAnio = hastaElMes.reduce((a, m) => a + gastoApp(m), 0n);

  const neta = d.resultado.filas[d.resultado.filas.length - 1].valores[0];

  // «Cuánto necesitas cubrir este mes»: con lo presupuestado. Los ingresos son lo cobrado del mes.
  const necesidad = necesidadDelMes(totalIng, presOficina, presDeuda, presAhorro);
  let laborables = 0;
  for (let dia = 1; dia <= diasDelMes(anio, mes); dia++) if (esLaborable(`${anio}-${mm}-${String(dia).padStart(2, "0")}`, feriados)) laborables++;

  // Mes por mes y la proyección: promedio de los meses que ya tienen movimientos.
  const filas = MESES.map((nombre, i) => {
    const r = d.real[i], ingreso = totalIngresos(d.ingresos[i]), oficina = sumar(r.oficina);
    return { nombre, ingreso, oficina, neto: ingreso - oficina, ahorro: r.ahorro, deuda: r.deuda, disponible: ingreso - oficina - r.ahorro - r.deuda, hay: ingreso !== 0n || oficina !== 0n || r.ahorro + r.deuda > 0n };
  });
  const conDatos = filas.filter((f) => f.hay);
  const prom = (f: (x: (typeof filas)[number]) => bigint) => (conDatos.length ? conDatos.reduce((a, x) => a + f(x), 0n) / BigInt(conDatos.length) : 0n);
  const proyeccion = prom((x) => x.oficina) + prom((x) => x.deuda) + prom((x) => x.ahorro);

  const nombres = new Set(categorias.map((c) => c.nombre.trim().toUpperCase()));
  const otras = [...real.oficina].filter(([k]) => !nombres.has(k.trim().toUpperCase()));
  const deudas = d.deudas.filter((x) => x.activa && x.deNegocio);
  // 4a: con la regla encendida cada pago trae la casilla para subir el presupuesto; lo que cobró el banco queda por agregar mientras siga pasado.
  const subir = d.regla !== null;
  const porAgregar = [...new Set(d.fuera.filter((f) => f.como === "banco" && f.lista === "oficina").map((f) => f.categoria))]
    .map((categoria) => ({ categoria, falta: deCategoria(real.oficina, categoria) - presup("oficina", categoria) }))
    .filter((x) => x.falta > 0n);
  const sinCuenta = categorias.filter((c) => !c.cuentaId).length;
  const bancoSugerido = cuentaParaPagar(d.opciones.efectivo);
  const opcionesBanco = d.opciones.efectivo.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>);
  const opcionesGasto = d.opciones.gastos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>);
  const e = `/e/${empresaId}`;
  const enlace = (a: number, m: number) => `/firma/${fid}/empire/presupuesto?anio=${a}&mes=${m}`;
  const nombreMes = MESES[mes - 1].toLowerCase();
  const vista = `anio=${anio}&mes=${mes}`;
  const numeroDe = (v?: string) => (v && /^\d{1,9}$/.test(v) ? v : null);
  const chico = { maxWidth: 210 };

  // Facturas de suplidores, gastos anotados y cuotas de deudas en una sola lista, por la fecha en que toca pagarlos.
  const lineasPorPagar = [
    ...conCuota.map((x) => ({
      fecha: x.cuota!.fecha,
      fila: (
        <tr key={`deuda-${x.id}`}>
          <td>{verFecha(x.cuota!.fecha)}{x.cuota!.atrasadas > 0 && <> <Chip tono="peligro">{x.cuota!.atrasadas > 1 ? `${x.cuota!.atrasadas} atrasadas` : "Vencido"}</Chip></>}</td>
          <td>{x.acreedor}<div className="sub" style={{ margin: 0 }}>Cuota de {verMonto(x.pagoMensual)} · se deben {verMonto(x.saldo)}</div></td>
          <td>Pago de deudas</td>
          <td className="num">{verMonto(x.cuota!.debe)}</td>
          <td>
            <Formulario accion={pagarCuotaAccion.bind(null, fid, vista, x.id)} boton="Pagar la cuota" className="fila">
              <input name="monto" inputMode="decimal" aria-label={`Cuánto se paga a ${x.acreedor}`} defaultValue={verMonto(x.cuota!.monto)} style={{ width: 120 }} />
              <input name="interes" inputMode="decimal" aria-label={`De ese pago, intereses, a ${x.acreedor}`} placeholder="Intereses" style={{ width: 110 }} />
              <select name="origen" aria-label={`Sale de, para ${x.acreedor}`} defaultValue={bancoSugerido} style={chico}>{opcionesBanco}</select>
              <input type="date" name="fecha" defaultValue={hoy} aria-label="Fecha del pago" />
              {subir && <SubirPresupuesto />}
            </Formulario>
          </td>
        </tr>
      ),
    })),
    ...d.compras.map((c) => ({
      fecha: c.vence,
      fila: (
        <tr key={c.id}>
          <td>{verFecha(c.vence)}{c.vence < hoy && <> <Chip tono="peligro">Vencido</Chip></>}</td>
          <td>{c.proveedor}<div className="sub" style={{ margin: 0 }}>Factura <Link href={`${e}/compras/${c.id}`}>{c.ncf}</Link></div></td>
          <td>{c.categoria}</td>
          <td className="num">{c.moneda === "DOP" ? verMonto(c.saldo) : `${c.moneda} ${verMonto(c.saldo)}`}</td>
          <td>
            {c.noDirecto ? <><Link href={`${e}/pagos/nuevo?compra=${c.id}`}>Pagar en Pagos</Link><div className="sub" style={{ margin: 0 }}>porque {c.noDirecto}</div></> : (
              <Formulario accion={pagarCompraAccion.bind(null, fid, vista, c.id)} boton="Pagar" className="fila">
                <select name="origen" aria-label={`Sale de, para ${c.proveedor}`} defaultValue={bancoSugerido} style={chico}>{opcionesBanco}</select>
                <select name="forma" aria-label="Forma de pago" defaultValue="02" style={chico}>{FORMAS_RAPIDAS.map((k) => <option key={k} value={k}>{FORMAS_PAGO[k]}</option>)}</select>
                <input type="date" name="fecha" defaultValue={hoy} aria-label="Fecha del pago" />
                {subir && <SubirPresupuesto />}
              </Formulario>
            )}
          </td>
        </tr>
      ),
    })),
    ...d.pendientes.map((g) => ({
      fecha: g.fecha,
      fila: (
        <tr key={g.id}>
          <td>{verFecha(g.fecha)}{g.fecha < hoy && <> <Chip tono="peligro">Vencido</Chip></>}</td>
          <td>{g.descripcion || g.categoria || "Gasto anotado"}<div className="sub" style={{ margin: 0 }}>{g.cuenta}</div></td>
          <td>{g.categoria ?? "—"}</td>
          <td className="num">{verMonto(g.monto)}</td>
          <td>
            <Formulario accion={marcarPagadoAccion.bind(null, fid, vista, g.id)} boton="Pagar" className="fila">
              <select name="origen" aria-label={`Sale de, para ${g.descripcion || g.categoria || "el gasto"}`} defaultValue={bancoSugerido} style={chico}>{opcionesBanco}</select>
              <input type="date" name="fecha" defaultValue={hoy} aria-label="Fecha del pago" />
              {subir && <SubirPresupuesto />}
            </Formulario>
            <Formulario accion={descartarPendienteAccion.bind(null, fid, g.id)} boton="Descartar" className="fila boton-chico"><></></Formulario>
          </td>
        </tr>
      ),
    })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Presupuesto" }]}
      titulo="Presupuesto"
      descripcion="Aquí se maneja la oficina: lo que entra, lo que hay que pagar y lo que se gasta, mes por mes. Es el mismo registro de la contabilidad: cada pago cae en su cuenta y mueve su banco. Lo cobrado de las facturas entra solo; solo lo cobrado cuenta como ingreso."
      acciones={<>
        <a className="ui-boton" href="#anotar">Anotar un gasto</a>
        <Link className="ui-boton primario" href={`${e}/salidas`}>Registrar salidas</Link>
      </>}
    >
      <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
        <label>Año<input name="anio" type="number" min={2000} max={2100} defaultValue={anio} style={{ width: 100 }} /></label>
        <label>Mes
          <select name="mes" defaultValue={mes}>{MESES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
        </label>
        <button className="ui-boton">Ver</button>
        <span className="ui-pastillas" style={{ marginLeft: "auto" }}>
          <Link className="ui-pastilla" href={enlace(anio - 1, mes)}>← {anio - 1}</Link>
          <Link className="ui-pastilla" href={enlace(anio + 1, mes)}>{anio + 1} →</Link>
        </span>
      </form>
      <nav className="ui-pastillas" aria-label="Ir a una parte del presupuesto" style={{ marginBottom: 14 }}>
        {[["regla", "Regla de pagos"], ["por-pagar", "Por pagar"], ["por-cobrar", "Por cobrar"], ["del-mes", "Presupuesto del mes"], ["resultado", "Resultado"], ["bancos", "Bancos"], ["categorias", "Categorías"]].map(([a, t]) => (
          <a key={a} className="ui-pastilla" href={`#${a}`}>{t}</a>
        ))}
      </nav>

      <Cifras>
        <Cifra etiqueta="Ingresos cobrados" valor={verMonto(totalIng)} nota={`${nombreMes} ${anio}`} />
        <Cifra etiqueta="Gastos de oficina" valor={verMonto(realOficina)} nota={`presupuestado ${verMonto(presOficina)}`} tono={presOficina > 0n && realOficina > presOficina ? "peligro" : "neutro"} />
        <Cifra etiqueta="Disponible" valor={verMonto(disponible)} nota="después de gastos, ahorro y deudas" tono={disponible < 0n ? "peligro" : "neutro"} />
        <Cifra etiqueta="Por pagar (hoy)" valor={verMonto(porPagar)} nota={vencido > 0n ? `vencido ${verMonto(vencido)}` : undefined} tono={vencido > 0n ? "peligro" : "neutro"} href="#por-pagar" />
        <Cifra etiqueta="Por cobrar (hoy)" valor={verMonto(porCobrar)} href="#por-cobrar" />
      </Cifras>

      <div className="ui-pila">
        <Panel titulo={`Resumen de ${nombreMes} ${anio}`}>
          <div className="ui-tabla">
            <table>
              <tbody>
                {(Object.keys(GRUPOS_INGRESO) as GrupoIngreso[]).map((g) => <tr key={g}><td>Ingresos · {GRUPOS_INGRESO[g]}</td><td className="num">{verMonto(ing[g])}</td></tr>)}
                <tr style={{ fontWeight: 700 }}><td>Total ingresos del mes</td><td className="num">{verMonto(totalIng)}</td></tr>
                {d.esperado.facturado > 0n && (
                  <tr>
                    <td className="sub">Esperado: igualas de {nombreMes} por cobrar (de {verMonto(d.esperado.facturado)} facturado). Entra como ingreso cuando se registra el pago.</td>
                    <td className="num sub">{verMonto(d.esperado.porCobrar)}</td>
                  </tr>
                )}
                <tr><td>(−) Gastos de oficina</td><td className="num">{verMonto(realOficina)}</td></tr>
                <tr style={{ fontWeight: 700 }}><td>» Dinero que generó la oficina (neto)</td><td className="num">{verMonto(netoOficina)}</td></tr>
                <tr><td>(−) Ahorrado este mes</td><td className="num">{verMonto(real.ahorro)}</td></tr>
                <tr><td>(−) Pagado a deudas del negocio</td><td className="num">{verMonto(real.deuda)}</td></tr>
                <tr style={{ fontWeight: 700 }}><td>» Disponible</td><td className="num">{verMonto(disponible)}</td></tr>
                <tr><td className="sub">Traspasos entre cuentas propias (no cuentan en el resultado)</td><td className="num sub">{verMonto(real.traspaso)}</td></tr>
                {real.socia > 0n && <tr><td className="sub">Entregado a la socia (va a su cuenta; no es gasto de Empire ni entra al presupuesto)</td><td className="num sub">{verMonto(real.socia)}</td></tr>}
                <tr><td className="sub">Exceso de la oficina sobre lo presupuestado</td><td className="num sub">{verMonto(excesoOficina)}</td></tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel titulo="Cuánto necesitas cubrir este mes">
          <p className="sub">Ingresos cobrados menos lo presupuestado de oficina, deudas y ahorro. Los días son laborables (lunes a viernes, sin feriados).</p>
          <div className="ui-tabla">
            <table>
              <tbody>
                <tr><td>Ingresos cobrados del mes</td><td className="num">{verMonto(totalIng)}</td></tr>
                <tr><td>(−) Oficina presupuestada</td><td className="num">{verMonto(presOficina)}</td></tr>
                <tr><td>(−) Deudas: pago mensual comprometido</td><td className="num">{verMonto(presDeuda)}</td></tr>
                <tr><td>(−) Ahorro mensual comprometido</td><td className="num">{verMonto(presAhorro)}</td></tr>
                <tr><td>Diferencia</td><td className="num">{verMonto(necesidad.diferencia)}</td></tr>
                <tr style={{ fontWeight: 700 }}><td>» Necesitas buscar para cubrir el mes</td><td className="num">{verMonto(necesidad.buscar)}</td></tr>
                <tr><td>Días laborables del mes</td><td className="num">{laborables}</td></tr>
                <tr><td>Meta por día laborable</td><td className="num">{verMonto(metaDiaria(necesidad.buscar, laborables))}</td></tr>
                <tr><td>Meta por quincena</td><td className="num">{verMonto(metaQuincenal(necesidad.buscar))}</td></tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel id="regla" titulo="Nada se paga fuera del presupuesto"
          acciones={<Chip tono={d.regla ? "ok" : "neutro"}>{d.regla ? `Encendida desde ${MESES[Number(d.regla.slice(5, 7)) - 1].toLowerCase()} ${d.regla.slice(0, 4)}` : "Apagada"}</Chip>}>
          <p className="sub" style={{ marginTop: 0 }}>
            {d.regla
              ? "Un pago del negocio se detiene si su categoría no tiene monto ese mes o ya no alcanza. Quien autoriza puede subirlo al registrar."
              : "Hoy se puede registrar cualquier pago. Enciéndela cuando ya estén escritos los montos de este mes."}
            {" "}No pasan por la regla lo personal, el ahorro, los traspasos ni lo que se adelanta por un cliente. Los pagos a la DGII y a la TSS sí pasan, cada uno en su categoría.
          </p>
          {porAgregar.length > 0 && (
            <>
              <p className="ui-nota aviso">El banco cobró por encima del presupuesto de {nombreMes}. Agrégalo para que cuadre.</p>
              {porAgregar.map((x) => (
                <Formulario key={x.categoria} accion={subirALoGastadoAccion.bind(null, fid, anio, mes, x.categoria)} boton="Subir a lo gastado" className="fila">
                  <span style={{ flex: "1 1 240px" }}>{x.categoria}: faltan RD$ {verMonto(x.falta)}</span>
                </Formulario>
              ))}
            </>
          )}
          {d.fuera.length > 0 && (
            <details style={{ margin: "10px 0" }}>
              <summary>Lo que entró por encima en {nombreMes} ({d.fuera.length})</summary>
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Día</th><th>Categoría</th><th>Qué fue</th><th className="num">Por encima</th><th>Cómo</th></tr></thead>
                  <tbody>
                    {d.fuera.map((f) => (
                      <tr key={f.id}>
                        <td>{verFecha(f.dia)}</td>
                        <td>{f.lista === "deuda" ? "Pago de deudas" : f.categoria}</td>
                        <td>{f.concepto}</td>
                        <td className="num">{verMonto(f.exceso)}</td>
                        <td>{f.como === "banco" ? "Lo cobró el banco" : `Lo subió ${f.quien}`}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          )}
          <Formulario accion={reglaPresupuestoAccion.bind(null, fid, !d.regla)} boton={d.regla ? "Apagar la regla" : "Encender la regla"} className="fila"><span /></Formulario>
        </Panel>

        <Panel id="por-pagar" titulo="Por pagar" acciones={<Link className="ui-boton chico" href={`${e}/compras/nueva`}>+ Registrar la factura de un suplidor</Link>}>
          {numeroDe(sp.pago) && <p className="ui-nota ok" role="status">Pagado: quedó el pago n.º {sp.pago} en Pagos, con su asiento.</p>}
          {numeroDe(sp.salida) && <p className="ui-nota ok" role="status">Pagado: quedó la salida n.º {sp.salida}, con su asiento.</p>}
          <p className="sub">
            Las facturas de suplidores registradas, los gastos anotados y las cuotas de las deudas. Nada de esto resta del presupuesto ni del banco
            hasta que se paga; al pagarlo queda su asiento y baja el banco. La factura de un suplidor con comprobante va al 606.
          </p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Vence</th><th>A quién o qué</th><th>Categoría</th><th className="num">Por pagar</th><th>Pagar</th></tr></thead>
              <tbody>
                {lineasPorPagar.map((x) => x.fila)}
                {lineasPorPagar.length === 0 && <tr><td colSpan={5} className="sub">No hay nada por pagar.</td></tr>}
                {lineasPorPagar.length > 0 && <tr style={{ fontWeight: 700 }}><td colSpan={3}>Total por pagar (en pesos)</td><td className="num">{verMonto(porPagar)}</td><td /></tr>}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel id="anotar" titulo="Anotar un gasto">
          <NuevoGasto subir={subir} accion={anotarGastoAccion.bind(null, fid)} categorias={categorias.map((c) => ({ nombre: c.nombre, cuentaId: c.cuentaId }))}
            gastos={d.opciones.gastos} efectivo={d.opciones.efectivo} hoy={hoy} />
          <p className="sub" style={{ marginBottom: 0 }}>
            El ahorro, el traspaso entre bancos y un abono extra a una deuda se registran en <Link href={`${e}/salidas`}>Registrar salidas</Link>.
          </p>
        </Panel>

        <Panel id="por-cobrar" titulo="Por cobrar" acciones={<>
          <Link className="ui-boton chico" href={`${e}/cxc`}>Ver todo</Link>
          <Link className="ui-boton chico" href={`${e}/facturas/nueva`}>Nueva factura</Link>
        </>}>
          <p className="sub">Lo que deben los clientes a hoy. Al registrar el pago entra al presupuesto en la fecha en que se cobró.</p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th className="num">Facturas</th><th className="num">Debe</th><th className="num">Días de atraso</th><th /></tr></thead>
              <tbody>
                {d.cobrar.slice(0, 8).map((c) => (
                  <tr key={c.clienteId}>
                    <td>{c.cliente}</td><td className="num">{c.facturas}</td><td className="num">{verMonto(c.saldo)}</td>
                    <td className="num">{c.diasAtraso > 0 ? <Chip tono="peligro">{c.diasAtraso}</Chip> : "—"}</td>
                    <td><Link href={`${e}/cxc/pagar?cliente=${c.clienteId}`}>Registrar su pago</Link></td>
                  </tr>
                ))}
                {d.cobrar.length === 0 && <tr><td colSpan={5} className="sub">Nadie debe nada.</td></tr>}
                {d.cobrar.length > 0 && (
                  <tr style={{ fontWeight: 700 }}>
                    <td colSpan={2}>Total por cobrar{d.cobrar.length > 8 ? ` (${d.cobrar.length} clientes; se muestran 8)` : ""}</td><td className="num">{verMonto(porCobrar)}</td>
                    <td colSpan={2} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel id="del-mes" titulo={`Presupuesto de ${nombreMes}`}>
          <p className="sub">
            «Real» es el dinero que de verdad salió en cada categoría: pagos a suplidores, gastos registrados, impuestos, TSS y lo anotado en el banco.
            A un suplidor con retención le cuenta lo que se le entregó; la retención cuenta al pagarla a la DGII.
            {sinCuenta > 0 && <> {sinCuenta === 1 ? "Hay 1 categoría" : `Hay ${sinCuenta} categorías`} sin cuenta: <a href="#categorias">elígela</a> para que sus pagos caigan solos.</>}
          </p>
          <Formulario accion={guardarPresupuestoAccion.bind(null, fid, anio, mes)} boton="Guardar el presupuesto del mes" className="">
            <h3 style={{ marginTop: 0 }}>Gastos de oficina</h3>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Categoría</th><th className="num">Presupuestado (RD$)</th><th className="num">Real (RD$)</th><th className="num">Diferencia</th><th className="num">% desv.</th><th>Estado</th></tr></thead>
                <tbody>
                  {categorias.map((c) => {
                    const p = presup("oficina", c.nombre), r = deCategoria(real.oficina, c.nombre);
                    const est = estadoPartida(p, r), dv = desviacion(p, r);
                    return (
                      <tr key={c.id}>
                        <td>{c.nombre}</td>
                        <td className="num"><input name={`m|oficina|${c.nombre}`} inputMode="decimal" defaultValue={p ? verMonto(p) : ""} aria-label={`Presupuestado ${c.nombre}`} style={{ width: 130, textAlign: "right" }} /></td>
                        <td className="num">{verMonto(r)}</td>
                        <td className="num">{verMonto(r - p)}</td>
                        <td className="num">{dv === null ? "" : `${dv > 0 ? "+" : ""}${dv.toFixed(1)} %`}</td>
                        <td><Chip tono={tono[est]}>{est}</Chip></td>
                      </tr>
                    );
                  })}
                  {otras.map(([k, v]) => (
                    <tr key={`o-${k}`}>
                      <td><em>{k}</em> <span className="sub">(no está en la lista)</span></td><td className="num">—</td><td className="num">{verMonto(v)}</td><td className="num">{verMonto(v)}</td><td /><td><Chip tono="peligro">Sin presupuesto</Chip></td>
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 700 }}>
                    <td>Total</td><td className="num">{verMonto(presOficina)}</td><td className="num">{verMonto(realOficina)}</td><td className="num">{verMonto(realOficina - presOficina)}</td><td /><td />
                  </tr>
                </tbody>
              </table>
            </div>
            <h3>Ahorro y deudas comprometidos</h3>
            <div className="ui-tabla">
              <table>
                <thead><tr><th /><th className="num">Presupuestado (RD$)</th><th className="num">Real (RD$)</th><th>Estado</th></tr></thead>
                <tbody>
                  {([["ahorro", "Ahorro del mes", presAhorro, real.ahorro], ["deuda", "Pago de deudas del mes", presDeuda, real.deuda]] as const).map(([lista, nombre, p, r]) => (
                    <tr key={lista}>
                      <td>{nombre}</td>
                      <td className="num"><input name={`m|${lista}|Total`} inputMode="decimal" defaultValue={p ? verMonto(p) : ""} aria-label={`Presupuestado ${nombre}`} style={{ width: 130, textAlign: "right" }} /></td>
                      <td className="num">{verMonto(r)}</td>
                      <td><Chip tono={tono[estadoPartida(p, r)]}>{estadoPartida(p, r)}</Chip></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <label style={{ display: "flex", gap: 8, alignItems: "center", margin: "10px 0 8px" }}>
              <input type="checkbox" name="todos" style={{ width: "auto" }} /> Repetir estos montos en los 12 meses de {anio}
            </label>
          </Formulario>
        </Panel>

        <Panel id="ahorro" titulo="Anotar el ahorro">
          <p className="sub">
            El ahorro es un traspaso a la cuenta de ahorro: no es un gasto. El dinero lo pasas tú en el banco y aquí queda con su asiento. Presupuestado
            en {nombreMes}: RD${verMonto(presAhorro)} · ahorrado: RD${verMonto(real.ahorro)}.
          </p>
          {d.opciones.efectivo.length < 2 ? (
            <p className="ui-nota aviso">Hacen falta dos cuentas de efectivo: de dónde sale y la de ahorro. Agrégalas en <Link href={`${e}/bancos`}>Bancos</Link>.</p>
          ) : (
            <Formulario accion={anotarAhorroAccion.bind(null, fid)} boton="Anotar el ahorro" className="fila">
              <label style={{ flex: "1 1 200px" }}>Sale de<select name="origen" required defaultValue={bancoSugerido}>{opcionesBanco}</select></label>
              <label style={{ flex: "1 1 200px" }}>Va a la cuenta<select name="destino" required defaultValue={cuentaDeAhorro(d.opciones.efectivo)}><option value="" disabled>Elige…</option>{opcionesBanco}</select></label>
              {d.metas.some((x) => x.activa) && (
                <label style={{ flex: "1 1 180px" }}>Meta
                  <select name="meta" defaultValue=""><option value="">Sin meta</option>{d.metas.filter((x) => x.activa).map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select>
                </label>
              )}
              <label style={{ width: 140 }}>Cuánto<input key={`${mes}-${String(real.ahorro)}`} name="monto" inputMode="decimal" required defaultValue={presAhorro > real.ahorro ? verMonto(presAhorro - real.ahorro) : ""} /></label>
              <label>Fecha<input type="date" name="fecha" required defaultValue={hoy} /></label>
              <label>Referencia<input name="referencia" maxLength={80} /></label>
            </Formulario>
          )}
          {d.metas.some((x) => x.activa && x.cuentaId) && <p className="sub" style={{ marginBottom: 0 }}>Si eliges una meta que tiene cuenta propia, el dinero va a esa cuenta.</p>}
        </Panel>

        <Panel titulo="La aplicación · el 10 %" acciones={<Link className="ui-boton chico" href={`/firma/${fid}/empire/cargo-aplicacion`}>Pasar el 10 % a su cuenta</Link>}>
          <p className="sub">
            Lo cobrado por el <Link href={`/firma/${fid}/empire/cargo-aplicacion`}>cargo por la aplicación</Link> entra como ingreso; lo que se paga de
            la aplicación se anota en la categoría «{app?.nombre ?? "Gastos de la aplicación"}».
          </p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th /><th className="num">{MESES[mes - 1]}</th><th className="num">Enero a {nombreMes}</th></tr></thead>
              <tbody>
                <tr><td>Cobrado por la aplicación</td><td className="num">{verMonto(ing.cargo_app)}</td><td className="num">{verMonto(appCobradoAnio)}</td></tr>
                <tr><td>(−) Gastado en la aplicación</td><td className="num">{verMonto(gastoApp(mes))}</td><td className="num">{verMonto(appGastadoAnio)}</td></tr>
                <tr style={{ fontWeight: 700 }}><td>» Queda de la aplicación</td><td className="num">{verMonto(ing.cargo_app - gastoApp(mes))}</td><td className="num">{verMonto(appCobradoAnio - appGastadoAnio)}</td></tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel id="resultado" titulo={`Resultado de ${nombreMes}: ${neta < 0n ? "se perdió" : "se ganó"} RD$ ${verMonto(neta < 0n ? -neta : neta)}`}
          acciones={<Link className="ui-boton chico" href={`${e}/estados`}>Ver los estados financieros</Link>}>
          <p className="sub">Según la contabilidad: cuenta lo facturado y lo gastado, aunque todavía no se haya cobrado o pagado. Por eso puede ser distinto de lo disponible.</p>
          <div className="ui-tabla">
            <table className="estado-financiero">
              <thead><tr><th />{d.resultado.columnas.map((c) => <th key={c.titulo} className="num">{c.titulo}</th>)}</tr></thead>
              <tbody>
                {d.resultado.filas.map((f, i) => (
                  <tr key={i} className={`fila-${f.tipo}`}>
                    <td>{f.texto}</td>
                    {f.valores.map((v, j) => <td key={j} className="num">{f.tipo === "seccion" ? "" : verMonto(v)}</td>)}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel id="bancos" titulo={`Bancos · fin de ${nombreMes}`} acciones={<Link className="ui-boton chico" href={`${e}/bancos`}>Agregar o importar cuentas de banco</Link>}>
          <p className="sub">
            «En la contabilidad» es lo que dicen los libros al fin del mes; «según el banco», el último estado de cuenta importado. Una cuenta está
            cuadrada cuando su mes se cierra en la conciliación.
          </p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cuenta</th><th className="num">Entró en el mes</th><th className="num">Salió en el mes</th><th className="num">En la contabilidad</th><th className="num">Según el banco</th><th>Conciliación</th></tr></thead>
              <tbody>
                {d.bancos.map((b) => {
                  const est = b.banco && estadoDeBanco(b.banco);
                  return (
                    <tr key={b.id}>
                      <td>{b.codigo} · {b.nombre}{b.banco?.uso && <div className="sub" style={{ margin: 0 }}>{USOS_BANCO[b.banco.uso]}</div>}</td><td className="num">{verMonto(b.entradas)}</td><td className="num">{verMonto(b.salidas)}</td><td className="num">{verMonto(b.saldo)}</td>
                      <td className="num">{b.banco?.al ? <>{verMonto(b.banco.saldo)}<div className="sub" style={{ margin: 0 }}>al {verFecha(b.banco.al)}</div></> : "—"}</td>
                      <td>
                        {b.banco && est ? (
                          <Link href={est.periodo ? `${e}/bancos/${b.banco.id}/conciliacion?mes=${est.periodo}` : `${e}/bancos/${b.banco.id}`}>
                            <Chip tono={est.bien ? "ok" : "peligro"}>{est.texto}</Chip>
                          </Link>
                        ) : <span className="sub">No está en Bancos</span>}
                      </td>
                    </tr>
                  );
                })}
                <tr style={{ fontWeight: 700 }}><td>Total</td><td className="num">{verMonto(d.bancos.reduce((a, b) => a + b.entradas, 0n))}</td><td className="num">{verMonto(d.bancos.reduce((a, b) => a + b.salidas, 0n))}</td><td className="num">{verMonto(d.bancos.reduce((a, b) => a + b.saldo, 0n))}</td><td colSpan={2} /></tr>
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel titulo={`Mes por mes · ${anio}`}>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Mes</th><th className="num">Ingresos</th><th className="num">Oficina</th><th className="num">Neto oficina</th><th className="num">Ahorro</th><th className="num">Deudas</th><th className="num">Disponible</th></tr></thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={f.nombre} style={f.hay ? undefined : { color: "var(--suave)" }}>
                    <td><Link href={enlace(anio, i + 1)} style={i + 1 === mes ? { fontWeight: 700 } : undefined}>{f.nombre}</Link></td>
                    <td className="num">{verMonto(f.ingreso)}</td><td className="num">{verMonto(f.oficina)}</td><td className="num">{verMonto(f.neto)}</td>
                    <td className="num">{verMonto(f.ahorro)}</td><td className="num">{verMonto(f.deuda)}</td><td className="num">{verMonto(f.disponible)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>Proyección del mes siguiente · cuánto necesito generar</h3>
          <p className="sub" style={{ margin: "4px 0 0" }}>
            Promedio de los {conDatos.length} {conDatos.length === 1 ? "mes con movimientos" : "meses con movimientos"} de {anio}:
            oficina {verMonto(prom((x) => x.oficina))} + deudas {verMonto(prom((x) => x.deuda))} + ahorro {verMonto(prom((x) => x.ahorro))}.
          </p>
          <p style={{ fontSize: "1.3rem", fontWeight: 700, margin: "6px 0 0" }}>RD$ {verMonto(proyeccion)}</p>
        </Panel>

        <Panel titulo="Ingresos del mes por cliente">
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Grupo</th><th className="num">Cobrado (RD$)</th></tr></thead>
              <tbody>
                {d.clientes.map((c, i) => <tr key={i}><td>{c.cliente}</td><td>{GRUPOS_INGRESO[c.grupo]}</td><td className="num">{verMonto(c.cobrado)}</td></tr>)}
                {d.clientes.length === 0 && <tr><td colSpan={3} className="sub">No se cobró ninguna factura este mes. Los anticipos se cuentan arriba, en su grupo.</td></tr>}
              </tbody>
            </table>
          </div>
        </Panel>

        <Panel titulo="Metas de ahorro">
          <p className="sub">Cada aporte se registra en <Link href={`${e}/salidas`}>Registrar salidas</Link> como «Ahorro», eligiendo la meta. El acumulado cuenta todo lo aportado, de cualquier año: los saldos pasan solos al año siguiente.</p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Meta</th><th>Tipo</th><th>Fecha objetivo</th><th className="num">Meta (RD$)</th><th className="num">Acumulado</th><th className="num">Falta</th><th className="num">Aporte mensual necesario</th><th>Estado</th></tr></thead>
              <tbody>
                {d.metas.filter((m) => m.activa).map((m) => (
                  <tr key={m.id}>
                    <td>{m.nombre}{m.cuenta && <div className="sub" style={{ margin: 0 }}>{m.cuenta}</div>}</td><td>{m.tipo}</td><td>{m.objetivo ? verFecha(m.objetivo) : "—"}</td>
                    <td className="num">{verMonto(m.meta)}</td><td className="num">{verMonto(m.acumulado)}</td><td className="num">{verMonto(m.falta)}</td><td className="num">{verMonto(m.aporte)}</td>
                    <td><Chip tono={m.estado === "Vencida" ? "peligro" : m.estado === "Cumplida" ? "ok" : "neutro"}>{m.estado}</Chip></td>
                  </tr>
                ))}
                {d.metas.every((m) => !m.activa) && <tr><td colSpan={8} className="sub">Todavía no hay metas. Agrega la primera abajo.</td></tr>}
                {d.metas.some((m) => m.activa) && <tr style={{ fontWeight: 700 }}><td colSpan={6}>Total de aportes mensuales necesarios</td><td className="num">{verMonto(d.metas.reduce((a, m) => a + m.aporte, 0n))}</td><td /></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
        <details className="ui-panel">
          <summary><strong>Agregar o cambiar una meta</strong></summary>
          <div className="cuerpo">
            {d.metas.filter((m) => m.activa).map((m) => (
              <div key={m.id} className="fila" style={{ alignItems: "flex-end", margin: "10px 0" }}>
                <Formulario accion={guardarMetaAccion.bind(null, fid, m.id)} boton="Cambiar" className="fila">
                  <label>Nombre<input name="nombre" defaultValue={m.nombre} required maxLength={80} /></label>
                  <label>Tipo<input name="tipo" list="tipos-meta" defaultValue={m.tipo} maxLength={40} /></label>
                  <label style={{ width: 140 }}>Meta (RD$)<input name="meta" inputMode="decimal" defaultValue={verMonto(m.meta)} required /></label>
                  <label>Fecha objetivo<input type="date" name="objetivo" defaultValue={m.objetivo ?? ""} /></label>
                  <label>Cuenta de ahorro
                    <select key={m.cuentaId ?? "sin"} name="cuenta" defaultValue={m.cuentaId ?? ""}><option value="">Sin cuenta propia</option>{d.cuentas.ahorro.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
                  </label>
                </Formulario>
                <Formulario accion={quitarMetaAccion.bind(null, fid, m.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>
              </div>
            ))}
            <h3>Meta nueva</h3>
            <Formulario accion={guardarMetaAccion.bind(null, fid, null)} boton="Agregar meta" className="fila">
              <label>Nombre<input name="nombre" required maxLength={80} placeholder="Ej.: Fondo de emergencia" /></label>
              <label>Tipo<input name="tipo" list="tipos-meta" maxLength={40} defaultValue="Otro" /></label>
              <label style={{ width: 140 }}>Meta (RD$)<input name="meta" inputMode="decimal" required /></label>
              <label>Fecha objetivo<input type="date" name="objetivo" /></label>
              <label>Cuenta de ahorro
                <select name="cuenta" defaultValue=""><option value="">Sin cuenta propia</option>{d.cuentas.ahorro.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
              </label>
            </Formulario>
            <datalist id="tipos-meta">{TIPOS_META.map((t) => <option key={t} value={t} />)}</datalist>
          </div>
        </details>

        <Panel titulo="Deudas del negocio">
          <p className="sub">
            Lo que Empire debe con un acuerdo de pago: a un banco, un suplidor o una persona. Con la fecha de la próxima cuota, cada una sale en
            «Por pagar» y en las alertas. De cada pago, el capital baja la deuda y los intereses son gasto. Una factura ya registrada en Compras no
            se carga aquí: ya sale en «Por pagar». Al cargarla puedes hacer su asiento; las que queden sin él salen en <Link href={`/firma/${fid}/empire/reportes#revision`}>Reportes de Empire</Link>.
          </p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Acreedor</th><th className="num">Balance inicial</th><th className="num">Pagado</th><th className="num">Intereses</th><th className="num">Capital</th><th className="num">Saldo actual</th><th className="num">% pagado</th><th className="num">Cuota</th><th>Próxima</th><th>Liquida</th><th>Estado</th></tr></thead>
              <tbody>
                {deudas.map((x) => (
                  <tr key={x.id}>
                    <td>{x.acreedor}<div className="sub" style={{ margin: 0 }}>{x.cuentaPrestamo}</div></td><td className="num">{verMonto(x.inicial)}</td><td className="num">{verMonto(x.pagado)}</td><td className="num">{verMonto(x.intereses)}</td>
                    <td className="num">{verMonto(x.capital)}</td><td className="num">{verMonto(x.saldo)}</td><td className="num">{x.porcentaje.toFixed(1)} %</td><td className="num">{verMonto(x.pagoMensual)}</td>
                    <td>{x.cuota ? verFecha(x.cuota.fecha) : "—"}</td>
                    <td>{x.liquidacion ?? "—"}</td><td><Chip>{x.estado}</Chip></td>
                  </tr>
                ))}
                {deudas.length === 0 && <tr><td colSpan={11} className="sub">No hay deudas del negocio anotadas.</td></tr>}
                {deudas.length > 0 && (
                  <tr style={{ fontWeight: 700 }}>
                    <td>Totales</td><td className="num">{verMonto(deudas.reduce((a, x) => a + x.inicial, 0n))}</td><td className="num">{verMonto(deudas.reduce((a, x) => a + x.pagado, 0n))}</td>
                    <td className="num">{verMonto(deudas.reduce((a, x) => a + x.intereses, 0n))}</td><td className="num">{verMonto(deudas.reduce((a, x) => a + x.capital, 0n))}</td>
                    <td className="num">{verMonto(deudas.reduce((a, x) => a + x.saldo, 0n))}</td><td colSpan={5} />
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </Panel>
        <details className="ui-panel">
          <summary><strong>Agregar o cambiar una deuda del negocio</strong></summary>
          <div className="cuerpo">
            {deudas.map((x) => (
              <div key={x.id} className="fila" style={{ alignItems: "flex-end", margin: "10px 0" }}>
                <Formulario accion={guardarDeudaAccion.bind(null, fid, x.id)} boton="Cambiar" className="fila">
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
            ))}
            <h3>Deuda nueva</h3>
            <Formulario accion={guardarDeudaAccion.bind(null, fid, null)} boton="Agregar deuda" className="fila">
              <input type="hidden" name="tipo" value={TIPO_DEUDA_NEGOCIO} />
              <label>Suplidor
                <select name="suplidor" defaultValue="">
                  <option value="">Otra persona (escríbela)</option>
                  {d.cuentas.suplidores.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>
              </label>
              <label>Nombre de la persona<input name="acreedor" maxLength={120} placeholder="Si no es un suplidor" /></label>
              <label style={{ width: 160 }}>Cuánto se debe hoy<input name="inicial" inputMode="decimal" defaultValue="" required /></label>
              <label style={{ width: 130 }}>Cuota mensual<input name="pago" inputMode="decimal" required /></label>
              <label>Próxima cuota<input type="date" name="proxima" required /></label>
              <label>Cuenta del préstamo
                <select name="prestamo" required defaultValue=""><option value="" disabled>Elige…</option>{d.cuentas.pasivos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
              </label>
              <label>Cuenta de intereses
                <select name="interes" required defaultValue={d.cuentas.intereses.find((c) => c.codigo === "620102")?.id ?? ""}><option value="" disabled>Elige…</option>{d.cuentas.intereses.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
              </label>
              <label style={{ flex: "1 1 260px" }}>Asiento: contra qué cuenta entra
                <select name="contra" defaultValue=""><option value="">Hacerlo después</option>{d.contra.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
              </label>
              <label>Fecha del asiento<input type="date" name="fecha_asiento" defaultValue={hoy} /></label>
              <p className="sub" style={{ flex: "1 1 100%" }}>
                Contra qué cuenta: el banco donde cayó el préstamo, lo que se compró o el gasto que quedó debiendo. Si ya se debía desde antes, pregúntale a la contadora.
              </p>
            </Formulario>
          </div>
        </details>

        <details className="ui-panel ancla" id="categorias">
          <summary><strong>Categorías y sus cuentas</strong>{sinCuenta > 0 && <> <Chip tono="aviso">{sinCuenta} sin cuenta</Chip></>}</summary>
          <div className="cuerpo">
            <p className="sub">
              Cada categoría va unida a una cuenta del catálogo: al anotar un gasto, la categoría pone la cuenta; y lo que se paga a un suplidor o se
              registra en el banco cae en su categoría. Quitar una categoría solo la esconde: lo ya gastado se sigue viendo.
            </p>
            <ul style={{ listStyle: "none", padding: 0, margin: "0 0 8px", display: "grid", gap: 8 }}>
              {categorias.map((c) => (
                <li key={c.id} className="fila" style={{ alignItems: "flex-end", gap: 8 }}>
                  <Formulario accion={cambiarCategoriaAccion.bind(null, fid, c.id)} boton="Guardar" className="fila">
                    <label>Categoría{c.aplicacion ? " (la de la aplicación)" : ""}<input name="nombre" defaultValue={c.nombre} maxLength={80} aria-label={`Nombre de ${c.nombre}`} /></label>
                    <label>Cuenta<select key={c.cuentaId ?? "sin"} name="cuenta" defaultValue={c.cuentaId ?? ""} aria-label={`Cuenta de ${c.nombre}`}><option value="">Sin cuenta</option>{opcionesGasto}</select></label>
                  </Formulario>
                  {!c.aplicacion && <Formulario accion={quitarCategoriaAccion.bind(null, fid, c.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>}
                </li>
              ))}
            </ul>
            <Formulario accion={agregarCategoriaAccion.bind(null, fid)} boton="Agregar categoría" className="fila">
              <label style={{ flex: "2 1 240px" }}>Nueva categoría<input name="nombre" required maxLength={80} /></label>
              <label>Cuenta<select name="cuenta" defaultValue=""><option value="">Sin cuenta</option>{opcionesGasto}</select></label>
            </Formulario>
          </div>
        </details>

        <details className="ui-panel">
          <summary><strong>Empezar {anio} con lo de otro año</strong></summary>
          <div className="cuerpo">
            <p className="sub">Copia los montos presupuestados de otro año a {anio} (solo donde {anio} no tiene nada). Los años anteriores quedan guardados para consultar y comparar.</p>
            <Formulario accion={copiarAnioAccion.bind(null, fid, anio)} boton="Copiar" className="fila">
              <label>Copiar desde el año<input name="desde" type="number" min={2000} max={2100} defaultValue={anio - 1} style={{ width: 110 }} /></label>
            </Formulario>
          </div>
        </details>
      </div>
    </Pagina>
  );
}
