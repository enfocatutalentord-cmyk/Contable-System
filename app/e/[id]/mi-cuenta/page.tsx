import { redirect } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aCentavos, deCentavos, hoyISO, verFecha, verMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { clienteEnEmpire, misAvisosDePago, misFacturas } from "@/lib/portal-cliente";
import { avisarPagoAccion } from "../portal-acciones";

export const metadata = { title: "Mi cuenta · Empire Tax & Legal" };

const ESTADO_AVISO: Record<string, string> = { pendiente: "En revisión", confirmado: "Confirmado", rechazado: "No confirmado" };

// Fase 3, entrega 18b: las facturas del cliente con la firma, su saldo y el aviso de pago con comprobante.
export default async function MiCuenta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, paraClientes, supervision } = await accesoEmpresa(id);
  if (!paraClientes || supervision) redirect(`/e/${id}`);
  const e = puede(permisos, "exportar") ? await clienteEnEmpire(id) : null;
  const d = e ? await conEmpresa(e.propia, async (tx) => ({ facturas: await misFacturas(tx, e), avisos: await misAvisosDePago(tx, e) })) : null;
  const saldo = d?.facturas.reduce((s, f) => s + aCentavos(f.saldo), 0n) ?? 0n;
  const hoy = hoyISO();

  return (
    <Pagina migas={[{ texto: "Mi cuenta" }]} titulo="Mi cuenta">
      <div className="ui-pila" style={{ maxWidth: 720 }}>
        {!d ? <p className="ui-nota aviso">{puede(permisos, "exportar") ? "Todavía no tienes facturas con la firma." : "Tu acceso no incluye la cuenta."}</p> : (
          <>
            <Cifras><Cifra etiqueta="Lo que debes" valor={`RD$ ${verMonto(deCentavos(saldo))}`} tono={saldo > 0n ? "aviso" : "ok"} /></Cifras>

            <Panel titulo="Mis facturas">
              {d.facturas.length === 0 ? <Vacio icono="documento" titulo="Todavía no tienes facturas" /> : d.facturas.map((f) => (
                <div key={f.id} className="taller-web">
                  <p><a href={`/e/${id}/mi-cuenta/factura?id=${f.id}`} target="_blank" rel="noopener">{f.ncf}</a> · {verFecha(f.fecha)}<br />
                    <span className="sub">{f.detalle}</span><br />
                    RD$ {verMonto(f.total)} · {aCentavos(f.saldo) > 0n ? <Chip tono="aviso">Debes {verMonto(f.saldo)}</Chip> : <Chip tono="ok">Pagada</Chip>}</p>
                </div>
              ))}
            </Panel>

            {d.avisos.length > 0 && (
              <Panel titulo="Pagos que avisaste">
                {d.avisos.map((a) => (
                  <p key={a.id}>RD$ {verMonto(a.monto)} · {verFecha(a.fecha)} · <Chip tono={a.estado === "confirmado" ? "ok" : a.estado === "rechazado" ? "peligro" : "info"}>{ESTADO_AVISO[a.estado]}</Chip>
                    {a.motivo && <><br /><span className="sub">{a.motivo}</span></>}</p>
                ))}
              </Panel>
            )}

            {saldo > 0n && (
              <Panel titulo="Ya pagué: enviar mi comprobante">
                <p className="sub" style={{ marginTop: 0 }}>El pago se hace como siempre (transferencia o depósito). Aquí nos mandas el comprobante y lo confirmamos.</p>
                <Formulario accion={avisarPagoAccion.bind(null, id)} boton="Enviar el comprobante">
                  <label>¿Cuánto pagaste? (RD$)<input name="monto" inputMode="decimal" required defaultValue={deCentavos(saldo)} /></label>
                  <label>Fecha del pago<input type="date" name="fecha" required defaultValue={hoy} max={hoy} /></label>
                  <label>Referencia (opcional)<input name="referencia" maxLength={60} /></label>
                  <label>Foto o PDF del comprobante<input type="file" data-grande name="voucher" accept="application/pdf,image/jpeg,image/png" required /></label>
                </Formulario>
              </Panel>
            )}
          </>
        )}
      </div>
    </Pagina>
  );
}
