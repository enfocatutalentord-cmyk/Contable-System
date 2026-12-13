import Link from "next/link";
import { notFound } from "next/navigation";
import { Cifra, Cifras, Panel } from "@/app/ui/componentes";
import { Barras } from "@/app/ui/graficas";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { aConsulta, clientesDeLaFacturacion, type Consulta } from "@/lib/negocio";
import { esReporteEquipo, reporteEquipo, REPORTES_EQUIPO } from "@/lib/negocio-equipo";
import { entrarAlNegocio, MarcoNegocio, SinEmpresa } from "../comun";

type Props = { params: Promise<{ fid: string; equipo: string }>; searchParams: Promise<Consulta> };

export async function generateMetadata({ params }: Props) {
  const { equipo } = await params;
  return { title: `${esReporteEquipo(equipo) ? REPORTES_EQUIPO[equipo].titulo : "Reportes"} · Empire Tax & Legal` };
}

// Los reportes del trabajo del equipo (entrega 9c): todos se dibujan igual.
export default async function Equipo({ params, searchParams }: Props) {
  const { fid, equipo } = await params;
  if (!esReporteEquipo(equipo)) notFound();
  const { propia, periodo, filtro, hoy, usuario } = await entrarAlNegocio(fid, await searchParams);
  if (!propia) return <SinEmpresa fid={fid} />;
  const facturacion = await conEmpresa(propia, async (tx) => [...await clientesDeLaFacturacion(tx)]);
  const v = await reporteEquipo(equipo, { firmaId: fid, propiaId: propia, periodo, filtro, hoy, facturacion, empresas: await clientesDeFirma(fid, usuario.id, true, true) });
  const barras = v.barras.filter((b) => b.datos.length);

  return (
    <MarcoNegocio fid={fid} actual={equipo} periodo={periodo} filtro={filtro} hoy={hoy} opciones={facturacion} descripcion={REPORTES_EQUIPO[equipo].descripcion}>
      <Cifras>{v.cifras.map((c) => <Cifra key={c.etiqueta} etiqueta={c.etiqueta} valor={c.valor} nota={c.nota} tono={c.tono ?? "neutro"} />)}</Cifras>

      {barras.length > 0 && (
        <div className="gf-rejilla">
          {barras.map((b) => (
            <Panel key={b.titulo} titulo={b.titulo}>
              <Barras cuenta barras={b.datos.slice(0, 10).map((x) => ({ clave: x.nombre, nombre: x.nombre, monto: BigInt(x.n) }))} />
            </Panel>
          ))}
        </div>
      )}

      {v.tablas.map((t) => (
        <Panel key={t.titulo} titulo={t.titulo} total={t.filas.length}>
          {t.filas.length === 0 ? <p className="sub" style={{ margin: 0 }}>{t.vacio}</p> : (
            <div className="ui-tabla">
              <table>
                <thead><tr>{t.columnas.map((c, i) => <th key={c} className={typeof t.filas[0][i] === "number" ? "num" : undefined}>{c}</th>)}</tr></thead>
                <tbody>
                  {t.filas.map((f, n) => (
                    <tr key={n}>
                      {f.map((celda, i) => {
                        const cliente = i === 0 ? t.clientes?.[n] : null;
                        return (
                          <td key={i} className={typeof celda === "number" ? "num" : undefined}>
                            {cliente ? <Link href={`/firma/${fid}/negocio/${equipo}?${aConsulta(periodo, { clienteId: cliente, tipoCliente: null })}`}>{celda}</Link> : celda}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      ))}
      {v.nota && <p className="sub">{v.nota}</p>}
    </MarcoNegocio>
  );
}
