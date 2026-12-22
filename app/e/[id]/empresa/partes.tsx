import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Panel } from "@/app/ui/componentes";
import { Confirmar } from "@/app/ui/confirmar";
import { asignarResponsable, cambiarActivoCliente } from "@/app/firma/acciones";
import { db } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { periodoDe } from "@/lib/igualas";
import { aCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { cuentaConFirma } from "@/lib/reporte-mensual";

// Las facturas de la firma a este cliente: las del mes y las que todavía debe.
export async function CobrosYFacturas({ id, propiaId }: { id: string; propiaId: string | null }) {
  if (!propiaId) return <p className="sub">Es una empresa de la firma: no se le factura.</p>;
  const hoy = hoyISO();
  const cuenta = await cuentaConFirma(id, periodoDe(hoy), hoy);
  if (!cuenta || cuenta.facturas.length === 0) return <p className="sub">No tiene facturas de este mes ni pendientes.</p>;
  return (
    <>
      <p style={{ marginTop: 0 }}>{aCentavos(cuenta.saldo) > 0n ? <>Debe <strong>RD${verMonto(cuenta.saldo)}</strong>.</> : "No debe nada."} Se muestran las del mes y las pendientes.</p>
      <div className="ui-tabla">
        <table>
          <thead><tr><th>Comprobante</th><th>Fecha</th><th>Detalle</th><th className="num">Total</th><th className="num">Pendiente</th></tr></thead>
          <tbody>
            {cuenta.facturas.map((f) => (
              <tr key={f.ncf}><td>{f.ncf}</td><td>{verFecha(f.fecha)}</td><td>{f.detalle}</td><td className="num">{verMonto(f.total)}</td><td className="num">{verMonto(f.saldo)}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="sub" style={{ marginBottom: 0 }}><Link href={`/e/${propiaId}/facturas`}>Ver todas las facturas emitidas</Link></p>
    </>
  );
}

// Responsable, activar o inactivar y eliminar (antes estaban en la lista de clientes).
export async function ResponsableYEstado({ firmaId, id, nombre, activa }: { firmaId: string; id: string; nombre: string; activa: boolean }) {
  const [equipo, [e]] = await Promise.all([
    equipoDe(firmaId),
    db()<{ responsable_id: string | null }[]>`SELECT responsable_id FROM empresas WHERE id = ${id} AND firma_id = ${firmaId}`,
  ]);
  return (
    <Panel titulo="Responsable y estado">
      <Formulario key={e?.responsable_id ?? ""} accion={asignarResponsable.bind(null, firmaId, id)} boton="Guardar" className="ui-fila">
        <label>Responsable
          <select name="responsable" defaultValue={e?.responsable_id ?? ""}>
            <option value="">Sin responsable</option>
            {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
          </select>
        </label>
      </Formulario>
      <div className="ui-fila ui-aparte" style={{ marginTop: 12 }}>
        {activa ? (
          <Confirmar etiqueta="Inactivar" titulo={`¿Inactivar a ${nombre}?`} peligro textoConfirmar="Inactivar"
            mensaje="Deja de generar iguala y avisos. Sus datos se conservan y se puede activar de nuevo."
            accion={cambiarActivoCliente.bind(null, firmaId, id, false)} />
        ) : (
          <Confirmar etiqueta="Activar" titulo={`¿Activar a ${nombre}?`} textoConfirmar="Activar" mensaje="Vuelve a generar iguala y avisos."
            accion={cambiarActivoCliente.bind(null, firmaId, id, true)} />
        )}
        <span style={{ flex: 1 }} />
        <Link className="ui-boton chico peligro" href={`/firma/${firmaId}/clientes/${id}/eliminar`}>Eliminar</Link>
      </div>
    </Panel>
  );
}
