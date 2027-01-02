import { Formulario } from "@/app/formulario";
import { Panel } from "@/app/ui/componentes";
import { verFecha, verMonto } from "@/lib/montos";
import { COMPROBANTES_TALLER } from "@/lib/talleres-inscripciones";
import type { AvisoPago } from "@/lib/talleres-portal";
import { confirmarPagoAccion, rechazarPagoAccion } from "../../../portal-estudiante-acciones";

// Lo que los estudiantes dicen haber pagado desde su enlace. Nada entra a la contabilidad hasta confirmarlo.
export function PagosPorConfirmar({ fid, avisos, cuentas, b02 }: { fid: string; avisos: AvisoPago[]; cuentas: { id: string; nombre: string }[]; b02: boolean }) {
  if (!avisos.length) return null;
  return (
    <Panel titulo="Pagos por confirmar" total={avisos.length}>
      {avisos.map((a) => (
        <div key={a.id} className="taller-web">
          <p><strong>{a.participante}</strong> · {a.taller} · RD$ {verMonto(a.monto)} · {verFecha(a.fecha)}{a.referencia ? ` · ref. ${a.referencia}` : ""}{" "}
            <a href={`/firma/${fid}/talleres/inscripciones/comprobante?id=${a.id}`} target="_blank">Ver el comprobante</a></p>
          <Formulario accion={confirmarPagoAccion.bind(null, fid, a.id)} boton="Confirmar: ya entró" className="fila">
            <label>Banco o caja<select name="cuenta" required defaultValue=""><option value="">Elige…</option>{cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            <label>Comprobante<select name="comprobante" defaultValue={b02 ? "B02" : "SC"}>{Object.entries(COMPROBANTES_TALLER).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          </Formulario>
          <Formulario accion={rechazarPagoAccion.bind(null, fid, a.id)} boton="No entró" className="fila">
            <label>Motivo<input name="motivo" required maxLength={300} /></label>
          </Formulario>
        </div>
      ))}
    </Panel>
  );
}
