import { Formulario } from "@/app/formulario";
import { Panel } from "@/app/ui/componentes";
import { verFecha, verMonto } from "@/lib/montos";
import type { PagoPorConfirmar } from "@/lib/portal-cliente";
import { resolverPagoAvisadoAccion } from "../portal-acciones";

// Lo que los clientes dicen haber pagado desde su aplicación. Nada entra a la contabilidad hasta confirmarlo.
export function PagosAvisados({ id, avisos, cuentas }: { id: string; avisos: PagoPorConfirmar[]; cuentas: { id: string; nombre: string }[] }) {
  if (!avisos.length) return null;
  return (
    <Panel titulo="Pagos que avisaron los clientes" total={avisos.length} abierto>
      {avisos.map((a) => (
        <div key={a.id} className="taller-web">
          <p><strong>{a.cliente}</strong> · RD$ {verMonto(a.monto)} · {verFecha(a.fecha)}{a.referencia ? ` · ref. ${a.referencia}` : ""}{" "}
            <a href={`/e/${id}/cobros/aviso?id=${a.id}`} target="_blank" rel="noopener">Ver el comprobante</a></p>
          <Formulario accion={resolverPagoAvisadoAccion.bind(null, id, a.id, "registrar")} boton="Confirmar: registrar el pago" className="fila">
            <label>Entró a<select name="cuenta_destino" required defaultValue=""><option value="" disabled>Elige…</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label>Cómo pagó
              <select name="forma_pago" defaultValue="transferencia">
                <option value="transferencia">Transferencia o depósito</option><option value="efectivo">Efectivo</option><option value="cheque">Cheque</option>
                <option value="tarjeta">Tarjeta</option><option value="otro">Otra forma</option>
              </select>
            </label>
          </Formulario>
          <p className="sub">Baja primero la factura más vieja. Si el cliente retuvo o quieres elegir las facturas, usa «Registrar cobro» y después cierra este aviso.</p>
          <Formulario accion={resolverPagoAvisadoAccion.bind(null, id, a.id, "ya_registrado")} boton="Ya lo registré aparte" className="fila"><span /></Formulario>
          <Formulario accion={resolverPagoAvisadoAccion.bind(null, id, a.id, "rechazar")} boton="No entró" className="fila">
            <label>Motivo (lo verá el cliente)<input name="motivo" required maxLength={300} /></label>
          </Formulario>
        </div>
      ))}
    </Panel>
  );
}
