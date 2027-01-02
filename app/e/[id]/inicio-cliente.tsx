import Link from "next/link";
import { Cifra, Cifras, Panel, Vacio } from "@/app/ui/componentes";
import { documentosDeBienvenida } from "@/lib/bienvenida";
import { conEmpresa } from "@/lib/db";
import { inicioCliente } from "@/lib/inicio-cliente";
import { nombreMes } from "@/lib/bitacora";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { Instalar } from "./instalar";

const mes = (p: string) => nombreMes(`${p.slice(0, 4)}-${p.slice(4)}`);

// Pantalla de inicio del cliente en la aplicación (bloque 8a): lo suyo del mes, para el celular.
export async function InicioClienteApp({ id, nombre, usuario, firmaId }: { id: string; nombre: string; usuario: string; firmaId: string }) {
  const hoy = hoyISO();
  const base = `/e/${id}`;
  const d = await conEmpresa(id, (tx) => inicioCliente(tx, id, hoy, base));
  const pedir = await documentosDeBienvenida(firmaId, id, hoy);
  const prospecto = d.estado === "prospecto";
  const descargar = (tipo: string, rid: string) => `${base}/mis-documentos/${tipo}/${rid}`;

  return (
    <div className="inicio-cliente">
      <h1>Hola, {usuario.split(" ")[0]}</h1>
      <p className="sub">{nombre} · {verFecha(hoy)}</p>
      <Instalar />
      <div className="ui-fila" style={{ marginBottom: 14 }}>
        {!prospecto && <Link className="ui-boton primario" href={`${base}/facturas-subidas`}>Subir una factura</Link>}
        <Link className="ui-boton" href={`${base}/citas`}>Pedir una cita</Link>
        {!prospecto && <Link className="ui-boton" href={`${base}/mi-cuenta`}>Mi cuenta</Link>}
      </div>

      <div className="ui-pila">
      {pedir.length > 0 && (
        <Panel titulo="Documentos que necesitamos de ti">
          <ul style={{ marginTop: 0, paddingLeft: 20 }}>{pedir.map((x) => <li key={x}>{x}</li>)}</ul>
          <Link className="ui-boton" href={`${base}/recepcion`}>Subir documentos</Link>
        </Panel>
      )}
      {prospecto ? (
        <Panel titulo="Bienvenido a Empire">
          <p style={{ marginTop: 0 }}>Desde aquí puedes pedir servicios, llenar tus formularios y subir tus documentos. Cuando firmes el contrato, en esta misma pantalla verás
            tus impuestos, tu reporte del mes y tu cuenta con Empire.</p>
          <div className="ui-fila">
            <Link className="ui-boton primario" href={`${base}/solicitudes`}>Pedir un servicio</Link>
            <Link className="ui-boton" href={`${base}/recepcion`}>Subir documentos</Link>
          </div>
        </Panel>
      ) : (
        <div>
          <Cifras>
            <Cifra etiqueta={`Facturas subidas en ${nombreMes(hoy.slice(0, 7))}`} valor={d.facturas.gastos + d.facturas.ingresos} href={`${base}/facturas-subidas`}
              nota={`${d.facturas.gastos} de gastos · ${d.facturas.ingresos} de ventas${d.facturas.revision > 0 ? ` · ${d.facturas.revision} en revisión` : ""}`} />
            <Cifra etiqueta={`Documentos subidos en ${nombreMes(hoy.slice(0, 7))}`} valor={d.documentosMes} href={`${base}/recepcion`}
              nota={d.porProcesar > 0 ? `${d.porProcesar} en revisión` : undefined} />
            <Cifra etiqueta="Impuestos por pagar" valor={verMonto(d.impuestos.reduce((s, n) => s + aCentavos(n.monto), 0n))} tono={d.impuestos.length ? "aviso" : "ok"}
              nota={d.impuestos.length ? `${d.impuestos.length} pendiente${d.impuestos.length > 1 ? "s" : ""}` : "Nada pendiente"} />
            {d.cuenta && <Cifra etiqueta="Saldo con Empire" valor={verMonto(d.cuenta.saldo)} />}
          </Cifras>
        </div>
      )}

      {d.avisos.length > 0 && (
        <Panel titulo="Avisos">
          <ul style={{ margin: 0, paddingLeft: 20 }}>
            {d.avisos.map((a, i) => <li key={i}>{a.enlace ? <Link href={a.enlace}>{a.texto}</Link> : a.texto}</li>)}
          </ul>
        </Panel>
      )}

      {!prospecto && (
        <>
          <Panel titulo="Impuestos a pagar">
            {d.impuestos.length === 0 ? <Vacio icono="check" titulo="No tienes impuestos pendientes de pago" /> : (
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Qué</th><th className="num">Monto</th><th>Fecha límite</th><th /></tr></thead>
                  <tbody>
                    {d.impuestos.map((n) => (
                      <tr key={n.id}>
                        <td>{n.tipo.toUpperCase()} · {n.concepto ?? mes(n.periodo)}</td>
                        <td className="num">{verMonto(n.monto)}</td>
                        <td className={n.alerta ? "error" : undefined}>{verFecha(n.fecha_limite)}</td>
                        <td>{n.doc && <a href={descargar("notificacion", n.id)}>Ver</a>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>

          <Panel titulo="Mis reportes">
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              <li>{d.reporte ? <a href={descargar("reporte", d.reporte.id)}>Reporte de {mes(d.reporte.periodo)} (PDF)</a> : "El reporte del mes estará aquí cuando Empire lo apruebe."}</li>
              <li>{d.proyeccion ? <a href={descargar("proyeccion", d.proyeccion.id)}>Proyección del cierre fiscal hasta {mes(d.proyeccion.periodo)} (PDF)</a> : "La proyección del IR-2 estará aquí cuando esté lista."}</li>
              {d.anteriores.map((r) => <li key={r.id}><a href={descargar("reporte", r.id)}>Reporte de {mes(r.periodo)} (PDF)</a></li>)}
            </ul>
          </Panel>

          {d.cuenta && (
            <Panel titulo="Mi cuenta con Empire">
              <p style={{ marginTop: 0 }}><Link href={`${base}/mi-cuenta`}>Ver mis facturas y avisar un pago</Link></p>
              {d.cuenta.facturas.length === 0 ? <p className="sub" style={{ margin: 0 }}>No tienes facturas pendientes.</p> : (
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Factura</th><th>Fecha</th><th className="num">Total</th><th className="num">Pendiente</th></tr></thead>
                    <tbody>
                      {d.cuenta.facturas.map((f) => (
                        <tr key={f.ncf}><td>{f.ncf}<br /><span className="sub">{f.detalle}</span></td><td>{verFecha(f.fecha)}</td><td className="num">{verMonto(f.total)}</td><td className="num">{verMonto(f.saldo)}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          )}
        </>
      )}

      <Panel titulo="Talleres del Laboratorio de Imperios">
        <p style={{ margin: 0 }}><Link href={`/talleres-empire/${firmaId}`}>Ver los talleres y pedir información</Link></p>
      </Panel>
      </div>
    </div>
  );
}
