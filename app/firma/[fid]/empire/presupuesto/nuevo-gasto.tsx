"use client";

import { useRef, useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";
import { VerAsiento } from "./ver-asiento";

type Opcion = { id: string; codigo: string; nombre: string };

// Anotar un gasto desde el presupuesto: la categoría pone la cuenta. Si falta pagarlo queda en «Por pagar»; si ya se pagó, se registra
// de una vez con el banco o la caja de donde salió.
export function NuevoGasto({ accion, categorias, gastos, efectivo, hoy, subir, yaPagado = false, monto, fecha, origen }: {
  accion: (e: Estado, fd: FormData) => Promise<Estado>;
  categorias: { nombre: string; cuentaId: string | null }[]; gastos: Opcion[]; efectivo: Opcion[]; hoy: string; subir?: boolean;
  yaPagado?: boolean; monto?: string; fecha?: string; origen?: string;
}) {
  const [pagado, setPagado] = useState(yaPagado);
  const cuenta = useRef<HTMLSelectElement>(null);
  const banco = efectivo.find((c) => c.id === origen)?.id ?? efectivo.find((c) => /banco|popular|banreservas|bhd/i.test(c.nombre) && !/ahorro/i.test(c.nombre))?.id ?? efectivo[0]?.id ?? "";
  return (
    // El formulario se limpia al guardar: lo que se muestra según «ya se pagó» vuelve con él.
    <div onReset={() => setPagado(yaPagado)}>
      <Formulario accion={accion} boton={pagado ? "Registrar el pago" : "Anotar por pagar"} className="fila">
        <label style={{ flex: "1 1 220px" }}>Categoría
          <select name="categoria" defaultValue="" required
            onChange={(e) => { if (cuenta.current) cuenta.current.value = categorias.find((c) => c.nombre === e.target.value)?.cuentaId ?? ""; }}>
            <option value="" disabled>Elige…</option>
            {categorias.map((c) => <option key={c.nombre} value={c.nombre}>{c.nombre}</option>)}
          </select>
        </label>
        <label style={{ flex: "1 1 240px" }}>Cae en la cuenta
          <select ref={cuenta} name="cuenta" required defaultValue="">
            <option value="" disabled>Elige…</option>
            {gastos.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}
          </select>
        </label>
        <label style={{ width: 140 }}>Monto (RD$)<input name="monto" inputMode="decimal" required defaultValue={monto} /></label>
        <label>¿Ya se pagó?
          <select name="pagado" defaultValue={yaPagado ? "si" : "no"} onChange={(e) => setPagado(e.target.value === "si")}>
            <option value="no">Falta pagarlo</option><option value="si">Ya se pagó</option>
          </select>
        </label>
        <label>{pagado ? "Fecha del pago" : "Toca pagarlo el"}<input type="date" name="fecha" defaultValue={fecha ?? hoy} required /></label>
        {pagado && (
          <>
            <label style={{ flex: "1 1 220px" }}>Sale de
              <select name="origen" defaultValue={banco} required>{efectivo.map((c) => <option key={c.id} value={c.id}>{c.codigo} · {c.nombre}</option>)}</select>
            </label>
            <label style={{ width: 160 }}>Referencia<input name="referencia" maxLength={80} placeholder="Transferencia, cheque…" /></label>
          </>
        )}
        <label style={{ flex: "2 1 240px" }}>Descripción<input name="descripcion" maxLength={300} placeholder="Ej.: Teléfono de noviembre" /></label>
        {subir && pagado && <SubirPresupuesto />}
        {pagado && <VerAsiento debe="cuenta" haber="origen" />}
      </Formulario>
    </div>
  );
}
