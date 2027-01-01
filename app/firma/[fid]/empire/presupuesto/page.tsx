import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { Chip, Cifra, Cifras, Pagina, Panel, type Tono } from "@/app/ui/componentes";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { FORMAS_PAGO, TIPOS_GASTO } from "@/lib/compras";
import { alMes, FRECUENCIAS, planDeCuotas } from "@/lib/cuotas";
import { cuentasContra } from "@/lib/deuda-asiento";
import { planDelAnio } from "@/lib/plan-presupuesto";
import { movimientosDeBancos, TIPOS_MOVIMIENTO } from "@/lib/movimientos-firma";
import { listarPlan, prepararPlan } from "@/lib/plan-pagos";
import { deudaPorCliente } from "@/lib/cxc";
import { conEmpresa } from "@/lib/db";
import { esLaborable } from "@/lib/dias-laborables";
import { estadoResultados, inicioEjercicio } from "@/lib/estados";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import {
  categoriasDe, cuentasFiscales, CLASES, claveMonto, type Clase, desviacion, diasDelMes, estadoPartida, GRUPOS_INGRESO, igualasEsperadas, ingresosDelAnio, MESES, metaDiaria, metaQuincenal,
  montosDelAnio, montosEscritos, necesidadDelMes, realDelAnio, sembrarCategorias, sumar, totalIngresos, type GrupoIngreso,
} from "@/lib/presupuesto";
import { bancosDelPresupuesto, comprasPorPagar, estadoDeBanco } from "@/lib/presupuesto-centro";
import { cuentasDePresupuesto, ingresosPorCliente, listarDeudas, listarMetas } from "@/lib/presupuesto-metas";
import { cuentasDeIngreso, ingresosPorPartida } from "@/lib/presupuesto-partidas";
import { listarPendientes } from "@/lib/presupuesto-pendientes";
import { fueraDelMes, reglaPresupuesto } from "@/lib/regla-presupuesto";
import { CATEGORIAS_PERSONALES, cuentasParaSalida } from "@/lib/salidas";
import { feriadosDe } from "@/lib/tramites";
import { cuentaDeAhorro, cuentaParaPagar, USOS_BANCO } from "@/lib/uso-banco";
import {
  anotarAhorroAccion, anotarIngresoAccion, reglaPresupuestoAccion, subirALoGastadoAccion,
} from "../../../presupuesto-acciones";
import { anotarGastoAccion, descartarPendienteAccion, marcarPagadoAccion, pagarCompraAccion, pagarCuotaAccion } from "../../../pendientes-acciones";
import {
  copiarMesAccion, registrarDeudaAccion, registrarFacturaAccion, registrarPersonalAccion, registrarPorPagarAccion, registrarTraspasoAccion,
} from "../../../registrar-acciones";
import { PanelDeudas, PanelMetas, PanelMontos, PanelPlan, Partidas } from "./formularios";
import { VISTAS_PRESUPUESTO as VISTAS, type Vista } from "@/lib/vistas-presupuesto";
import { Registrar } from "./registrar";

export const metadata = { title: "Presupuesto · Empire Tax & Legal" };

const tono: Record<ReturnType<typeof estadoPartida>, Tono> = { "Sin presupuesto": "neutro", Excedido: "peligro", "Cerca del límite": "aviso", Dentro: "ok" };
// Las formas con las que se paga de un toque desde aquí (las demás, en Pagos).
const FORMAS_RAPIDAS = ["02", "01", "03"];

// El presupuesto de Empire como centro (rediseño por menú, entrega E): lo que entra, lo que hay que pagar, lo que se gasta y cómo cuadran los
// bancos, mes por mes. Es el mismo registro de la contabilidad: cada pago cae en su cuenta y mueve su banco. Solo administradores.
export default async function Presupuesto({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{
    anio?: string; mes?: string; ver?: string; pago?: string; salida?: string; tipo?: string; banco?: string; categoria?: string;
    registrar?: string; monto?: string; fecha?: string; pendiente?: string; nombre?: string;
  }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, true, true);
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
  const ver: Vista = VISTAS.find(([k]) => k === sp.ver)?.[0] ?? "resumen";
  // Lo que se filtra en «Movimientos».
  const filtro = {
    tipo: sp.tipo && Object.hasOwn(TIPOS_MOVIMIENTO, sp.tipo) ? sp.tipo : null,
    bancoId: sp.banco && esUuid(sp.banco) ? sp.banco : null, categoria: sp.categoria?.slice(0, 80) || null,
  };

  const d = await conEmpresa(empresaId, async (tx) => {
    await sembrarCategorias(tx, empresaId);
    await prepararPlan(tx, empresaId, usuario.id, hoy);
    const [{ mes_cierre }] = await tx<{ mes_cierre: number }[]>`SELECT mes_cierre FROM empresas WHERE id = ${empresaId}`;
    return {
      categorias: await categoriasDe(tx, "oficina", false),
      partidasIngreso: await categoriasDe(tx, "ingreso"), otrosIngresos: await ingresosPorPartida(tx, inicioMes, finMes),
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
      metas: await listarMetas(tx, hoy), deudas: await listarDeudas(tx, hoy),
      clientes: await ingresosPorCliente(tx, inicioMes, finMes),
      regla: await reglaPresupuesto(tx), fuera: await fueraDelMes(tx, anio, mes),
      cuentas: await cuentasDePresupuesto(tx), plan: await listarPlan(tx), fiscales: await cuentasFiscales(tx),
      comprometido: await planDelAnio(tx, anio), escritos: await montosEscritos(tx, anio), contra: await cuentasContra(tx),
      cuentasIngreso: await cuentasDeIngreso(tx), todosIngreso: await categoriasDe(tx, "ingreso", false),
      tiposMeta: (await categoriasDe(tx, "meta")).map((x) => x.nombre),
      movimientos: ver === "movimientos" ? await movimientosDeBancos(tx, { desde: inicioMes, hasta: finMes, ...filtro }) : [],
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
  const configurar = `/firma/${fid}/empire/presupuesto/configuracion`;
  const e = `/e/${empresaId}`;
  const base = `/firma/${fid}/empire/presupuesto`;
  const bancoDelPlan = new Map(d.plan.filter((x) => x.bancoId).map((x) => [x.id, x.bancoId!]));
  const enlace = (a: number, m: number) => `/firma/${fid}/empire/presupuesto?ver=${ver}&anio=${a}&mes=${m}`;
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
          <td><details><summary>Registrar pago</summary>
            <Formulario accion={pagarCuotaAccion.bind(null, fid, vista, x.id)} boton="Pagar la cuota" className="fila">
              <input name="monto" inputMode="decimal" aria-label={`Cuánto se paga a ${x.acreedor}`} defaultValue={verMonto(x.cuota!.monto)} style={{ width: 120 }} />
              <input name="interes" inputMode="decimal" aria-label={`De ese pago, intereses, a ${x.acreedor}`} placeholder="Intereses" style={{ width: 110 }} />
              <select name="origen" aria-label={`Sale de, para ${x.acreedor}`} defaultValue={bancoSugerido} style={chico}>{opcionesBanco}</select>
              <input type="date" name="fecha" defaultValue={hoy} aria-label="Fecha del pago" />
              {subir && <SubirPresupuesto />}
            </Formulario>
          </details></td>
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
              <details><summary>Registrar pago</summary><Formulario accion={pagarCompraAccion.bind(null, fid, vista, c.id)} boton="Pagar" className="fila">
                <select name="origen" aria-label={`Sale de, para ${c.proveedor}`} defaultValue={bancoSugerido} style={chico}>{opcionesBanco}</select>
                <select name="forma" aria-label="Forma de pago" defaultValue="02" style={chico}>{FORMAS_RAPIDAS.map((k) => <option key={k} value={k}>{FORMAS_PAGO[k]}</option>)}</select>
                <input type="date" name="fecha" defaultValue={hoy} aria-label="Fecha del pago" />
                {subir && <SubirPresupuesto />}
              </Formulario></details>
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
          <td><details><summary>Registrar pago</summary>
            <Formulario accion={marcarPagadoAccion.bind(null, fid, vista, g.id)} boton="Pagar" className="fila">
              <select name="origen" aria-label={`Sale de, para ${g.descripcion || g.categoria || "el gasto"}`} defaultValue={(g.plan && bancoDelPlan.get(g.plan)) || bancoSugerido} style={chico}>{opcionesBanco}</select>
              <input type="date" name="fecha" defaultValue={hoy} aria-label="Fecha del pago" />
              {subir && <SubirPresupuesto />}
            </Formulario>
            <Link className="sub" href={`${base}?ver=por-pagar&${vista}&registrar=gasto&pendiente=${g.id}&monto=${encodeURIComponent(verMonto(g.monto))}&nombre=${encodeURIComponent(g.descripcion || g.categoria || "")}&categoria=${encodeURIComponent(g.categoria ?? "")}`}>Llegó la factura con NCF</Link>
            <Formulario accion={descartarPendienteAccion.bind(null, fid, g.id)} boton="Descartar" className="fila boton-chico"><></></Formulario>
          </details></td>
        </tr>
      ),
    })),
  ].sort((a, b) => a.fecha.localeCompare(b.fecha));

  const [a0, m0] = mes === 1 ? [anio - 1, 12] : [anio, mes - 1];
  const [a1, m1] = mes === 12 ? [anio + 1, 1] : [anio, mes + 1];
  const en7 = new Date(Date.parse(`${hoy}T00:00:00Z`) + 7 * 86400000).toISOString().slice(0, 10);
  const proximos = [
    ...conCuota.map((x) => ({ fecha: x.cuota!.fecha, que: x.acreedor, monto: x.cuota!.debe })),
    ...d.compras.map((c) => ({ fecha: c.vence, que: `${c.proveedor} · ${c.ncf}`, monto: c.saldoPesos })),
    ...d.pendientes.map((g) => ({ fecha: g.fecha, que: g.descripcion || g.categoria || "Gasto anotado", monto: g.monto })),
  ].filter((x) => x.fecha <= en7).sort((a, b) => a.fecha.localeCompare(b.fecha));
  // Gasto por categoría contra lo presupuestado, lo más grande primero.
  const barras = [
    ...categorias.map((c) => ({ nombre: c.nombre, p: presup("oficina", c.nombre), r: deCategoria(real.oficina, c.nombre) })),
    ...otras.map(([k, v]) => ({ nombre: k, p: 0n, r: v })),
  ].filter((x) => x.p > 0n || x.r > 0n).sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : b.p > a.p ? 1 : -1));
  const fiscales = d.fiscales;

  // Fase 2, entrega 3: las líneas de ingresos y de gastos del mes, con lo presupuestado, lo real y cuándo se paga.
  const otrosPorNombre = d.otrosIngresos.reduce((a, x) => a + x.monto, 0n);
  const grupos = (Object.keys(GRUPOS_INGRESO) as GrupoIngreso[]).filter((g) => g !== "otros").map((g) => {
    const nombre = GRUPOS_INGRESO[g];
    const escrito = presup("ingreso", nombre);
    return { nombre, clase: g === "igualas" ? "Fijo" : "Variable", sePaga: g === "igualas" ? "25 al 30" : "—", p: escrito || (g === "igualas" ? d.esperado.facturado : 0n), r: ing[g], siempre: g === "igualas" || g === "servicios" };
  });
  const lineasIngreso = [
    ...grupos,
    ...d.partidasIngreso.map((x) => ({ nombre: x.nombre, clase: "Variable", sePaga: "—", p: presup("ingreso", x.nombre), r: deCategoria(new Map(d.otrosIngresos.map((o) => [o.nombre, o.monto])), x.nombre), siempre: true })),
    { nombre: GRUPOS_INGRESO.otros, clase: "Variable", sePaga: "—", p: 0n, r: ing.otros - otrosPorNombre, siempre: false },
  ].filter((x) => x.siempre || x.p > 0n || x.r !== 0n);
  const presIngresos = lineasIngreso.reduce((a, x) => a + x.p, 0n);
  const libre = presIngresos - presOficina - presDeuda - presAhorro;
  const sePaga = (categoria: string) => [...new Set(d.plan.filter((x) => x.categoria.trim().toUpperCase() === categoria.trim().toUpperCase())
    .map((x) => (x.frecuencia === "quincenal" ? "15 y 30" : x.frecuencia === "mensual" ? `Día ${Number(x.primera.slice(8))}` : FRECUENCIAS[x.frecuencia])))].join(", ") || "—";
  const claseDe = (nombre: string) => { const c = categorias.find((x) => x.nombre === nombre); return c ? CLASES[c.clase] : "—"; };
  const lineasGasto = [...barras].sort((a, b) => (b.p > a.p ? 1 : b.p < a.p ? -1 : b.r > a.r ? 1 : -1));
  const cuotasDelMes = deudas.filter((x) => x.aprobada && x.primera).map((x) => ({
    x, monto: planDeCuotas(x.primera!, x.inicial, x.pagoMensual, x.frecuencia).filter((q) => q.fecha >= inicioMes && q.fecha <= finMes).reduce((a, q) => a + q.monto, 0n),
  })).filter((q) => q.monto > 0n);
  const metasDelMes = d.metas.filter((m) => m.activa && m.aportePlan > 0n);
  const avance = (p: bigint, r: bigint, esIngreso: boolean) => {
    const pct = p > 0n ? Math.max(0, Math.min(100, Number((r * 100n) / p))) : r > 0n ? 100 : 0;
    const clase = esIngreso ? "" : p > 0n && r > p ? "peligro" : p > 0n && r * 10n >= p * 9n ? "aviso" : p === 0n && r > 0n ? "peligro" : "";
    return <div className={`barra-gasto sola ${clase}`}><span className="riel" role="img" aria-label={`${pct} %`}><span style={{ width: `${pct}%` }} /></span></div>;
  };
  const tablaLineas = (titulo: string, lineas: { nombre: string; clase: string; sePaga: string; p: bigint; r: bigint }[], esIngreso: boolean) => (
    <div className="ui-tabla">
      <table>
        <thead><tr><th>{titulo}</th><th>Clase</th><th>{esIngreso ? "Se cobra" : "Se paga"}</th><th className="num">Presupuestado</th><th className="num">Real</th><th className="num">{esIngreso ? "Falta" : "Disponible"}</th><th>Avance</th></tr></thead>
        <tbody>
          {lineas.map((x) => (
            <tr key={x.nombre}><td>{x.nombre}</td><td>{x.clase}</td><td>{x.sePaga}</td><td className="num">{verMonto(x.p)}</td><td className="num">{verMonto(x.r)}</td><td className="num">{verMonto(x.p - x.r)}</td><td>{avance(x.p, x.r, esIngreso)}</td></tr>
          ))}
          {lineas.length === 0 && <tr><td colSpan={7} className="sub">Todavía no hay montos ni movimientos en este mes.</td></tr>}
          <tr style={{ fontWeight: 700 }}>
            <td colSpan={3}>Total</td><td className="num">{verMonto(lineas.reduce((a, x) => a + x.p, 0n))}</td><td className="num">{verMonto(lineas.reduce((a, x) => a + x.r, 0n))}</td>
            <td className="num">{verMonto(lineas.reduce((a, x) => a + x.p - x.r, 0n))}</td><td />
          </tr>
        </tbody>
      </table>
    </div>
  );
  const registrar = (
    <Registrar
      key={`${sp.registrar ?? ""}-${sp.pendiente ?? ""}-${sp.monto ?? ""}-${sp.fecha ?? ""}`}
      inicial={{ que: sp.registrar, monto: sp.monto?.slice(0, 20), fecha: /^\d{4}-\d{2}-\d{2}$/.test(sp.fecha ?? "") ? sp.fecha : undefined, banco: filtro.bancoId ?? undefined, pendiente: sp.pendiente && esUuid(sp.pendiente) ? sp.pendiente : undefined, nombre: sp.nombre?.slice(0, 200), categoria: sp.categoria?.slice(0, 80) }}
      datos={{
        categorias: categorias.map((c) => ({ nombre: c.nombre, cuentaId: c.cuentaId, fiscal: !!c.cuentaId && fiscales.has(c.cuentaId) })),
        gastos: d.opciones.gastos, efectivo: d.opciones.efectivo, socias: d.opciones.socias, suplidores: d.cuentas.suplidores,
        deudas: deudas.filter((x) => x.deNegocio).map((x) => ({ id: x.id, acreedor: x.acreedor, cuota: verMonto(x.pagoMensual), saldo: verMonto(x.saldo) })),
        ingresos: d.partidasIngreso.map((x) => ({ id: x.id, nombre: x.nombre })), metas: d.metas.filter((x) => x.activa).map((x) => ({ id: x.id, nombre: x.nombre })),
        personales: CATEGORIAS_PERSONALES, tiposGasto: Object.entries(TIPOS_GASTO), frecuencias: Object.entries(FRECUENCIAS),
        hoy, banco: bancoSugerido, cuentaAhorro: cuentaDeAhorro(d.opciones.efectivo), subir, hayNcf: true,
      }}
      acciones={{
        gasto: anotarGastoAccion.bind(null, fid), factura: registrarFacturaAccion.bind(null, fid), porPagar: registrarPorPagarAccion.bind(null, fid),
        deuda: registrarDeudaAccion.bind(null, fid), personal: registrarPersonalAccion.bind(null, fid), ahorro: anotarAhorroAccion.bind(null, fid),
        traspaso: registrarTraspasoAccion.bind(null, fid), ingreso: anotarIngresoAccion.bind(null, fid),
      }}
    />
  );

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Presupuesto", href: base }, { texto: VISTAS.find(([k]) => k === ver)![1] }]}
      titulo={VISTAS.find(([k]) => k === ver)![1]}
      descripcion="Aquí se maneja la oficina: lo que entra, lo que hay que pagar y lo que se gasta, mes por mes. Es el mismo registro de la contabilidad: cada pago cae en su cuenta y mueve su banco. Lo cobrado de las facturas entra solo; solo lo cobrado cuenta como ingreso."
      acciones={registrar}
    >
      <nav className="ui-pastillas" aria-label="Mes" style={{ marginBottom: 14, alignItems: "center" }}>
        <Link className="ui-pastilla" href={enlace(a0, m0)} aria-label="Mes anterior">←</Link>
        <strong style={{ minWidth: 150, textAlign: "center" }}>{MESES[mes - 1]} {anio}</strong>
        <Link className="ui-pastilla" href={enlace(a1, m1)} aria-label="Mes siguiente">→</Link>
      </nav>
      {numeroDe(sp.pago) && <p className="ui-nota ok" role="status">Pagado: quedó el pago n.º {sp.pago}, con su asiento.</p>}
      {numeroDe(sp.salida) && <p className="ui-nota ok" role="status">Pagado: quedó la salida n.º {sp.salida}, con su asiento.</p>}

      {ver === "resumen" && (
        <>
          <Cifras>
            <Cifra etiqueta="Ingresos cobrados" valor={verMonto(totalIng)} nota={`${nombreMes} ${anio}`} />
            <Cifra etiqueta="Gastos de oficina" valor={verMonto(realOficina)} nota={`presupuestado ${verMonto(presOficina)}`} tono={presOficina > 0n && realOficina > presOficina ? "peligro" : "neutro"} />
            <Cifra etiqueta="Disponible" valor={verMonto(disponible)} nota="después de gastos, ahorro y deudas" tono={disponible < 0n ? "peligro" : "neutro"} />
            <Cifra etiqueta="Por pagar (hoy)" valor={verMonto(porPagar)} nota={vencido > 0n ? `vencido ${verMonto(vencido)}` : undefined} tono={vencido > 0n ? "peligro" : "neutro"} href={`${base}?ver=por-pagar&${vista}`} />
            <Cifra etiqueta="Por cobrar (hoy)" valor={verMonto(porCobrar)} href="#por-cobrar" />
          </Cifras>
          <div className="ui-pila">
        <Panel id="resultado" titulo={`Resultado de ${nombreMes} por lo cobrado: ${netoOficina < 0n ? "se perdió" : "se ganó"}`} total={`RD$ ${verMonto(netoOficina)}`}
          acciones={<Link className="ui-boton chico" href={`${e}/estados`}>Ver los estados financieros</Link>}>
          <Cifras>
            <Cifra etiqueta="Por lo cobrado" valor={verMonto(netoOficina)} nota="lo que entró menos los gastos de oficina" tono={netoOficina < 0n ? "peligro" : "ok"} />
            <Cifra etiqueta="Por lo facturado" valor={verMonto(neta)} nota="según la contabilidad" tono={neta < 0n ? "peligro" : "neutro"} />
          </Cifras>
          <p className="sub">«Por lo cobrado» es el dinero que de verdad entró. «Por lo facturado» cuenta lo facturado y lo gastado aunque todavía no se haya cobrado o pagado; es el detalle de abajo.</p>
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

            <Panel titulo={`Gastos por categoría · ${nombreMes}`} total={`RD$ ${verMonto(realOficina)} de ${verMonto(presOficina)}`}>
              {barras.length === 0 && <p className="sub" style={{ margin: 0 }}>Todavía no hay gastos ni montos en este mes. Escríbelos en <Link href={`${base}?ver=presupuesto&${vista}#montos`}>Presupuesto</Link>.</p>}
              {barras.map((x) => {
                const est = estadoPartida(x.p, x.r);
                const ancho = x.p > 0n ? Math.min(100, Number((x.r * 100n) / x.p)) : 100;
                return (
                  <div key={x.nombre} className={`barra-gasto ${est === "Excedido" || est === "Sin presupuesto" ? "peligro" : est === "Cerca del límite" ? "aviso" : ""}`}>
                    <span>{x.nombre}</span>
                    <span className="riel" role="img" aria-label={est}><span style={{ width: `${x.r > 0n ? Math.max(ancho, 2) : 0}%` }} /></span>
                    <span className="num">{verMonto(x.r)} <span className="sub">de {verMonto(x.p)}</span></span>
                  </div>
                );
              })}
            </Panel>
            <Panel titulo="Próximos pagos (7 días)" total={`RD$ ${verMonto(proximos.reduce((a, x) => a + x.monto, 0n))}`} acciones={<Link className="ui-boton chico" href={`${base}?ver=por-pagar&${vista}`}>Ver todo lo por pagar</Link>}>
              {proximos.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay pagos en los próximos 7 días.</p> : (
                <div className="ui-tabla"><table>
                  <thead><tr><th>Vence</th><th>Qué</th><th className="num">RD$</th></tr></thead>
                  <tbody>{proximos.map((x, i) => <tr key={i}><td>{verFecha(x.fecha)} {x.fecha < hoy && <Chip tono="peligro">Vencido</Chip>}</td><td>{x.que}</td><td className="num">{verMonto(x.monto)}</td></tr>)}</tbody>
                </table></div>
              )}
            </Panel>
        <Panel titulo={`Resumen de ${nombreMes} ${anio}`} total={`RD$ ${verMonto(totalIng)} cobrado`}>
          <div className="ui-tabla">
            <table>
              <tbody>
                {(Object.keys(GRUPOS_INGRESO) as GrupoIngreso[]).map((g) => <tr key={g}><td>Ingresos · {GRUPOS_INGRESO[g]}</td><td className="num">{verMonto(ing[g])}</td></tr>)}
                {d.otrosIngresos.map((x) => <tr key={`i-${x.nombre}`}><td className="sub" style={{ paddingLeft: 28 }}>De los otros ingresos: {x.nombre}</td><td className="num sub">{verMonto(x.monto)}</td></tr>)}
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
        <Panel titulo="Cuánto necesitas cubrir este mes" total={`RD$ ${verMonto(presOficina + presDeuda + presAhorro)}`}>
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
        <Panel id="por-cobrar" titulo="Por cobrar" total={`RD$ ${verMonto(porCobrar)}`} acciones={<>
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
        <Panel titulo="Ingresos del mes por cliente" total={`RD$ ${verMonto(totalIng)}`}>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Grupo</th><th className="num">Cobrado (RD$)</th></tr></thead>
              <tbody>
                {d.clientes.map((c, i) => <tr key={i}><td>{c.cliente}</td><td>{GRUPOS_INGRESO[c.grupo]}</td><td className="num">{verMonto(c.cobrado)}</td></tr>)}
                {d.clientes.length === 0 && <tr><td colSpan={3} className="sub">No se cobró ninguna factura este mes.</td></tr>}
                {(() => {
                  // Lo que no viene de una factura cobrada, para que el total sea el mismo de «Ingresos cobrados».
                  const deFacturas = d.clientes.reduce((a, c) => a + c.cobrado, 0n);
                  const otrosDinero = totalIng - deFacturas - ing.anticipos;
                  return (
                    <>
                      {ing.anticipos !== 0n && <tr><td colSpan={2}>Anticipos recibidos (todavía sin aplicar a una factura)</td><td className="num">{verMonto(ing.anticipos)}</td></tr>}
                      {otrosDinero !== 0n && <tr><td colSpan={2}>Otros ingresos sin factura (banco, asientos e ingresos anotados)</td><td className="num">{verMonto(otrosDinero)}</td></tr>}
                      <tr style={{ fontWeight: 700 }}><td colSpan={2}>Total: lo mismo que «Ingresos cobrados»</td><td className="num">{verMonto(totalIng)}</td></tr>
                    </>
                  );
                })()}
              </tbody>
            </table>
          </div>
        </Panel>
          </div>
        </>
      )}

      {ver === "presupuesto" && (
        <div className="ui-pila">
          <Cifras>
            <Cifra etiqueta="Ingresos esperados" valor={verMonto(presIngresos)} nota={`cobrado ${verMonto(totalIng)}`} tono="ok" />
            <Cifra etiqueta="Gastos presupuestados" valor={verMonto(presOficina)} nota={`gastado ${verMonto(realOficina)}`} tono={realOficina > presOficina && presOficina > 0n ? "peligro" : "neutro"} />
            <Cifra etiqueta="Deudas del mes" valor={verMonto(presDeuda)} nota={`pagado ${verMonto(real.deuda)}`} />
            <Cifra etiqueta="Ahorro planificado" valor={verMonto(presAhorro)} nota={`ahorrado ${verMonto(real.ahorro)}`} />
            <Cifra etiqueta="Queda libre" valor={verMonto(libre)} nota="ingresos − gastos − deudas − ahorro" tono={libre < 0n ? "peligro" : "neutro"} />
          </Cifras>
          <div className="fila" style={{ alignItems: "center" }}>
            <a className="ui-boton primario" href="#agregar">+ Agregar línea</a>
            <a className="ui-boton" href="#montos">Escribir los montos</a>
            <Formulario accion={copiarMesAccion.bind(null, fid, anio, mes)} boton="Copiar del mes anterior" className="fila boton-chico"><></></Formulario>
          </div>
          <Panel titulo="Ingresos">{tablaLineas("Ingreso", lineasIngreso, true)}</Panel>
          <Panel titulo="Gastos por tipo de gasto">
            {tablaLineas("Tipo de gasto", lineasGasto.map((x) => ({ ...x, clase: claseDe(x.nombre), sePaga: sePaga(x.nombre) })), false)}
            {sinCuenta > 0 && <p className="sub">{sinCuenta === 1 ? "Hay 1 tipo de gasto" : `Hay ${sinCuenta} tipos de gasto`} sin cuenta: <Link href={`${configurar}#gastos`}>{sinCuenta === 1 ? "créasela" : "créaselas"}</Link> para que sus pagos caigan solos.</p>}
            <p className="sub">«Real» es el dinero que de verdad salió. A un proveedor con retención le cuenta lo que se le entregó; la retención cuenta al pagarla a la DGII.</p>
          </Panel>
          <Panel titulo="Deudas y cuotas del mes">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Deuda</th><th>Próxima cuota</th><th className="num">Presupuestado</th></tr></thead>
                <tbody>
                  {cuotasDelMes.map(({ x, monto }) => <tr key={x.id}><td>{x.acreedor}</td><td>{x.cuota ? verFecha(x.cuota.fecha) : "Saldada"}</td><td className="num">{verMonto(monto)}</td></tr>)}
                  {cuotasDelMes.length === 0 && <tr><td colSpan={3} className="sub">No hay cuotas este mes. Las deudas se registran en <Link href={`${base}?ver=por-pagar&${vista}#deudas`}>Por pagar</Link>.</td></tr>}
                  <tr style={{ fontWeight: 700 }}><td colSpan={2}>Total del mes · pagado {verMonto(real.deuda)}</td><td className="num">{verMonto(presDeuda)}</td></tr>
                </tbody>
              </table>
            </div>
          </Panel>
          <Panel titulo="Ahorro">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Meta</th><th className="num">Apartar en el mes</th></tr></thead>
                <tbody>
                  {metasDelMes.map((m) => <tr key={m.id}><td>{m.nombre}</td><td className="num">{verMonto(alMes(m.aportePlan, m.frecuencia))}</td></tr>)}
                  {metasDelMes.length === 0 && <tr><td colSpan={2} className="sub">Ninguna meta tiene monto para apartar. Se crean en <Link href={`${base}?ver=ahorro&${vista}#metas`}>Ahorro y metas</Link>.</td></tr>}
                  <tr style={{ fontWeight: 700 }}><td>Total del mes · ahorrado {verMonto(real.ahorro)}</td><td className="num">{verMonto(presAhorro)}</td></tr>
                </tbody>
              </table>
            </div>
          </Panel>
          <p className="ui-nota" style={{ margin: 0 }}>
            Ingresos {verMonto(presIngresos)} − Gastos {verMonto(presOficina)} − Deudas {verMonto(presDeuda)} − Ahorro {verMonto(presAhorro)} = <strong>Queda libre RD$ {verMonto(libre)}</strong>
          </p>
          <Panel id="agregar" titulo="+ Agregar línea" total="Ingreso o gasto">
            <p>Un gasto nuevo es un <Link href={`${configurar}#gastos`}>tipo de gasto</Link>; si se paga igual todos los meses, ponlo en <a href="#plan">Gastos fijos</a>.</p>
            <h3>Ingresos propios (además de lo que se factura)</h3>
            <Partidas fid={fid} tipo="ingreso" partidas={d.todosIngreso} cuentas={d.cuentasIngreso} ejemplo="Ej.: Talleres y actividades" />
          </Panel>
          <PanelMontos fid={fid} anio={anio} mes={mes} gastos={categorias} plan={d.comprometido} escritos={d.escritos}
            ingresos={[...grupos.map((g) => ({ nombre: g.nombre, sugerido: g.nombre === GRUPOS_INGRESO.igualas ? d.esperado.facturado : undefined })), ...d.partidasIngreso.map((x) => ({ nombre: x.nombre }))]} />
          <PanelPlan fid={fid} gastos={categorias} suplidores={d.cuentas.suplidores} bancos={d.opciones.efectivo} fijos={d.plan} />
          <Panel titulo="Fijo, variable, anual y esporádico" total={`RD$ ${verMonto(presOficina)}`}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Clase de gasto</th><th className="num">Presupuestado (RD$)</th><th className="num">Real (RD$)</th><th className="num">Diferencia</th></tr></thead>
                <tbody>
                  {(Object.keys(CLASES) as Clase[]).map((k) => {
                    const deEsta = categorias.filter((c) => c.clase === k);
                    const p = deEsta.reduce((a, c) => a + presup("oficina", c.nombre), 0n), r = deEsta.reduce((a, c) => a + deCategoria(real.oficina, c.nombre), 0n);
                    return <tr key={k}><td>{CLASES[k]}</td><td className="num">{verMonto(p)}</td><td className="num">{verMonto(r)}</td><td className="num">{verMonto(r - p)}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        <Panel id="regla" titulo="Nada se paga fuera del presupuesto" total={d.regla ? "Encendida" : "Apagada"}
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
        <Panel titulo={`Mes por mes · ${anio}`} total={`${conDatos.length} ${conDatos.length === 1 ? "mes" : "meses"} con movimientos`}>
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
        </div>
      )}

      {ver === "por-pagar" && (
        <div className="ui-pila">
          <p className="sub" style={{ margin: 0 }}>
            También: <Link href={`${e}/compras`}>facturas de compra</Link>, <Link href={`${e}/pagos`}>pagos hechos</Link> (y pagar con retenciones o en dólares), <Link href={`${e}/cxp`}>cuentas por pagar por antigüedad</Link> y <Link href={`${base}?ver=presupuesto&${vista}#plan`}>gastos fijos</Link>.
          </p>
        <Panel id="por-pagar" titulo="Por pagar" total={`RD$ ${verMonto(porPagar)}`} abierto acciones={<Link className="ui-boton chico" href={`${e}/compras/nueva`}>+ Registrar la factura de un suplidor</Link>}>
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
        <Panel titulo="Deudas del negocio" total={`RD$ ${verMonto(deudas.reduce((a, x) => a + x.saldo, 0n))}`} acciones={<a className="ui-boton chico" href="#deudas">Crear o cambiar</a>}>
          <p className="sub">
            Lo que Empire debe con un acuerdo de pago: a un banco, un suplidor o una persona. Con la fecha de la próxima cuota, cada una sale en
            «Por pagar» y en las alertas. De cada pago, el capital baja la deuda y los intereses son gasto. Una factura ya registrada en Compras no
            se carga aquí: ya sale en «Por pagar». Al cargarla puedes hacer su asiento; las que queden sin él salen en <Link href={`/firma/${fid}/empire/reportes#revision`}>Reportes de contabilidad</Link>.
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
        <PanelDeudas fid={fid} hoy={hoy} deudas={deudas} cuentas={d.cuentas} contra={d.contra} />
        </div>
      )}

      {ver === "movimientos" && (
        <div className="ui-pila">
          <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
            <input type="hidden" name="ver" value="movimientos" /><input type="hidden" name="anio" value={anio} /><input type="hidden" name="mes" value={mes} />
            <label>Tipo<select name="tipo" defaultValue={filtro.tipo ?? ""}><option value="">Todos</option>{Object.entries(TIPOS_MOVIMIENTO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Banco o caja<select name="banco" defaultValue={filtro.bancoId ?? ""}><option value="">Todos</option>{opcionesBanco}</select></label>
            <label>Categoría<select name="categoria" defaultValue={filtro.categoria ?? ""}><option value="">Todas</option>{categorias.map((c) => <option key={c.id} value={c.nombre}>{c.nombre}</option>)}</select></label>
            <button className="ui-boton">Ver</button>
          </form>
          <p className="sub" style={{ margin: 0 }}>
            Todo lo que entró y salió de los bancos y la caja. Para anular o corregir: <Link href={`${e}/salidas`}>salidas</Link>, <Link href={`${e}/pagos`}>pagos a suplidores</Link>, <Link href={`${e}/compras`}>facturas de compra</Link> y <Link href={`${e}/cobros`}>cobros</Link>.
          </p>
          {d.movimientos.length === 0 ? <p className="ui-nota">No hay movimientos con ese filtro en {nombreMes}.</p> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Fecha</th><th>Qué fue</th><th>Banco o caja</th><th className="num">Entró</th><th className="num">Salió</th><th>Asiento</th></tr></thead>
              <tbody>{d.movimientos.map((m) => (
                <tr key={`${m.asientoId}-${m.bancoId}`}>
                  <td>{verFecha(m.fecha)}</td>
                  <td>{m.concepto}<div className="sub" style={{ margin: 0 }}>{TIPOS_MOVIMIENTO[m.tipo] ?? m.tipo}{m.categoria && ` · ${m.categoria}`} {m.ncf && <Chip tono="info">NCF {m.ncf}</Chip>}</div></td>
                  <td>{m.banco}</td>
                  <td className="num">{m.monto > 0n ? verMonto(m.monto) : ""}</td><td className="num">{m.monto < 0n ? verMonto(-m.monto) : ""}</td>
                  <td><Link href={`${e}/asientos/${m.asientoId}`}>{m.numero}</Link></td>
                </tr>
              ))}</tbody>
            </table></div>
          )}
        </div>
      )}

      {ver === "ahorro" && (
        <div className="ui-pila">
        <Panel abierto titulo="Metas de ahorro" total={d.metas.filter((m) => m.activa).length} acciones={<a className="ui-boton chico" href="#metas">Crear o cambiar</a>}>
          <p className="sub">Cada aporte se registra con «+ Registrar › Ahorro o traspaso», eligiendo la meta. El acumulado cuenta todo lo aportado, de cualquier año: los saldos pasan solos al año siguiente.</p>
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
                {d.metas.every((m) => !m.activa) && <tr><td colSpan={8} className="sub">Todavía no hay metas. Créala en «Crear o cambiar una meta».</td></tr>}
                {d.metas.some((m) => m.activa) && <tr style={{ fontWeight: 700 }}><td colSpan={6}>Total de aportes mensuales necesarios</td><td className="num">{verMonto(d.metas.reduce((a, m) => a + m.aporte, 0n))}</td><td /></tr>}
              </tbody>
            </table>
          </div>
        </Panel>
        <PanelMetas fid={fid} metas={d.metas.filter((m) => m.activa)} ahorro={d.cuentas.ahorro} tipos={d.tiposMeta} />
        <Panel abierto titulo="La aplicación · el 10 %" total={`RD$ ${verMonto(d.ingresos[mes - 1].cargo_app)} cobrado`} acciones={<Link className="ui-boton chico" href={`/firma/${fid}/empire/cargo-aplicacion`}>Pasar el 10 % a su cuenta</Link>}>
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
        <Panel id="bancos" titulo={`Bancos · fin de ${nombreMes}`} total={`${d.bancos.length} ${d.bancos.length === 1 ? "cuenta" : "cuentas"}`} acciones={<Link className="ui-boton chico" href={`${e}/bancos`}>Agregar o importar cuentas de banco</Link>}>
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
        </div>
      )}
    </Pagina>
  );
}
