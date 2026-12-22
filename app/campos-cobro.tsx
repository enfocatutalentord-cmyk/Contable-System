"use client";

import { useState } from "react";

export type DatosParaCobrar = { servicios: { id: string; nombre: string }[]; cuentas: { id: string; nombre: string }[] | null };

// El cobro al anotar un trabajo (correcciones del 12-dic): si se cobra aparte salen el monto y el abono; sin monto no se guarda y sin abono
// hay que confirmarlo. `cuentas` va en null cuando la persona no registra cobros: entonces el abono lo anota quien sí.
// En «Crear solicitud» además: `inicial` es el servicio del tipo escrito, `precios` pone el monto de la lista de ese cliente (se puede
// cambiar) y `fuera` deja cobrar algo que no está en el catálogo.
export function CamposCobro({ servicios, cuentas, inicial = "", precios, fuera }: DatosParaCobrar & { inicial?: string; precios?: Record<string, string>; fuera?: boolean }) {
  const [cobro, setCobro] = useState("aparte");
  const [elegido, setElegido] = useState<string | null>(null);
  const [escrito, setEscrito] = useState<string | null>(null);
  const servicio = elegido ?? inicial;
  const monto = escrito ?? precios?.[servicio] ?? "";
  const [abono, setAbono] = useState("");
  const conAbono = Number(abono.replace(/[^0-9.]/g, "")) > 0;
  return (
    <fieldset style={{ width: "100%", border: "1px solid var(--borde)", borderRadius: 8, padding: "8px 12px" }}>
      <legend>Cobro</legend>
      <div className="fila" style={{ alignItems: "end" }}>
        <label>Cómo se cobra
          <select name="cobro" value={cobro} onChange={(e) => setCobro(e.target.value)}>
            <option value="aparte">Se cobra aparte</option>
            <option value="iguala">Va incluido en la iguala</option>
            <option value="no">No se cobra</option>
          </select>
        </label>
        {cobro === "aparte" && <>
          <label style={{ flex: "2 1 240px" }}>Servicio del catálogo
            <select name="cobro_servicio" required value={servicio} onChange={(e) => { setElegido(e.target.value); setEscrito(null); }}>
              <option value="" disabled>Elige el servicio</option>
              {servicios.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              {fuera && <option value="fuera">No está en el catálogo</option>}
            </select>
          </label>
          <label style={{ width: 170 }}>Monto del trabajo (RD$, sin ITBIS)<input name="monto" inputMode="decimal" required value={monto} onChange={(e) => setEscrito(e.target.value)} /></label>
          {servicio === "fuera" && <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="al_catalogo" value="1" style={{ minHeight: 0 }} /> Agregar al catálogo con este precio</label>}
          <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}><input type="checkbox" name="sin_itbis" value="1" style={{ minHeight: 0 }} /> Factura sin ITBIS</label>
        </>}
      </div>
      {cobro === "aparte" && (cuentas === null
        ? <p className="sub" style={{ margin: "6px 0 0" }}>El abono lo anota quien registra los cobros, en el cuadro «Cobro» del trabajo.</p>
        : <>
          <div className="fila" style={{ alignItems: "end" }}>
            <label style={{ width: 170 }}>Abono (RD$)<input name="abono" inputMode="decimal" value={abono} onChange={(e) => setAbono(e.target.value)} placeholder="0.00" /></label>
            {conAbono && <>
              <label>Cómo pagó
                <select name="abono_forma" defaultValue="transferencia">
                  <option value="transferencia">Transferencia o depósito</option><option value="efectivo">Efectivo</option>
                  <option value="cheque">Cheque</option><option value="tarjeta">Tarjeta</option><option value="otro">Otra forma</option>
                </select>
              </label>
              <label>Entró a
                <select name="abono_cuenta" required defaultValue="">
                  <option value="" disabled>Elige banco o caja</option>
                  {cuentas.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>
              <label>Referencia<input name="abono_referencia" maxLength={60} /></label>
              <label style={{ flex: "2 1 240px" }}>Comprobante del abono (foto o PDF)<input type="file" data-grande name="voucher" accept="image/jpeg,image/png,application/pdf" required /></label>
            </>}
          </div>
          {!conAbono && (
            <label className="ui-nota aviso" style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <input type="checkbox" name="sin_abono" value="1" required style={{ minHeight: 0 }} /> Este trabajo se hará sin abono. Lo confirmo.
            </label>
          )}
        </>)}
    </fieldset>
  );
}
