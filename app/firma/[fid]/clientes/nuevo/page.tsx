import { nuevaEmpresa } from "@/app/acciones-cuenta";
import { CamposFicha } from "@/app/campos-ficha";
import { Formulario } from "@/app/formulario";
import { redirect } from "next/navigation";
import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { SERVICIOS_INCLUIDOS } from "@/lib/igualas";
import { hoyISO, verMonto } from "@/lib/montos";

export const metadata = { title: "Nuevo cliente · Empire Tax & Legal" };

export default async function NuevoCliente({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  // Crear clientes ya no es solo de la administradora (rediseño R6): basta la casilla «Crear clientes» de la persona.
  const { firma } = await accesoFirma(fid, false);
  if (!firma.crear_clientes) redirect(`/firma/${fid}?sin_permiso=1`);
  // Las condiciones llevan precios: las pone la administración (rediseño por menú, entrega B).
  const propia = firma.administrador ? firma.empresa_propia_id : null;
  const servicios = propia ? await conEmpresa(propia, (tx) => tx<{ id: string; nombre: string; precio: string }[]>`
    SELECT id, nombre, precio::text FROM servicios WHERE activo ORDER BY nombre`) : [];
  return (
    <div style={{ maxWidth: 900 }}>
      <h1>Nuevo cliente</h1>
      <p className="sub">La empresa se crea con el catálogo de cuentas dominicano y la configuración de impuestos sugerida. Lo puedes ajustar después.</p>
      <div className="tarjeta">
        <Formulario accion={nuevaEmpresa.bind(null, fid)} boton="Crear cliente" className="">
          <CamposFicha />
          {firma.administrador && (
            <fieldset style={{ border: "1px solid var(--borde)", borderRadius: 8, padding: 12, marginBottom: 12 }}>
              <legend><strong>Condiciones del cliente</strong> (opcional)</legend>
              {propia ? (
                <>
                  <p className="sub" style={{ marginTop: 0 }}>Si tiene iguala, escribe el monto y elige el servicio: queda lista en Igualas y se factura cada mes. Sin monto no se crea.</p>
                  <div className="fila">
                    <label style={{ width: 190 }}>Iguala mensual (sin ITBIS)<input name="cond_monto" inputMode="decimal" placeholder="Mínimo 4,000" /></label>
                    <label style={{ flex: "2 1 260px" }}>Servicio que se factura
                      <select name="cond_servicio" defaultValue="">
                        <option value="">Elige de la lista de precios…</option>
                        {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}{Number(s.precio) ? ` · RD$${verMonto(s.precio)}` : ""}</option>)}
                      </select>
                    </label>
                    <label style={{ width: 160 }}>Día de facturación (25 a 30)<input type="number" name="cond_dia" min={25} max={30} defaultValue={25} /></label>
                    <label style={{ width: 170 }}>Inicio del contrato<input type="date" name="cond_inicio" defaultValue={hoyISO()} /></label>
                  </div>
                  <p className="sub" style={{ marginBottom: 4 }}>Servicios incluidos en la iguala</p>
                  <div className="casillas">
                    {SERVICIOS_INCLUIDOS.map(([k, v]) => <label key={k} className="casilla"><input type="checkbox" name="cond_incluidos" value={k} defaultChecked /> {v}</label>)}
                  </div>
                </>
              ) : <p className="sub" style={{ marginTop: 0 }}>Para ponerle iguala, primero elige la empresa que factura en Contabilidad.</p>}
              <label className="casilla" style={{ marginTop: 8 }}><input type="checkbox" name="cond_usa_aplicacion" /> Usa la aplicación (su precio lleva el cargo por la aplicación)</label>
            </fieldset>
          )}
        </Formulario>
      </div>
    </div>
  );
}
