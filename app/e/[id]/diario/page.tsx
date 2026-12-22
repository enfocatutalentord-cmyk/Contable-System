import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { libroDiario } from "@/lib/libros";
import { verFecha, verMonto } from "@/lib/montos";
import { CamposPeriodo, leerPeriodo } from "../periodo";

export const metadata = { title: "Libro diario · Empire Tax & Legal" };

export default async function Diario({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ desde?: string; hasta?: string }>;
}) {
  const { id } = await params;
  const { empresa } = await accesoEmpresa(id);
  const { desde, hasta } = leerPeriodo(await searchParams);
  const lineas = await conEmpresa(id, (tx) => libroDiario(tx, desde, hasta));
  const totalDebe = lineas.reduce((s, l) => s + Number(l.debe), 0);
  const totalHaber = lineas.reduce((s, l) => s + Number(l.haber), 0);

  const asientos = new Set(lineas.map((l) => l.numero)).size;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Libro diario" }]}
      titulo="Libro diario"
      aLaVista
      descripcion={`${empresa.nombre} · del ${verFecha(desde)} al ${verFecha(hasta)}`}
      acciones={<Descargar href={`/e/${id}/exportar/diario?desde=${desde}&hasta=${hasta}`} />}
    >
      <Cifras>
        <Cifra etiqueta="Asientos" valor={asientos} />
        <Cifra etiqueta="Total debe" valor={`RD$ ${verMonto(totalDebe)}`} />
        <Cifra etiqueta="Total haber" valor={`RD$ ${verMonto(totalHaber)}`} />
      </Cifras>
      <form className="ui-filtros" aria-label="Período">
        <CamposPeriodo desde={desde} hasta={hasta} />
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
      </form>
      {lineas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="No hay asientos en este período" texto="Prueba con otras fechas." /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Fecha</th><th>N.º</th><th>Cuenta</th><th>Concepto / descripción</th><th className="num">Debe</th><th className="num">Haber</th></tr></thead>
            <tbody>
              {lineas.map((l, i) => {
                const primera = i === 0 || lineas[i - 1].numero !== l.numero;
                return (
                  <tr key={i}>
                    <td>{primera && verFecha(l.fecha)}</td>
                    <td>{primera && <Link href={`/e/${id}/asientos/${l.asiento_id}`}><strong>{l.numero}</strong></Link>}</td>
                    <td>{l.codigo} · {l.cuenta}</td>
                    <td>{primera ? l.concepto : ""}{l.descripcion && <div className="sub" style={{ margin: 0 }}>{l.descripcion}</div>}</td>
                    <td className="num">{verMonto(l.debe, true)}</td>
                    <td className="num">{verMonto(l.haber, true)}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot><tr><td colSpan={4}><strong>Totales</strong></td><td className="num"><strong>{verMonto(totalDebe)}</strong></td><td className="num"><strong>{verMonto(totalHaber)}</strong></td></tr></tfoot>
          </table>
        </div>
      )}
    </Pagina>
  );
}
