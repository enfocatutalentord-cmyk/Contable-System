import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { deudaPorCliente, pendientesAl, type DeudaCliente } from "@/lib/cxc";
import { conEmpresa } from "@/lib/db";
import { listarRetenciones } from "@/lib/fiscal";
import { usaRetenciones } from "@/lib/uso-retenciones";
import { deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { registrarPagoVoucher } from "../../pago-voucher-acciones";

export const metadata = { title: "Registrar pago · Empire Tax & Legal" };

// «El cliente pagó» en un paso (rediseño por menú, entrega B): se marcan las facturas, se escribe lo que entró y se sube el voucher.
// Queda su recibo y la deuda baja sola, empezando por la factura más vieja.
export default async function PagarConVoucher({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ cliente?: string; factura?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { empire } = await exigirPermiso(id, "contabilizar", "/cobros");
  const hoy = hoyISO();
  // Desde el menú «Pagos de clientes» se llega sin cliente: se elige aquí mismo.
  if (!sp.cliente) return <ElegirQuienPago id={id} deudas={await conEmpresa(id, (tx) => deudaPorCliente(tx, hoy))} />;
  if (!esUuid(sp.cliente)) notFound();
  const d = await conEmpresa(id, async (tx) => ({
    cliente: (await tx<{ nombre: string }[]>`SELECT nombre FROM clientes WHERE id = ${sp.cliente!}`)[0],
    pendientes: await pendientesAl(tx, "9999-12-31", sp.cliente),
    cuentas: (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa && c.codigo.startsWith("1101")),
    retenciones: (await usaRetenciones(tx, id, !!empire)) ? (await listarRetenciones(tx, hoy)).filter((r) => r.activo) : [],
  }));
  if (!d.cliente) notFound();
  const enPesos = d.pendientes.filter((f) => f.moneda === "DOP");
  const marcadas = new Set(enPesos.some((f) => f.id === sp.factura) ? [sp.factura!] : enPesos.map((f) => f.id));
  const sugerido = deCentavos(enPesos.filter((f) => marcadas.has(f.id)).reduce((s, f) => s + f.saldo, 0n));
  const retencion = (i: number) => (
    <div className="fila" key={i}>
      <label style={{ flex: "2 1 240px" }}>{i === 1 ? "Retención (si el cliente retuvo)" : "Otra retención"}
        <select name={`ret${i}`} defaultValue="">
          <option value="">Ninguna</option>
          {d.retenciones.map((r) => <option key={r.id} value={r.id}>{r.nombre}</option>)}
        </select>
      </label>
      <label style={{ width: 160 }}>Monto retenido<input name={`ret${i}_monto`} inputMode="decimal" placeholder="0.00" /></label>
    </div>
  );

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Cuentas por cobrar", href: `/e/${id}/cxc` }, { texto: "El cliente pagó" }]}
      titulo="El cliente pagó"
      descripcion={`${d.cliente.nombre}. Marca lo que paga, escribe lo que entró y sube el voucher: la deuda baja sola, empezando por la factura más vieja.`}
      acciones={<Link className="ui-boton" href={`/e/${id}/cxc/pagar`}>Elegir otro cliente</Link>}
    >
      <div className="ui-pila" style={{ maxWidth: 820 }}>
        {enPesos.length === 0 ? (
          <p className="ui-nota aviso">Este cliente no tiene facturas pendientes en pesos.</p>
        ) : (
          <Panel titulo="El pago">
            <Formulario accion={registrarPagoVoucher.bind(null, id, sp.cliente)} boton="Registrar el pago">
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Paga</th><th>Factura</th><th>Vence</th><th className="num">Pendiente RD$</th></tr></thead>
                  <tbody>
                    {enPesos.map((f) => (
                      <tr key={f.id}>
                        <td><input type="checkbox" name="factura" value={f.id} defaultChecked={marcadas.has(f.id)} aria-label={`Paga ${f.ncf}`} style={{ minHeight: 0 }} /></td>
                        <td>{f.ncf} <span className="sub">del {verFecha(f.fecha)}</span></td>
                        <td>{verFecha(f.vence)}</td>
                        <td className="num">{verMonto(f.saldo)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="fila">
                <label>Fecha del pago<input type="date" name="fecha" defaultValue={hoy} max={hoy} required /></label>
                <label style={{ width: 170 }}>Entró (RD$)<input name="recibido" inputMode="decimal" defaultValue={sugerido} required /></label>
                <label>Cómo pagó
                  <select name="forma_pago" defaultValue="transferencia">
                    <option value="transferencia">Transferencia o depósito</option><option value="efectivo">Efectivo</option><option value="cheque">Cheque</option>
                    <option value="tarjeta">Tarjeta</option><option value="otro">Otra forma</option>
                  </select>
                </label>
                <label style={{ flex: "2 1 220px" }}>Entró a
                  <select name="cuenta_destino" defaultValue="" required>
                    <option value="" disabled>Elige banco o caja</option>
                    {d.cuentas.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
                  </select>
                </label>
                <label style={{ flex: "1 1 180px" }}>Referencia<input name="referencia" maxLength={60} placeholder="N.º de transferencia o cheque" /></label>
              </div>
              <label>Voucher (foto o PDF, hasta 25 MB)<input type="file" data-grande name="voucher" accept="image/jpeg,image/png,application/pdf" required /></label>
              {d.retenciones.length > 0 && <>
                {retencion(1)}
                {retencion(2)}
                <p className="sub" style={{ margin: 0 }}>Lo que se abona a las facturas es lo que entró más lo retenido.</p>
              </>}
            </Formulario>
          </Panel>
        )}
        {d.pendientes.length > enPesos.length && (
          <p className="ui-nota">Las facturas en dólares se cobran en <Link href={`/e/${id}/cobros/nuevo?cliente=${sp.cliente}`}>Registrar cobro</Link>.</p>
        )}
      </div>
    </Pagina>
  );
}

function ElegirQuienPago({ id, deudas }: { id: string; deudas: DeudaCliente[] }) {
  const lista = [...deudas].sort((a, b) => a.cliente.localeCompare(b.cliente, "es"));
  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Pagos de clientes" }]}
      titulo="Pagos de clientes"
      descripcion="Elige quién pagó. Después marcas las facturas, escribes lo que entró y subes el voucher."
      acciones={<>
        <Link className="ui-boton" href={`/e/${id}/cxc`}>Cuentas por cobrar</Link>
        <Link className="ui-boton" href={`/e/${id}/cobros`}>Ver los cobros registrados</Link>
      </>}
    >
      {lista.length === 0 ? (
        <div className="ui-panel"><Vacio icono="check" titulo="Ningún cliente tiene facturas pendientes" /></div>
      ) : (
        <Panel titulo="¿Quién pagó?">
          <form method="get" className="fila" style={{ alignItems: "flex-end" }}>
            <label style={{ flex: "2 1 320px" }}>Cliente
              <select name="cliente" required defaultValue="">
                <option value="" disabled>Elige el cliente</option>
                {lista.map((d) => <option key={d.clienteId} value={d.clienteId}>{d.cliente} · debe RD${verMonto(d.saldo)}</option>)}
              </select>
            </label>
            <button className="ui-boton primario" type="submit">Continuar</button>
          </form>
        </Panel>
      )}
    </Pagina>
  );
}
