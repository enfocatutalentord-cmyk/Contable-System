import Link from "next/link";
import { Cifra, Cifras, Panel, Vacio } from "@/app/ui/componentes";
import { Barras } from "@/app/ui/graficas";
import { verTiempo } from "@/lib/bitacora";
import { clientesDeFirma } from "@/lib/firma";
import { verMonto } from "@/lib/montos";
import { aConsulta, lasPrimeras, nombreTipoCliente, type Consulta } from "@/lib/negocio";
import { ingresosConRentabilidad } from "@/lib/negocio-reportes";
import { comparado, entrarAlNegocio, MarcoNegocio, rd, SinEmpresa } from "../comun";

export const metadata = { title: "Ingresos · Empire Tax & Legal" };

export default async function Ingresos({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, filtro, hoy, usuario } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const r = await ingresosConRentabilidad({ firmaId: fid, propiaId: propia, periodo, filtro, empresas: await clientesDeFirma(fid, usuario.id, true, true) });
  const deCliente = (id: string) => `/firma/${fid}/negocio/ingresos?${aConsulta(periodo, { clienteId: id, tipoCliente: null })}`;
  const pagaron = r.clientes.filter((c) => c.cobrado > 0n).length;
  const filas = r.clientes.map((c) => {
    const t = c.empresaId ? r.rentabilidad.get(c.empresaId) : undefined;
    const costo = t?.costo ?? null;
    return { ...c, minutos: t?.minutos ?? 0, costo, ganancia: costo === null ? null : c.cobrado - costo };
  });
  const costoTotal = filas.reduce((s, f) => s + (f.costo ?? 0n), 0n);
  const cobradoDeClientes = filas.reduce((s, f) => s + f.cobrado, 0n);

  return (
    <MarcoNegocio fid={fid} actual="ingresos" periodo={periodo} filtro={filtro} hoy={hoy} opciones={r.opciones}
      descripcion="Cuánto se cobró, de quién y por qué servicio, y lo que deja cada cliente.">
      <Cifras>
        <Cifra etiqueta="Cobrado" valor={rd(r.total)} nota={comparado(r.total, r.antes.map((a) => ({ texto: a.texto, monto: a.total })))} />
        <Cifra etiqueta="Clientes que pagaron" valor={pagaron} nota={`De ${r.clientes.length} ${r.clientes.length === 1 ? "cliente" : "clientes"}`} />
        <Cifra etiqueta="Costo del tiempo" valor={r.hayCostoHora ? rd(costoTotal) : "—"} href={`/firma/${fid}/rentabilidad`}
          nota={r.hayCostoHora ? "Gastos del Presupuesto repartidos por tiempo" : "Faltan gastos o tiempos en el período"} />
        <Cifra etiqueta="Ganancia de los clientes" valor={r.hayCostoHora ? rd(cobradoDeClientes - costoTotal) : "—"}
          nota="Lo cobrado a clientes menos el costo del tiempo" tono={r.hayCostoHora && cobradoDeClientes - costoTotal < 0n ? "peligro" : "neutro"} />
      </Cifras>

      <div className="gf-rejilla">
        <Panel titulo="Por cliente">
          <Barras barras={lasPrimeras(r.porCliente, 10).map((c) => ({ ...c, href: c.clave === "resto" ? undefined : deCliente(c.clave) }))} vacio="Ningún cliente pagó en este período." />
        </Panel>
        <div className="ui-pila">
          <Panel titulo="Por tipo de cliente">
            <Barras barras={r.porTipoCliente} vacio="Ningún cliente pagó en este período." />
          </Panel>
          <Panel titulo="Por tipo de servicio">
            <Barras barras={r.porTipoServicio.filter((s) => s.monto !== 0n)} vacio="No se cobró nada en este período." />
          </Panel>
        </div>
      </div>

      <Panel titulo="Cliente por cliente" total={filas.length}>
        {filas.length === 0 ? <Vacio titulo="No hay clientes con ese filtro" texto="Quita el filtro para ver todos." /> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Tipo</th><th className="num">Cobrado</th><th className="num">Período anterior</th><th className="num">Tiempo</th><th className="num">Costo del tiempo</th><th className="num">Ganancia</th></tr></thead>
              <tbody>
                {filas.map((f) => (
                  <tr key={f.clienteId}>
                    <td><Link href={deCliente(f.clienteId)}>{f.cliente}</Link></td>
                    <td>{nombreTipoCliente(f.tipoCliente)}</td>
                    <td className="num">{verMonto(f.cobrado)}</td>
                    <td className="num">{verMonto(f.antes)}</td>
                    <td className="num">{f.minutos ? verTiempo(f.minutos) : "—"}</td>
                    <td className="num">{f.costo === null ? "—" : verMonto(f.costo)}</td>
                    <td className="num" style={f.ganancia !== null && f.ganancia < 0n ? { color: "var(--peligro)" } : undefined}>{f.ganancia === null ? "—" : verMonto(f.ganancia)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th colSpan={2}>Total de los clientes</th><th className="num">{verMonto(cobradoDeClientes)}</th><th className="num">{verMonto(filas.reduce((s, f) => s + f.antes, 0n))}</th>
                  <th /><th className="num">{r.hayCostoHora ? verMonto(costoTotal) : "—"}</th><th className="num">{r.hayCostoHora ? verMonto(cobradoDeClientes - costoTotal) : "—"}</th></tr>
              </tfoot>
            </table>
          </div>
        )}
        {r.sinCliente !== 0n && <p className="sub" style={{ margin: "10px 0 0" }}>Además entraron {rd(r.sinCliente)} sin factura (anotados en el banco o en asientos), que no son de ningún cliente.</p>}
      </Panel>

      <Panel titulo="Servicio por servicio" total={r.servicios.length}>
        {r.servicios.length === 0 ? <p className="sub" style={{ margin: 0 }}>No se cobró nada en este período.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Servicio</th><th>Tipo</th><th className="num">Cobrado</th></tr></thead>
              <tbody>{r.servicios.map((s) => <tr key={s.clave}><td>{s.nombre}</td><td>{s.tipo}</td><td className="num">{verMonto(s.monto)}</td></tr>)}</tbody>
              <tfoot><tr><th colSpan={2}>Total</th><th className="num">{verMonto(r.total)}</th></tr></tfoot>
            </table>
          </div>
        )}
      </Panel>
    </MarcoNegocio>
  );
}
