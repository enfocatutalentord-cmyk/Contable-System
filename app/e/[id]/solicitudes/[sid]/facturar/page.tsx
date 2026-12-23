import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { esUuid, exigirPermiso, pideAprobacion } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa, conEmpresas, db } from "@/lib/db";
import { precioDeCatalogo } from "@/lib/descuentos";
import { EN_BORRADOR, leerVenta, previaDeVenta, type EnBorrador } from "@/lib/facturar-trabajo";
import { aCentavos, deCentavos, hoyISO, leerMonto, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { ErrorTrabajo } from "@/lib/trabajos";
import { emisorEcf, tocaEcf } from "@/lib/ventas";
import { generarFacturaTrabajo } from "../../../trabajo-acciones";

export const metadata = { title: "Generar la factura · Empire Tax & Legal" };

type Busqueda = { servicio?: string; precio?: string; descuento?: string; motivo?: string; sin_itbis?: string; abono?: string; ver?: string; fiscal?: string };

// Facturar un trabajo (reconstrucción 3d): primero se escoge, después se ve la factura completa y solo entonces se genera.
export default async function FacturarTrabajo({ params, searchParams }: { params: Promise<{ id: string; sid: string }>; searchParams: Promise<Busqueda> }) {
  const { id, sid } = await params;
  const sp = await searchParams;
  if (!esUuid(sid)) notFound();
  const { empresa, usuario } = await exigirPermiso(id, "registrar", "/solicitudes");
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${empresa.firma_id}`;
  const propia = f?.propia;
  if (!propia || propia === id) notFound();
  const enPropia = await exigirPermiso(propia, "registrar", "/facturas");
  const autoriza = !!enPropia.autorizaDescuentos;
  const hoy = hoyISO();

  const [trabajo] = await conEmpresa(id, (tx) => tx<{ servicio_id: string | null; servicio: string | null; descripcion: string; precio: string | null }[]>`
    SELECT servicio_id, servicio, descripcion, precio::text FROM solicitudes WHERE id = ${sid}`);
  if (!trabajo) notFound();
  const catalogo = await conEmpresa(propia, async (tx) => {
    const [cliente] = await tx<{ id: string; ncf_predeterminado: string | null }[]>`SELECT id, ncf_predeterminado FROM clientes WHERE empresa_vinculada_id = ${id}`;
    const servicios = await tx<{ id: string; nombre: string }[]>`SELECT id, nombre FROM servicios WHERE activo ORDER BY grupo NULLS LAST, nombre`;
    return {
      servicios: cliente ? await Promise.all(servicios.map(async (s) => ({ ...s, precio: await precioDeCatalogo(tx, { servicioId: s.id, clienteId: cliente.id, hoy }) }))) : [],
      cuentas: (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa && c.codigo.startsWith("1101")),
      hayCliente: !!cliente,
      fiscal: !!cliente?.ncf_predeterminado && cliente.ncf_predeterminado !== "SC" ? "1" : "0",
    };
  });

  const volver = `/e/${id}/solicitudes/${sid}`;
  const servicio = sp.ver ? sp.servicio ?? "" : trabajo.servicio_id ?? "";
  const campos = { servicio, precio: sp.precio ?? "", descuento: sp.descuento ?? "", motivo: sp.motivo ?? "", sin_itbis: sp.sin_itbis === "1" ? "1" : "", abono: sp.abono ?? "", fiscal: sp.ver ? (sp.fiscal === "1" ? "1" : "0") : catalogo.fiscal };

  // La factura tal como va a quedar.
  let previa: Awaited<ReturnType<typeof previaDeVenta>> | null = null;
  let error = "";
  let abono = 0n;
  let enBorrador: EnBorrador | null = null;
  if (sp.ver) {
    try {
      previa = await conEmpresas((tx, en) => previaDeVenta(tx, en, { empresaId: id, propiaId: propia, solicitudId: sid, usuarioId: usuario.id, hoy, venta: leerVenta(campos), autoriza }));
      const escrito = campos.abono.trim() ? leerMonto(campos.abono) : "0";
      if (escrito === null) error = "El abono no es un número válido.";
      else abono = aCentavos(escrito);
      if (abono > previa.total - previa.abonos) error = "El abono no puede pasar de lo que falta por pagar.";
      const ecf = await conEmpresa(propia, (tx) => emisorEcf(tx, propia));
      enBorrador = previa.descuento > 0n && !autoriza ? "descuento" : tocaEcf(ecf, hoy, previa.tipo) ? "ecf"
        : pideAprobacion(enPropia, "contabilizar") ? "aprobacion" : !puede(enPropia.permisos, "contabilizar") ? "permiso" : null;
      if (previa.descuento > 0n && !autoriza && !previa.pactado && !campos.motivo.trim()) error = "Escribe por qué se pide el descuento.";
    } catch (e) {
      if (!(e instanceof ErrorTrabajo || e instanceof ErrorContable)) throw e;
      error = e.message;
    }
  }
  const dinero = (c: bigint) => verMonto(deCentavos(c));
  const bloqueaAbono = abono > 0n && enBorrador !== null;

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Solicitudes y formularios", href: `/e/${id}/solicitudes` }, { texto: trabajo.servicio ?? "Trabajo", href: volver }, { texto: "Generar la factura" }]}
      titulo="Generar la factura"
      aLaVista
      descripcion={`${empresa.nombre} · ${trabajo.descripcion}`}
      acciones={<Link className="ui-boton" href={volver}>Volver al trabajo</Link>}
    >
      <div className="ui-pila" style={{ maxWidth: 820 }}>
        {!catalogo.hayCliente && <p className="ui-nota aviso">Este cliente todavía no está en la facturación de la empresa propia.</p>}
        <Panel titulo="1. Qué se factura">
          <form method="get" className="formulario">
            <input type="hidden" name="ver" value="1" />
            <label>Servicio del catálogo
              <select name="servicio" defaultValue={servicio} required={!autoriza}>
                <option value="">{autoriza ? `Sin servicio del catálogo: ${trabajo.servicio ?? trabajo.descripcion.slice(0, 60)}` : "Elige el servicio"}</option>
                {catalogo.servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre} · {s.precio > 0n ? `RD$${dinero(s.precio)}` : "sin precio en el catálogo"}</option>)}
              </select>
            </label>
            <div className="fila">
              <label>Precio pactado (vacío = el del catálogo)<input name="precio" inputMode="decimal" defaultValue={campos.precio} placeholder={trabajo.precio ?? "0.00"} /></label>
              <label>Descuento (monto o %)<input name="descuento" defaultValue={campos.descuento} placeholder="0" /></label>
              <label>Abono recibido (RD$)<input name="abono" inputMode="decimal" defaultValue={campos.abono} placeholder="0.00" /></label>
            </div>
            {!autoriza && <label>Por qué se pide el descuento (si lo hay)<input name="motivo" maxLength={300} defaultValue={campos.motivo} /></label>}
            <label>Comprobante
              <select name="fiscal" defaultValue={campos.fiscal}>
                <option value="0">Al contado, sin comprobante fiscal</option>
                <option value="1">Con valor fiscal (usa un NCF)</option>
              </select>
            </label>
            <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="sin_itbis" value="1" defaultChecked={campos.sin_itbis === "1"} style={{ minHeight: 0 }} /> Factura sin ITBIS</label>
            <div><button className={previa ? "" : "primario"}>Ver la factura</button></div>
          </form>
        </Panel>

        {error && <p className="error" role="alert">{error}</p>}

        {previa && !error && (
          <Panel titulo="2. Revísala antes de generarla">
            <div className="ui-tabla">
              <table>
                <tbody>
                  <tr><th>Cliente</th><td>{previa.cliente}{previa.rnc && ` · RNC o cédula ${previa.rnc}`}</td></tr>
                  <tr><th>Comprobante</th><td>{previa.tipo === "SC" ? "Sin comprobante fiscal" : previa.tipo} · vence el {verFecha(previa.vence)}</td></tr>
                  <tr><th>Servicio</th><td>{previa.descripcion}</td></tr>
                  <tr><th>Precio</th><td className="num">RD${dinero(previa.precio)}</td></tr>
                  {previa.descuento > 0n && <tr><th>Descuento</th><td className="num">− RD${dinero(previa.descuento)}</td></tr>}
                  {previa.anticipo && <tr><th>Anticipo ya facturado{previa.anticipo.ncf && ` (${previa.anticipo.ncf})`}</th><td className="num">− RD${dinero(previa.anticipo.monto)}</td></tr>}
                  <tr><th>ITBIS</th><td className="num">RD${dinero(previa.itbis)}</td></tr>
                  {previa.otros > 0n && <tr><th>Otros impuestos</th><td className="num">RD${dinero(previa.otros)}</td></tr>}
                  <tr><th>Total{previa.anticipo ? " de esta factura" : ""}</th><td className="num"><strong>RD${dinero(previa.total)}</strong></td></tr>
                  {previa.abonos > 0n && <tr><th>Abonos anteriores</th><td className="num">− RD${dinero(previa.abonos)}</td></tr>}
                  <tr><th>Abono de hoy</th><td className="num">RD${dinero(abono)}</td></tr>
                  <tr><th>Saldo</th><td className="num"><strong>RD${dinero(previa.total > previa.abonos + abono ? previa.total - previa.abonos - abono : 0n)}</strong></td></tr>
                </tbody>
              </table>
            </div>
            {enBorrador
              ? <p className="ui-nota aviso">Quedará en borrador: {EN_BORRADOR[enBorrador]}.{bloqueaAbono && " Quita el abono: se anota cuando la factura esté emitida."}</p>
              : <p className="ui-nota">{previa.tipo === "SC" ? "Al generarla se emite sin NCF y pasa a cuentas por cobrar." : "Al generarla se emite con su comprobante y pasa a cuentas por cobrar."}</p>}
            {!bloqueaAbono && (
              <Formulario accion={generarFacturaTrabajo.bind(null, id, sid)} boton="Generar la factura">
                {Object.entries(campos).map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                {abono > 0n && (
                  <>
                    <div className="fila">
                      <label>Cómo pagó el abono
                        <select name="abono_forma" defaultValue="transferencia">
                          <option value="transferencia">Transferencia o depósito</option><option value="efectivo">Efectivo</option>
                          <option value="cheque">Cheque</option><option value="tarjeta">Tarjeta</option><option value="otro">Otra forma</option>
                        </select>
                      </label>
                      <label style={{ flex: "2 1 220px" }}>Entró a
                        <select name="abono_cuenta" defaultValue="" required>
                          <option value="" disabled>Elige banco o caja</option>
                          {catalogo.cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                        </select>
                      </label>
                      <label style={{ flex: "1 1 160px" }}>Referencia<input name="abono_referencia" maxLength={60} /></label>
                    </div>
                    <label>Comprobante del abono (foto o PDF, hasta 25 MB)<input type="file" data-grande name="voucher" accept="image/jpeg,image/png,application/pdf" required /></label>
                  </>
                )}
              </Formulario>
            )}
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
