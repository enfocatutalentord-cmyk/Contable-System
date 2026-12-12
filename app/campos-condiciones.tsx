import { CATEGORIAS } from "@/lib/ficha";
import { SERVICIOS_INCLUIDOS } from "@/lib/igualas";
import { verMonto } from "@/lib/montos";

// Las condiciones de un cliente al darlo de alta (iguala, día, servicios incluidos, si usa la aplicación y si paga el sistema). Llevan precios: solo las ve la
// administración. Los nombres son los que lee `leerCondiciones`.
export function CamposCondiciones({ hayPropia, servicios, hoy, usaAplicacion = false, requerida = false, autoriza = true, v = {} }: {
  hayPropia: boolean; servicios: { id: string; nombre: string; precio: string }[]; hoy: string; usaAplicacion?: boolean; requerida?: boolean; autoriza?: boolean;
  v?: { servicio?: string | null; categoria?: string | null; despues?: string | null; monto?: string | null; dia?: number; inicio?: string; diaPago?: number;
    incluidos?: string[]; descuento?: string | null; descuentoHasta?: string | null; sistema?: string | null };
}) {
  return (
    <fieldset style={{ border: "1px solid var(--borde)", borderRadius: 8, padding: 12, marginBottom: 12, minWidth: 0 }}>
      <legend><strong>Condiciones del cliente</strong>{!requerida && " (opcional)"}</legend>
      {hayPropia ? (
        <>
          <p className="sub" style={{ marginTop: 0 }}>{requerida ? "Con esto el sistema factura solo cada mes." : "Si tiene iguala, elige el servicio y la categoría: el precio sale de la lista. Sin servicio no se crea."}</p>
          <div className="fila">
            <label style={{ width: 200 }}>Categoría de precio
              <select name="cond_categoria" defaultValue={v.categoria ?? ""}>
                <option value="">La de su ficha</option>
                {Object.entries(CATEGORIAS).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
            </label>
            <label style={{ width: 230 }}>Si es emprendedor, a los 6 meses pasa a
              <select name="cond_despues" defaultValue={v.despues ?? ""}>
                <option value="">—</option>
                {Object.entries(CATEGORIAS).filter(([k]) => k !== "emprendedor").map(([k, n]) => <option key={k} value={k}>{n}</option>)}
              </select>
            </label>
            <label style={{ width: 220 }}>Precio pactado (sin ITBIS)<input name="cond_monto" inputMode="decimal" defaultValue={v.monto ?? ""} placeholder="Vacío: el de la lista" /></label>
            <label style={{ flex: "2 1 260px" }}>Servicio que se factura
              <select name="cond_servicio" defaultValue={v.servicio ?? ""} required={requerida}>
                <option value="">Elige de la lista de precios…</option>
                {servicios.map((s) => <option key={s.id} value={s.id}>{s.nombre}{Number(s.precio) ? ` · RD$${verMonto(s.precio)}` : ""}</option>)}
              </select>
            </label>
            <label style={{ width: 160 }}>Día de facturación (25 a 30)<input type="number" name="cond_dia" min={25} max={30} defaultValue={v.dia ?? 25} /></label>
            <label style={{ width: 170 }}>Inicio del contrato<input type="date" name="cond_inicio" defaultValue={v.inicio ?? hoy} /></label>
            <label style={{ width: 200 }}>Paga hasta el día (del mes siguiente)<input type="number" name="cond_dia_pago" min={1} max={30} defaultValue={v.diaPago ?? 5} /></label>
          </div>
          {autoriza && (
          <div className="fila">
            <label style={{ width: 280 }}>Con descuento paga (sin ITBIS)<input name="cond_descuento_monto" inputMode="decimal" defaultValue={v.descuento ?? ""} placeholder="Vacío: sin descuento" /></label>
            <label style={{ width: 180 }}>Descuento hasta el<input type="date" name="cond_descuento_hasta" min={hoy} defaultValue={v.descuentoHasta ?? ""} /></label>
          </div>
          )}
          <p className="sub" style={{ marginBottom: 4 }}>Cambio de monto programado (opcional): el sistema lo aplica solo cuando llegue su mes.</p>
          <div className="fila">
            <label style={{ width: 190 }}>Después de cuántos meses<input type="number" name="cond_cambio_meses" min={1} max={120} placeholder="Ej.: 6" /></label>
            <label style={{ width: 220 }}>La iguala pasa a (sin ITBIS)<input name="cond_cambio_monto" inputMode="decimal" /></label>
          </div>
          <p className="sub" style={{ marginBottom: 4 }}>Servicios incluidos en la iguala</p>
          <div className="casillas">
            {SERVICIOS_INCLUIDOS.map(([k, n]) => <label key={k} className="casilla"><input type="checkbox" name="cond_incluidos" value={k} defaultChecked={v.incluidos ? v.incluidos.includes(k) : true} /> {n}</label>)}
          </div>
          <p className="sub" style={{ marginBottom: 4 }}>Si tiene el sistema (Vendario), escribe su cargo mensual: sale en la misma factura de la iguala, o solo si no tiene iguala.</p>
          <div className="fila">
            <label style={{ width: 260 }}>Mensualidad del sistema (sin ITBIS)<input name="cond_sistema_monto" inputMode="decimal" defaultValue={v.sistema ?? ""} placeholder="Vacío: no lo tiene" /></label>
          </div>
        </>
      ) : <p className="sub" style={{ marginTop: 0 }}>Para ponerle iguala, primero elige la empresa que factura en Contabilidad.</p>}
      <label className="casilla" style={{ marginTop: 8 }}><input type="checkbox" name="cond_usa_aplicacion" defaultChecked={usaAplicacion} /> Usa la aplicación (su precio lleva el cargo por la aplicación)</label>
    </fieldset>
  );
}
