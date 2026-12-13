import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { listarAprobaciones, TIPOS_APROBACION, type Aprobacion } from "@/lib/aprobaciones";
import { conEmpresa } from "@/lib/db";
import { descuentosPorAutorizar } from "@/lib/descuentos";
import { clientesDeFirma } from "@/lib/firma";
import { verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { aprobarAccion, descartarSolicitudAccion, devolverAccion } from "@/app/e/[id]/aprobaciones-acciones";
import { resolverDescuento } from "@/app/e/[id]/ventas-acciones";
import { notFound } from "next/navigation";

export const metadata = { title: "Por aprobar · Empire Tax & Legal" };

const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });
const enlace = (empresaId: string, a: Aprobacion) => `/e/${empresaId}/${a.tipo === "factura" ? "facturas" : "compras"}/${a.referenciaId}`;

// Bandeja «Por aprobar» (Prioridad 2.1): todo lo que espera el visto bueno, de todas las empresas. Mientras no se apruebe, no sale al
// cliente ni entra a la contabilidad. Quien tiene el permiso «aprobar» ve lo que puede aprobar o devolver (menos lo que preparó él);
// todos ven lo que pidieron y lo que les devolvieron para corregir.
export default async function PorAprobar({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const empresas = await clientesDeFirma(fid, usuario.id, firma.administrador);
  const filas = (await Promise.all(empresas.map(async (e) => {
    const acceso = await accesoEmpresa(e.id);
    const lista = await conEmpresa(e.id, (tx) => listarAprobaciones(tx, ["pendiente", "devuelta"]));
    return lista.map((a) => ({ e, a, aprueba: puede(acceso.permisos, "aprobar") }));
  }))).flat();
  // Descuentos pedidos en la facturación de Empire (3c): solo los ve y los resuelve quien los autoriza.
  const empire = empresas.find((e) => e.empire);
  const autoriza = !!empire && !!(await accesoEmpresa(empire.id)).autorizaDescuentos;
  const descuentos = empire && autoriza ? await conEmpresa(empire.id, (tx) => descuentosPorAutorizar(tx)) : [];
  const espera = filas.filter((f) => f.a.estado === "pendiente" && f.aprueba && f.a.solicitadoPorId !== usuario.id);
  const mias = filas.filter((f) => f.a.estado === "pendiente" && f.a.solicitadoPorId === usuario.id);
  const devueltas = filas.filter((f) => f.a.estado === "devuelta" && (f.a.solicitadoPorId === usuario.id || f.aprueba));

  const tabla = (lista: typeof filas, acciones: boolean) => (
    <div className="ui-tabla">
      <table>
        <thead><tr><th>Qué</th><th>Empresa</th><th>Lo preparó</th><th>Desde</th>{acciones ? <th /> : <th>Estado</th>}</tr></thead>
        <tbody>
          {lista.map(({ e, a }) => (
            <tr key={a.id}>
              <td>
                {a.tipo === "accion" ? <strong>{a.titulo}</strong> : <Link href={enlace(e.id, a)}><strong>{a.titulo}</strong></Link>}
                <div className="sub" style={{ margin: 0 }}>{TIPOS_APROBACION[a.tipo]}{a.detalle && ` · ${a.detalle}`}</div>
                {a.estado === "devuelta" && <div style={{ color: "var(--peligro)" }}>Devuelto: {a.motivo}</div>}
                {a.vecesDevuelta > 0 && <div className="sub" style={{ margin: 0 }}>Devuelto {a.vecesDevuelta} {a.vecesDevuelta === 1 ? "vez" : "veces"}</div>}
              </td>
              <td>{e.nombre}</td><td>{a.solicitadoPor}</td><td>{fechaHora(a.solicitadoEn)}</td>
              <td>
                {acciones ? (
                  <div className="fila" style={{ alignItems: "flex-start" }}>
                    <Formulario accion={aprobarAccion.bind(null, e.id, a.id)} boton="Aprobar" className="fila"><></></Formulario>
                    <Formulario accion={devolverAccion.bind(null, e.id, a.id)} boton="Devolver" className="fila">
                      <input name="motivo" required maxLength={1000} placeholder="Qué hay que corregir" aria-label="Qué hay que corregir" style={{ minWidth: 200 }} />
                    </Formulario>
                  </div>
                ) : (
                  <>
                    <Chip tono={a.estado === "devuelta" ? "peligro" : "aviso"}>{a.estado === "devuelta" ? "A corregir" : "Esperando"}</Chip>
                    {a.tipo === "accion" && a.solicitadoPorId === usuario.id && (
                      <Formulario accion={descartarSolicitudAccion.bind(null, e.id, a.id)} boton="Descartar" className="fila boton-chico"><></></Formulario>
                    )}
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Por aprobar" }]}
      titulo="Por aprobar"
      descripcion="Lo que se prepara con un permiso «con aprobación» espera aquí. Mientras no se apruebe no se emite, no se registra y no sale al cliente. Quien lo preparó nunca lo aprueba. Al devolver, se escribe qué corregir y queda en el historial de ese trabajo."
    >
      <Cifras>
        <Cifra etiqueta="Esperan tu aprobación" valor={espera.length} tono={espera.length ? "aviso" : "neutro"} />
        {autoriza && <Cifra etiqueta="Descuentos por autorizar" valor={descuentos.length} tono={descuentos.length ? "aviso" : "neutro"} />}
        <Cifra etiqueta="Devueltos para corregir" valor={devueltas.length} tono={devueltas.length ? "peligro" : "neutro"} />
        <Cifra etiqueta="Lo que pediste y espera" valor={mias.length} />
      </Cifras>
      <div className="ui-pila">
        {empire && descuentos.length > 0 && (
          <Panel titulo="Descuentos por autorizar" total={descuentos.length} abierto>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th className="num">Descuento</th><th className="num">Total con descuento</th><th>Por qué</th><th>Lo pidió</th><th /></tr></thead>
                <tbody>
                  {descuentos.map((d) => (
                    <tr key={d.id}>
                      <td><Link href={`/e/${empire.id}/facturas/${d.id}`}><strong>{d.cliente}</strong></Link></td>
                      <td className="num">{d.moneda === "DOP" ? "RD$" : "US$"}{verMonto(d.descuento)}</td>
                      <td className="num">{d.moneda === "DOP" ? "RD$" : "US$"}{verMonto(d.total)}</td>
                      <td>{d.motivo}</td>
                      <td>{d.pedido_por}</td>
                      <td>
                        <div className="fila" style={{ alignItems: "flex-start" }}>
                          <Formulario accion={resolverDescuento.bind(null, empire.id, d.id, true)} boton="Autorizar" className="fila"><></></Formulario>
                          <Formulario accion={resolverDescuento.bind(null, empire.id, d.id, false)} boton="Rechazar" className="fila"><></></Formulario>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
        <Panel titulo="Esperan tu aprobación" total={espera.length} abierto={espera.length > 0}>
          {espera.length ? tabla(espera, true) : <Vacio icono="check" titulo="No hay nada esperando tu aprobación" />}
        </Panel>
        <Panel titulo="Devueltos para corregir" total={devueltas.length}>
          {devueltas.length ? tabla(devueltas, false) : <p className="sub" style={{ margin: 0 }}>Nada devuelto.</p>}
        </Panel>
        <Panel titulo="Lo que pediste y espera" total={mias.length}>
          {mias.length ? tabla(mias, false) : <p className="sub" style={{ margin: 0 }}>No tienes nada esperando.</p>}
        </Panel>
      </div>
    </Pagina>
  );
}
