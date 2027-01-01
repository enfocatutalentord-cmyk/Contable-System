"use client";

import { useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { Formulario } from "@/app/formulario";
import { SubirPresupuesto } from "@/app/subir-presupuesto";

type Opcion = { valor: string; nombre: string; lado: "empresa" | "personal"; ahorro?: boolean };
const TIPOS = [["cuentas", "Entre mis cuentas"], ["sueldo", "Pago de mi sueldo (Empresa → Personal)"], ["ahorro", "Enviar a ahorro"]] as const;

export function Transferir({ accion, cuentas, metas, hoy, subir, faltaSueldo, inicial }: {
  accion: (e: Estado, fd: FormData) => Promise<Estado>; cuentas: Opcion[]; metas: { id: string; nombre: string }[]; hoy: string; subir: boolean;
  faltaSueldo: string; inicial: string;
}) {
  const [tipo, setTipo] = useState<string>(inicial);
  const de = tipo === "cuentas" ? cuentas : cuentas.filter((c) => c.lado === "empresa");
  const a = tipo === "sueldo" ? cuentas.filter((c) => c.lado === "personal") : tipo === "ahorro" ? cuentas.filter((c) => c.lado === "empresa") : cuentas;
  const opciones = (l: Opcion[]) => l.map((c) => <option key={c.valor} value={c.valor}>{c.nombre} · {c.lado === "personal" ? "Personal" : "Empresa"}</option>);
  return (
    <>
      <div className="fila" role="group" aria-label="Qué tipo de movimiento es" style={{ gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {TIPOS.map(([k, n]) => (
          <button key={k} type="button" className={`ui-boton${tipo === k ? " primario" : ""}`} aria-pressed={tipo === k} onClick={() => setTipo(k)}>{n}</button>
        ))}
      </div>
      {tipo === "sueldo" && !cuentas.some((c) => c.lado === "personal") ? (
        <p className="ui-nota aviso">Primero agrega tu cuenta personal en Bancos › Mis cuentas.</p>
      ) : (
        <Formulario key={tipo} accion={accion} boton="Guardar" className="fila">
          <input type="hidden" name="tipo" value={tipo} />
          <label style={{ flex: "1 1 280px" }}>Sale de<select name="origen" required defaultValue=""><option value="" disabled>Elige…</option>{opciones(de)}</select></label>
          <label style={{ flex: "1 1 280px" }}>Entra a
            <select name="destino" required defaultValue={tipo === "ahorro" ? a.find((c) => c.ahorro)?.valor ?? "" : tipo === "sueldo" && a.length === 1 ? a[0].valor : ""}>
              <option value="" disabled>Elige…</option>{opciones(a)}
            </select>
          </label>
          {tipo === "ahorro" && metas.length > 0 && (
            <label style={{ flex: "1 1 220px" }}>Meta<select name="meta" defaultValue=""><option value="">Sin meta</option>{metas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
          )}
          <label style={{ width: 160 }}>Monto (RD$)<input name="monto" inputMode="decimal" required defaultValue={tipo === "sueldo" ? faltaSueldo : ""} /></label>
          <label>Fecha<input type="date" name="fecha" required defaultValue={hoy} /></label>
          <label style={{ width: 200 }}>Referencia<input name="referencia" maxLength={80} /></label>
          {subir && tipo === "sueldo" && <SubirPresupuesto />}
          <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>El dinero lo pasas tú en el banco; aquí queda anotado y cambian los saldos.</p>
        </Formulario>
      )}
    </>
  );
}
