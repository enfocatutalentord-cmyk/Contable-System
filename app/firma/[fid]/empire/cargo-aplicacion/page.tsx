import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { cuentaDeLaAplicacion, reporteDelMes } from "@/lib/cargo-aplicacion";
import { conEmpresa, db } from "@/lib/db";
import { deCentavos, hoyISO, verMonto } from "@/lib/montos";
import { cuentasParaSalida } from "@/lib/salidas";
import { cuentaParaPagar } from "@/lib/uso-banco";
import { guardarPorcentajeCargo, pasarALaAplicacionAccion } from "../../../cargo-acciones";

export const metadata = { title: "Cargo por la aplicación · Empire Tax & Legal" };

// Cargo por la aplicación (Prioridad 3, P3b): el porcentaje que se suma al precio de los clientes que usan la aplicación, y cuánto de lo cobrado
// es ese cargo, para pasarlo a la cuenta exclusiva. Solo administradoras.
export default async function CargoAplicacion({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma } = await accesoFirma(fid, true, true);
  const hoy = hoyISO();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const [{ cargo_aplicacion }] = await db()<{ cargo_aplicacion: string }[]>`SELECT cargo_aplicacion::text FROM firmas WHERE id = ${fid}`;
  const propia = firma.empresa_propia_id;
  const datos = propia ? await conEmpresa(propia, async (tx) => ({
    reporte: await reporteDelMes(tx, mes),
    app: await cuentaDeLaAplicacion(tx, hoy),
    efectivo: (await cuentasParaSalida(tx)).efectivo,
    usan: await tx<{ nombre: string; empresa_vinculada_id: string | null }[]>`SELECT nombre, empresa_vinculada_id FROM clientes WHERE usa_aplicacion AND activo ORDER BY nombre`,
  })) : null;
  const m = (c: bigint) => verMonto(deCentavos(c));
  const enlace = (nuevo: string) => `/firma/${fid}/empire/cargo-aplicacion?mes=${nuevo}`;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: "Cargo por la aplicación" }]}
      titulo="Cargo por la aplicación"
      descripcion="A los clientes que usan la aplicación se les suma un porcentaje al precio de sus servicios y de su iguala. La factura no lo muestra separado: el precio ya lo incluye. Aquí ves cuánto de lo facturado y de lo cobrado es ese cargo. Solo lo ven las administradoras."
    >
      <div className="ui-pila">
        <Panel titulo="Porcentaje">
          <Formulario accion={guardarPorcentajeCargo.bind(null, fid)} boton="Guardar" className="fila">
            <label>Cargo en %<input name="porcentaje" inputMode="decimal" defaultValue={Number(cargo_aplicacion)} style={{ width: 110, textAlign: "right" }} /></label>
          </Formulario>
          <p className="sub" style={{ marginBottom: 0 }}>
            Es un solo porcentaje para toda la firma (10 % al empezar) y se aplica a las facturas nuevas. Lo ya facturado queda con el que tenía. Para que un cliente lo
            pague, marca «Usa la aplicación» en su ficha (Relación con Empire).
            {datos && datos.usan.length > 0 && <> Hoy lo pagan: {datos.usan.map((c, i) => <span key={i}>{i > 0 && ", "}{c.empresa_vinculada_id ? <Link href={`/e/${c.empresa_vinculada_id}/empresa?seccion=relacion`}>{c.nombre}</Link> : c.nombre}</span>)}.</>}
            {datos && datos.usan.length === 0 && <> Ningún cliente tiene marcada la casilla todavía.</>}
          </p>
        </Panel>

        {datos && (
          <Panel titulo="Su cuenta de banco">
            {!datos.app.cuenta ? (
              <p className="ui-nota aviso">
                Todavía no se ha dicho cuál es la cuenta de la aplicación. Márcala en <Link href={`/e/${propia}/bancos`}>Bancos</Link> (entra a la cuenta,
                «Datos de la cuenta», y en «Para qué es» elige «La aplicación»). Cobrado del cargo hasta hoy: RD${m(datos.app.cobrado)}.
              </p>
            ) : (
              <>
                <Cifras>
                  <Cifra etiqueta="Cobrado del cargo hasta hoy" valor={`RD$${m(datos.app.cobrado)}`} />
                  <Cifra etiqueta="Ya pasado a la cuenta" valor={`RD$${m(datos.app.pasado)}`} />
                  <Cifra etiqueta="Falta pasar" valor={`RD$${m(datos.app.falta)}`} tono={datos.app.falta > 0n ? "aviso" : "ok"} />
                  <Cifra etiqueta={`Saldo de ${datos.app.cuenta.nombre}`} valor={`RD$${m(datos.app.cuenta.saldo)}`} nota="según la contabilidad" />
                </Cifras>
                <Formulario accion={pasarALaAplicacionAccion.bind(null, fid)} boton="Anotar el traspaso" className="fila">
                  <label style={{ flex: "1 1 220px" }}>Sale de
                    <select name="origen" required defaultValue={cuentaParaPagar(datos.efectivo.filter((c) => c.id !== datos.app.cuenta!.id))}>
                      {datos.efectivo.filter((c) => c.id !== datos.app.cuenta!.id).map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                    </select>
                  </label>
                  <label style={{ width: 140 }}>Cuánto se pasó<input key={String(datos.app.falta)} name="monto" inputMode="decimal" required defaultValue={datos.app.falta > 0n ? m(datos.app.falta) : ""} /></label>
                  <label>Fecha<input type="date" name="fecha" required defaultValue={hoy} /></label>
                  <label>Referencia<input name="referencia" maxLength={80} /></label>
                </Formulario>
                <p className="sub" style={{ marginBottom: 0 }}>
                  El dinero lo pasas tú en el banco; aquí queda anotado con su asiento. Cuenta como pasado lo que entra a esa cuenta desde otro banco o caja
                  de Empire. Si un cliente paga directo a ella, ese pago no se descuenta de lo que falta.
                </p>
              </>
            )}
          </Panel>
        )}

        {!datos ? (
          <p className="ui-nota aviso">Primero marca la empresa que factura a los clientes de la firma en <Link href={`/firma/${fid}/contabilidad`}>Contabilidad</Link>.</p>
        ) : (
          <div>
            <nav className="ui-filtros" aria-label="Mes">
              <Link className="ui-boton chico" href={enlace(moverMes(mes, -1))}>← {nombreMes(moverMes(mes, -1))}</Link>
              <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
              <Link className="ui-boton chico" href={enlace(moverMes(mes, 1))}>{nombreMes(moverMes(mes, 1))} →</Link>
              {mes !== hoy.slice(0, 7) && <Link className="ui-boton chico" href={enlace(hoy.slice(0, 7))}>Este mes</Link>}
            </nav>
            <Cifras>
              <Cifra etiqueta="Facturado con cargo" valor={`RD$${m(datos.reporte.facturado)}`} />
              <Cifra etiqueta="Cobrado: para la cuenta exclusiva" valor={`RD$${m(datos.reporte.cobrado)}`} tono="ok" />
              <Cifra etiqueta="Por cobrar a fin de mes" valor={`RD$${m(datos.reporte.porCobrar)}`} />
              <Cifra etiqueta={`Cobrado en ${mes.slice(0, 4)}`} valor={`RD$${m(datos.reporte.cobradoAnio)}`} />
            </Cifras>
            <Panel titulo="Por cliente">
              {datos.reporte.filas.length === 0 ? (
                <Vacio icono="factura" titulo="Sin cargos" texto="No hay facturas con cargo ni cobros de cargo hasta este mes." />
              ) : (
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Cliente</th><th className="num">Facturado en el mes</th><th className="num">Cobrado en el mes</th><th className="num">Por cobrar a fin de mes</th></tr></thead>
                    <tbody>
                      {datos.reporte.filas.map((f) => (
                        <tr key={f.clienteId}><td>{f.cliente}</td><td className="num">{m(f.facturado)}</td><td className="num">{m(f.cobrado)}</td><td className="num">{m(f.porCobrar)}</td></tr>
                      ))}
                    </tbody>
                    <tfoot><tr><th>Total</th><th className="num">{m(datos.reporte.facturado)}</th><th className="num">{m(datos.reporte.cobrado)}</th><th className="num">{m(datos.reporte.porCobrar)}</th></tr></tfoot>
                  </table>
                </div>
              )}
              <p className="sub" style={{ marginBottom: 0 }}>
                El cargo de una factura es la parte de su precio, sin impuestos, que corresponde a los servicios de la lista: precio × % ÷ (100 + %). Se acumula cuando el
                cliente paga: a cada cobro le toca la parte del cargo que tiene su factura. No cuentan las facturas en dólares, las notas de crédito, las facturas anuladas
                ni los cobros hechos con un anticipo ya recibido. El sistema no mueve dinero: lo pasas tú y lo anotas arriba, en «Su cuenta de banco». Esa misma parte aparece
                como «Cargo por la aplicación» en los ingresos del presupuesto, sin cambiar su total.
              </p>
            </Panel>
          </div>
        )}
      </div>
    </Pagina>
  );
}
