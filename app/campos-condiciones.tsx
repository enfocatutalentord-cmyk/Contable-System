import { SERVICIOS_INCLUIDOS } from "@/lib/igualas";
import { verMonto } from "@/lib/montos";

// Las condiciones de un cliente al darlo de alta (iguala, día, servicios incluidos, si usa la aplicación y si paga el sistema). Llevan precios: solo las ve la
// administración. Los nombres son los que lee `leerCondiciones`.
export function CamposCondiciones({ hayPropia, servicios, hoy, usaAplicacion = false, requerida = false }: {
  hayPropia: boolean; servicios: { id: string; nombre: string; precio: string }[]; hoy: string; usaAplicacion?: boolean; requerida?: boolean;
}) {
  return (
    <fieldset style={{ border: "1px solid var(--borde)", borderRadius: 8, padding: 12, marginBottom: 12, minWidth: 0 }}>
      <legend><strong>Condiciones del cliente</strong>{!requerida && " (opcional)"}</legend>
      {hayPropia ? (
        <>
          <p className="sub" style={{ marginTop: 0 }}>{requerida ? "Con esto el sistema factura solo cada mes." : "Si tiene iguala, escribe el monto y elige el servicio: queda lista en Igualas y se factura cada mes. Sin monto no se crea."}</p>
          <div className="fila">
            <label style={{ width: 190 }}>Iguala mensual (sin ITBIS)<input name="cond_monto" inputMode="decimal" placeholder="Mínimo 4,000" required={requerida} /></label>
            <label style={{ flex: "2 1 260px" }}>Servicio que se factura
              <select name="cond_servicio" defaultValue="" required={requerida}>
                <option value="">Elige de la lista de precios…</option>
                {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}{Number(s.precio) ? ` · RD$${verMonto(s.precio)}` : ""}</option>)}
              </select>
            </label>
            <label style={{ width: 160 }}>Día de facturación (25 a 30)<input type="number" name="cond_dia" min={25} max={30} defaultValue={25} /></label>
            <label style={{ width: 170 }}>Inicio del contrato<input type="date" name="cond_inicio" defaultValue={hoy} /></label>
            <label style={{ width: 200 }}>Paga hasta el día (del mes siguiente)<input type="number" name="cond_dia_pago" min={1} max={30} defaultValue={5} /></label>
          </div>
          <p className="sub" style={{ marginBottom: 4 }}>Cambio de monto programado (opcional): el sistema lo aplica solo cuando llegue su mes.</p>
          <div className="fila">
            <label style={{ width: 190 }}>Después de cuántos meses<input type="number" name="cond_cambio_meses" min={1} max={120} placeholder="Ej.: 6" /></label>
            <label style={{ width: 220 }}>La iguala pasa a (sin ITBIS)<input name="cond_cambio_monto" inputMode="decimal" /></label>
          </div>
          <p className="sub" style={{ marginBottom: 4 }}>Servicios incluidos en la iguala</p>
          <div className="casillas">
            {SERVICIOS_INCLUIDOS.map(([k, v]) => <label key={k} className="casilla"><input type="checkbox" name="cond_incluidos" value={k} defaultChecked /> {v}</label>)}
          </div>
          <p className="sub" style={{ marginBottom: 4 }}>Si tiene el sistema (Vendario), escribe su cargo mensual: sale en la misma factura de la iguala, o solo si no tiene iguala.</p>
          <div className="fila">
            <label style={{ width: 260 }}>Mensualidad del sistema (sin ITBIS)<input name="cond_sistema_monto" inputMode="decimal" placeholder="Vacío: no lo tiene" /></label>
          </div>
        </>
      ) : <p className="sub" style={{ marginTop: 0 }}>Para ponerle iguala, primero elige la empresa que factura en Contabilidad.</p>}
      <label className="casilla" style={{ marginTop: 8 }}><input type="checkbox" name="cond_usa_aplicacion" defaultChecked={usaAplicacion} /> Usa la aplicación (su precio lleva el cargo por la aplicación)</label>
    </fieldset>
  );
}
