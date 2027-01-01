import Link from "next/link";
import { CobrosDelCliente } from "@/app/cobros-del-cliente";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, misFirmas } from "@/lib/acceso";
import { alertasDeEmpresa } from "@/lib/alertas";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { InicioClienteApp } from "./inicio-cliente";
import { ResumenTrabajo } from "./resumen-trabajo";
import { ResumenEmpire } from "./resumen-empire";
import { NotaConFecha } from "@/app/nota-con-fecha";
import { nombreCorto } from "@/lib/nombre-corto";
import { antiguedad } from "@/lib/cxc";
import { antiguedadCxp } from "@/lib/cxp";
import { primerDiaMes, saldoNatural, saldosPorCuenta } from "@/lib/reportes";

export default async function InicioEmpresa({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ sin_permiso?: string; sin_pestana?: string; solo_empire?: string; sin_contabilidad?: string; mes?: string; periodo?: string }>;
}) {
  const { id } = await params;
  const { sin_permiso, sin_pestana, solo_empire, sin_contabilidad, mes, periodo } = await searchParams;
  const { empresa, permisos, pestanas, usuario, paraClientes, propia: deLaDuena, empire, adminFirma, autorizaDescuentos } = await accesoEmpresa(id);
  // Los usuarios de los clientes ven la pantalla de inicio de la aplicación (bloque 8a; todos los roles de clientes desde el rediseño R3).
  if (paraClientes) return <InicioClienteApp id={id} nombre={empresa.nombre} usuario={usuario.nombre} firmaId={empresa.firma_id} />;
  const ve = (r: string) => puedeVer(pestanas, r);
  const hoy = hoyISO();
  const inicioAnio = `${hoy.slice(0, 4)}-01-01`;

  // Empire (rediseño R2): sus avisos de cobro (igualas vencidas, acuerdos) salen aquí, no en las alertas de la Firma.
  const deEmpire = (await misFirmas(usuario.id)).find((f) => f.empresa_propia_id === id);
  const veAvisos = !!deEmpire?.administrador; // los avisos son alertas: solo la administración (rediseño por menú, entrega A)
  const avisosArriba = <>
    {solo_empire && <p className="ui-nota aviso" style={{ marginBottom: 14 }}>Igualas, facturas recurrentes y propuestas son lo que Empire le cobra a sus clientes: están en la contabilidad de Empire, no dentro de cada cliente ni de tus otras empresas.</p>}
    {sin_contabilidad && <p className="ui-nota aviso" style={{ marginBottom: 14 }}>A los clientes no se les lleva contabilidad ni se les factura (asientos, libros, catálogo, bancos, cierre, facturas, compras, cobros ni pagos). Sus facturas y compras se cargan en «Facturas del cliente», que alimenta los impuestos y los reportes; el cobro o el pago se anota en el registro de cada una.</p>}
    {sin_pestana && <p className="ui-nota aviso" style={{ marginBottom: 14 }}>Tus permisos no incluyen esa pantalla. Pídele a una administradora de la firma que te la agregue.</p>}
    {sin_permiso && <p className="ui-nota aviso" style={{ marginBottom: 14 }}>Tu perfil no permite esa acción. Pídele a un administrador de la firma que te dé el permiso.</p>}
  </>;
  // Un cliente sin contabilidad ve el trabajo del mes, no cifras contables (rediseño R3, n.º 15).
  if (!deLaDuena && !ve("/asientos")) return <ResumenTrabajo id={id} nombre={empresa.nombre} hoy={hoy} ve={ve} arriba={avisosArriba}
    cobros={<CobrosDelCliente firmaId={empresa.firma_id} empresaId={id} usuarioId={usuario.id} administrador={adminFirma} />}
    nota={<div id="nota"><NotaConFecha firmaId={empresa.firma_id} empresaId={id} origen="cliente" origenId={id} /></div>} />;
  // Empire (fase 2, entrega 9): el Resumen es solo de quien administra y ve el negocio (la misma condición que autoriza descuentos).
  // Quien solo factura no ve cifras contables.
  if (empire) {
    if (autorizaDescuentos) return <ResumenEmpire id={id} firmaId={empresa.firma_id} hoy={hoy} mes={mes} periodo={periodo} arriba={avisosArriba} />;
    const porCobrar = ve("/cxc") ? await conEmpresa(id, (tx) => antiguedad(tx, hoy)) : null;
    return (
      <Pagina migas={[{ texto: "Facturación" }, { texto: "Resumen" }]} titulo="Resumen" descripcion={`${empresa.nombre} · cifras al ${verFecha(hoy)}`}>
        {avisosArriba}
        {porCobrar && (
          <Cifras>
            <Cifra etiqueta="Por cobrar" valor={verMonto(porCobrar.total)} href={`/e/${id}/cxc`} />
            <Cifra etiqueta="Por cobrar vencido" valor={verMonto(porCobrar.total - porCobrar.totales[0])} tono={porCobrar.total > porCobrar.totales[0] ? "peligro" : "neutro"} href={`/e/${id}/cxc?detalle=1`} />
          </Cifras>
        )}
      </Pagina>
    );
  }
  const { cuentas, delMes, recientes, cxc, cxp, borradores, avisos } = await conEmpresa(id, async (tx) => {
    const cuentas = await saldosPorCuenta(tx, inicioAnio, hoy);
    const [{ n }] = await tx<{ n: number }[]>`
      SELECT count(*)::int AS n FROM asientos WHERE estado = 'contabilizado' AND fecha BETWEEN ${primerDiaMes(hoy)} AND ${hoy}`;
    const [{ b }] = await tx<{ b: number }[]>`SELECT count(*)::int AS b FROM asientos WHERE estado = 'borrador'`;
    const recientes = await tx<{ id: string; numero: number | null; fecha: string; concepto: string; total: string | null; estado: string }[]>`
      SELECT a.id, a.numero, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.concepto, a.estado,
             (SELECT sum(debe)::text FROM lineas_asiento WHERE asiento_id = a.id) AS total
        FROM asientos a ORDER BY a.creado DESC LIMIT 6`;
    const cxc = await antiguedad(tx, hoy);
    const cxp = await antiguedadCxp(tx, hoy);
    const avisos = veAvisos ? await alertasDeEmpresa(tx, { empresaId: id, hoy, propia: true }) : [];
    return { cuentas, delMes: n, recientes, cxc, cxp, borradores: b, avisos };
  });

  const clase = (c: string) => cuentas.find((x) => x.codigo === c);
  const saldo = (c: string) => {
    const x = clase(c);
    return x ? saldoNatural(x.tipo, x.final) : 0n;
  };
  // Resultado del año: ingresos - costos - gastos, solo con movimientos del período.
  const mov = (c: string) => {
    const x = clase(c);
    return x ? x.haber - x.debe : 0n;
  };
  const resultado = mov("4") + mov("5") + mov("6");

  const titulo = deLaDuena ? `Resumen de ${nombreCorto(empresa.nombre)}` : "Inicio";
  const vencidoCxc = cxc ? cxc.total - cxc.totales[0] : 0n;

  return (
    <Pagina
      migas={[{ texto: "Contabilidad" }, { texto: titulo }]}
      titulo={titulo}
      descripcion={<>{empresa.nombre} · cifras al {verFecha(hoy)}{empresa.fecha_bloqueo && <> · período cerrado hasta el {verFecha(empresa.fecha_bloqueo)}</>}</>}
      acciones={puede(permisos, "registrar") && <>
        {ve("/facturas") && <Link className="ui-boton" href={`/e/${id}/facturas/nueva`}>+ Nueva factura</Link>}
        {ve("/compras") && <Link className="ui-boton" href={`/e/${id}/compras/nueva`}>+ Nueva compra</Link>}
        {ve("/asientos") && <Link className="ui-boton primario" href={`/e/${id}/asientos/nuevo`}>+ Nuevo asiento</Link>}
      </>}
    >
      {avisosArriba}
      <Cifras>
        <Cifra etiqueta="Activos" valor={verMonto(saldo("1"))} />
        <Cifra etiqueta="Pasivos" valor={verMonto(saldo("2"))} />
        <Cifra etiqueta={`Resultado de ${hoy.slice(0, 4)}`} valor={verMonto(resultado)} tono={resultado < 0n ? "peligro" : "neutro"} />
        {cxc && ve("/cxc") && <Cifra etiqueta="Por cobrar" valor={verMonto(cxc.total)} href={`/e/${id}/cxc`} />}
        {cxc && ve("/cxc") && <Cifra etiqueta="Por cobrar vencido" valor={verMonto(vencidoCxc)} tono={vencidoCxc > 0n ? "peligro" : "neutro"} href={`/e/${id}/cxc?detalle=1`} />}
        {cxc && ve("/cxp") && <Cifra etiqueta="Por pagar" valor={verMonto(cxp.total)} href={`/e/${id}/cxp`} />}
        {ve("/asientos") && <Cifra etiqueta="Asientos contabilizados este mes" valor={delMes} />}
        {ve("/asientos") && <Cifra etiqueta="Borradores por contabilizar" valor={borradores} tono={borradores ? "aviso" : "neutro"} href={`/e/${id}/asientos?estado=borrador`} />}
      </Cifras>

      <div className="ui-pila">
        {avisos.length > 0 && (
          <Panel titulo="Avisos">
            <ul style={{ margin: 0, paddingLeft: 20 }}>
              {avisos.map((a, i) => <li key={i}>{a.nivel === "urgente" && <><Chip tono="peligro">Urgente</Chip>{" "}</>}<Link href={a.enlace}>{a.texto}</Link></li>)}
            </ul>
          </Panel>
        )}
        {ve("/asientos") && (
          <Panel titulo="Últimos movimientos" acciones={<Link className="ui-boton chico" href={`/e/${id}/asientos`}>Ver todos</Link>}>
            {recientes.length === 0 ? (
              <Vacio icono="documento" titulo="Todavía no hay asientos" texto="Empieza con el asiento de apertura." />
            ) : (
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>N.º</th><th>Fecha</th><th>Concepto</th><th>Estado</th><th className="num">Total</th></tr></thead>
                  <tbody>
                    {recientes.map((a) => (
                      <tr key={a.id} className={a.estado === "anulado" ? "anulado" : a.estado === "borrador" ? "borrador" : undefined}>
                        <td><Link href={`/e/${id}/asientos/${a.id}`}>{a.numero ?? "Borrador"}</Link></td>
                        <td>{verFecha(a.fecha)}</td>
                        <td>{a.concepto}</td>
                        <td><Chip tono={a.estado === "borrador" ? "aviso" : a.estado === "anulado" ? "neutro" : "ok"}>{a.estado === "borrador" ? "Borrador" : a.estado === "anulado" ? "Anulado" : "Contabilizado"}</Chip></td>
                        <td className="num">{verMonto(a.total ?? "0")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
