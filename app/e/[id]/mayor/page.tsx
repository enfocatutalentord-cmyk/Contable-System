import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoEmpresa } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { libroMayor } from "@/lib/libros";
import { verFecha, verMonto } from "@/lib/montos";
import { CamposPeriodo, leerPeriodo } from "../periodo";

export const metadata = { title: "Libro mayor · Empire Tax & Legal" };

export default async function Mayor({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ desde?: string; hasta?: string; cuenta?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa } = await accesoEmpresa(id);
  const { desde, hasta } = leerPeriodo(sp);
  const { cuentas, mayor } = await conEmpresa(id, async (tx) => {
    const cuentas = await listarCuentas(tx);
    const elegida = cuentas.find((c) => c.id === sp.cuenta);
    return { cuentas, mayor: elegida ? await libroMayor(tx, elegida.id, desde, hasta) : null };
  });

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Libro mayor" }]}
      titulo="Libro mayor"
      descripcion={`${empresa.nombre} · del ${verFecha(desde)} al ${verFecha(hasta)}. Si eliges una cuenta de grupo, junta todas sus subcuentas.`}
      acciones={mayor ? <Descargar href={`/e/${id}/exportar/mayor?cuenta=${mayor.cuenta.id}&desde=${desde}&hasta=${hasta}`} /> : undefined}
    >
      <form className="ui-filtros" aria-label="Cuenta y período">
        <label style={{ flex: "1 1 280px" }}>Cuenta
          <select name="cuenta" defaultValue={sp.cuenta ?? ""} required>
            <option value="" disabled>Elige…</option>
            {cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
          </select>
        </label>
        <CamposPeriodo desde={desde} hasta={hasta} />
        <button className="ui-boton primario"><Icono nombre="buscar" />Ver</button>
      </form>
      {!mayor ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="Elige una cuenta" texto="Verás sus movimientos del período con el saldo corrido." /></div>
      ) : (
        <>
          <Cifras>
            <Cifra etiqueta="Saldo inicial" valor={verMonto(mayor.inicial)} />
            <Cifra etiqueta="Debe" valor={verMonto(mayor.cuenta.debe)} />
            <Cifra etiqueta="Haber" valor={verMonto(mayor.cuenta.haber)} />
            <Cifra etiqueta="Saldo final" valor={verMonto(mayor.final)} tono="ok" />
          </Cifras>
          <Panel titulo={`${mayor.cuenta.codigo} · ${mayor.cuenta.nombre}`}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Fecha</th><th>N.º</th><th>Concepto</th><th className="num">Debe</th><th className="num">Haber</th><th className="num">Saldo</th></tr></thead>
                <tbody>
                  <tr className="grupo"><td>{verFecha(desde)}</td><td /><td>Saldo inicial</td><td /><td /><td className="num">{verMonto(mayor.inicial)}</td></tr>
                  {mayor.movimientos.map((m, i) => (
                    <tr key={i}>
                      <td>{verFecha(m.fecha)}</td>
                      <td><Link href={`/e/${id}/asientos/${m.asiento_id}`}><strong>{m.numero}</strong></Link></td>
                      <td>{m.concepto}{m.descripcion && <div className="sub" style={{ margin: 0 }}>{m.descripcion}</div>}</td>
                      <td className="num">{verMonto(m.debe, true)}</td>
                      <td className="num">{verMonto(m.haber, true)}</td>
                      <td className="num">{verMonto(m.saldo)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={3}><strong>Saldo final</strong></td>
                    <td className="num"><strong>{verMonto(mayor.cuenta.debe)}</strong></td>
                    <td className="num"><strong>{verMonto(mayor.cuenta.haber)}</strong></td>
                    <td className="num"><strong>{verMonto(mayor.final)}</strong></td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Panel>
        </>
      )}
    </Pagina>
  );
}
