import { Cifra, Cifras, Panel } from "@/app/ui/componentes";
import { Barras } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { verMonto } from "@/lib/montos";
import type { Consulta } from "@/lib/negocio";
import { reporteOrigen, SIN_VIA } from "@/lib/negocio-clientes";
import { entrarAlNegocio, MarcoNegocio, rd, SinEmpresa } from "../comun";

export const metadata = { title: "Cómo llegan los clientes · Empire Tax & Legal" };

export default async function Origen({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Consulta> }) {
  const { fid } = await params;
  const { propia, periodo, filtro, hoy, usuario } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const empresas = await clientesDeFirma(fid, usuario.id, true, true);
  const r = await conEmpresa(propia, (tx) => reporteOrigen(tx, periodo, filtro, empresas));
  const anotadas = r.vias.filter((v) => v.clave !== SIN_VIA);
  const sinAnotar = r.vias.find((v) => v.clave === SIN_VIA)?.clientes ?? 0;
  const mejor = [...anotadas].sort((a, b) => (a.facturado === b.facturado ? 0 : a.facturado > b.facturado ? -1 : 1))[0];

  return (
    <MarcoNegocio fid={fid} actual="origen" periodo={periodo} filtro={filtro} hoy={hoy} opciones={r.opciones}
      descripcion="Por dónde llegan los clientes, quién los refiere y cuánto factura cada vía.">
      <Cifras>
        <Cifra etiqueta="Clientes" valor={r.clientes} nota="Sin contar prospectos" />
        <Cifra etiqueta="Vía con más clientes" valor={anotadas[0]?.nombre ?? "—"} nota={anotadas[0] ? `${anotadas[0].clientes} de ${r.clientes}` : "Todavía no se ha anotado"} />
        <Cifra etiqueta="Vía que más factura" valor={mejor && mejor.facturado > 0n ? mejor.nombre : "—"} nota={mejor && mejor.facturado > 0n ? `${rd(mejor.facturado)} en el período` : "Nada facturado en el período"} />
        <Cifra etiqueta="Sin anotar cómo llegó" valor={sinAnotar} nota="Se completa en la ficha del cliente" tono={sinAnotar ? "aviso" : "neutro"} />
      </Cifras>

      <div className="gf-rejilla">
        <Panel titulo="Clientes por vía">
          <Barras cuenta barras={r.vias.map((v) => ({ clave: v.clave, nombre: v.nombre, monto: BigInt(v.clientes) }))} vacio="No hay clientes con ese filtro." />
        </Panel>
        <Panel titulo="Facturado en el período por vía">
          <Barras barras={r.vias.filter((v) => v.facturado > 0n).map((v) => ({ clave: v.clave, nombre: v.nombre, monto: v.facturado }))} vacio="No se facturó a clientes en este período." />
        </Panel>
      </div>

      <Panel titulo="Los números por vía" total={r.vias.length}>
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Vía</th><th className="num">Clientes</th><th className="num">Nuevos en el período</th><th className="num">Facturado en el período</th></tr></thead>
            <tbody>{r.vias.map((v) => <tr key={v.clave}><td>{v.nombre}</td><td className="num">{v.clientes}</td><td className="num">{v.nuevos}</td><td className="num">{verMonto(v.facturado)}</td></tr>)}</tbody>
          </table>
        </div>
      </Panel>

      <Panel titulo="Quién ha referido más" total={r.referidores.length}>
        {r.referidores.length === 0 ? <p className="sub" style={{ margin: 0 }}>Todavía no hay clientes referidos con el nombre de quien los refirió.</p> : (
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Quién refirió</th><th className="num">Clientes</th><th>Cuáles</th><th className="num">Facturado en el período</th></tr></thead>
              <tbody>{r.referidores.map((x) => <tr key={x.nombre}><td>{x.nombre}</td><td className="num">{x.clientes.length}</td><td>{x.clientes.join(", ")}</td><td className="num">{verMonto(x.facturado)}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Panel>
    </MarcoNegocio>
  );
}
