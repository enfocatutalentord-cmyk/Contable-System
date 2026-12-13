import Link from "next/link";
import { Cifra, Cifras, Panel } from "@/app/ui/componentes";
import { Barras } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { verFecha } from "@/lib/montos";
import { clientesDeLaFacturacion, type Consulta } from "@/lib/negocio";
import { reporteClientes, type ClienteListado } from "@/lib/negocio-clientes";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { entrarAlNegocio, MarcoNegocio, SinEmpresa } from "../comun";

export const metadata = { title: "Clientes · Empire Tax & Legal" };

function Lista({ titulo, clientes, vacio, fecha }: { titulo: string; clientes: ClienteListado[]; vacio: string; fecha: string }) {
  return (
    <Panel titulo={`${titulo}`} total={clientes.length}>
      {clientes.length === 0 ? <p className="sub" style={{ margin: 0 }}>{vacio}</p> : (
        <ul className="ui-partidas">
          {clientes.map((c) => (
            <li key={c.id} className="ui-partida-fija">
              <Link href={`/e/${c.id}/empresa`}>{c.nombre}</Link>
              <span className="sub">{c.tipo}{c.fecha ? ` · ${fecha} ${verFecha(c.fecha)}` : ""}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

export default async function Clientes({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, filtro, hoy, usuario } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const r = await reporteClientes({
    periodo, filtro, empresas: await clientesDeFirma(fid, usuario.id, true, true), suspendidas: await empresasSuspendidas(fid),
    facturacion: await conEmpresa(propia, async (tx) => [...await clientesDeLaFacturacion(tx)]),
  });

  return (
    <MarcoNegocio fid={fid} actual="clientes" periodo={periodo} filtro={filtro} hoy={hoy} opciones={r.opciones}
      descripcion="Cuántos clientes hay, de qué tipo, quiénes llegaron y quiénes se fueron.">
      <Cifras>
        <Cifra etiqueta="Clientes activos" valor={r.activos} nota={r.prospectos ? `Aparte, ${r.prospectos} ${r.prospectos === 1 ? "prospecto" : "prospectos"}` : "Hoy"} />
        <Cifra etiqueta="Nuevos en el período" valor={r.nuevos.length} nota={r.antes.map((a) => `${a.nuevos} en ${a.texto}`).join(" · ")} />
        <Cifra etiqueta="Pasaron a fijo" valor={r.pasaronAFijo.length} nota="En el período" />
        <Cifra etiqueta="Suspendidos" valor={r.suspendidos.length} nota="Hoy" tono={r.suspendidos.length ? "peligro" : "neutro"} />
        <Cifra etiqueta="Inactivos" valor={r.inactivos.length} nota="Hoy, incluidos los retirados" />
      </Cifras>

      <Panel titulo="Clientes activos por tipo">
        <Barras cuenta barras={r.porTipo.filter((t) => t.cuantos > 0).map((t) => ({ clave: t.clave, nombre: t.nombre, monto: BigInt(t.cuantos) }))} vacio="No hay clientes activos con ese filtro." />
      </Panel>

      <div className="gf-rejilla">
        <Lista titulo="Nuevos" clientes={r.nuevos} vacio="Nadie nuevo en este período." fecha="desde el" />
        <Lista titulo="Pasaron a fijo" clientes={r.pasaronAFijo} vacio="Nadie en este período." fecha="el" />
        <Lista titulo="Quedaron inactivos en el período" clientes={r.salieron} vacio="Nadie en este período." fecha="el" />
        <Lista titulo="Suspendidos hoy" clientes={r.suspendidos} vacio="Nadie está suspendido." fecha="desde el" />
      </div>

      <Lista titulo="Inactivos hoy" clientes={r.inactivos} vacio="No hay clientes inactivos." fecha="desde el" />
      <p className="sub">«Nuevos» cuenta desde el inicio del contrato o, si no se escribió, desde el día en que se cargó al sistema. Cuándo pasó a fijo o quedó inactivo sale del historial de cambios.</p>
    </MarcoNegocio>
  );
}
