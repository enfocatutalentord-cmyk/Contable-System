"use client";

import { useState } from "react";
import type { Estado } from "@/app/acciones-cuenta";
import { Formulario } from "@/app/formulario";
import { aCentavos, leerMonto, verMonto } from "@/lib/montos";

type Opcion = { valor: string; nombre: string };
const DESTINOS = [["ahorro", "Ahorro"], ["negocio", "Negocio nuevo"], ["mi", "Para mí"], ["otro", "Otro"]] as const;

export function Repartir({ accion, ganancia, empresa, personal, metas, socias, hoy, ahorroSugerido, origenSugerido }: {
  accion: (e: Estado, fd: FormData) => Promise<Estado>; ganancia: string; empresa: Opcion[]; personal: Opcion[]; metas: { id: string; nombre: string }[];
  socias: { id: string; nombre: string }[]; hoy: string; ahorroSugerido: string; origenSugerido: string;
}) {
  const [montos, setMontos] = useState<Record<string, string>>({});
  const centavos = (v: string | undefined) => { const m = v ? leerMonto(v) : null; return m === null ? 0n : aCentavos(m); };
  const falta = BigInt(ganancia) - DESTINOS.reduce((a, [k]) => a + centavos(montos[k]), 0n);
  const opciones = (l: Opcion[], lado: string) => l.map((c) => <option key={c.valor} value={c.valor}>{c.nombre} · {lado}</option>);
  return (
    <Formulario accion={accion} boton="Guardar y crear las transferencias" className="ui-pila">
      <p className={`ui-nota ${falta === 0n ? "ok" : "aviso"}`} role="status" style={{ margin: 0 }}>
        {falta === 0n ? "Todo está asignado." : falta > 0n ? `Falta por asignar: RD$ ${verMonto(falta)}` : `Asignaste RD$ ${verMonto(-falta)} de más.`}
      </p>
      {DESTINOS.map(([k, n]) => {
        const usado = centavos(montos[k]) > 0n;
        return (
          <fieldset key={k} className="fila" style={{ border: "1px solid var(--borde)", borderRadius: 10, padding: 12, flexWrap: "wrap" }}>
            <legend><strong>{n}</strong></legend>
            <label style={{ width: 160 }}>Monto (RD$)<input name={`monto_${k}`} inputMode="decimal" value={montos[k] ?? ""} onChange={(e) => setMontos({ ...montos, [k]: e.target.value })} /></label>
            {k === "otro" && <label style={{ flex: "1 1 180px" }}>Para qué<input name="nombre_otro" maxLength={80} required={usado} /></label>}
            {k === "ahorro" && metas.length > 0 && (
              <label style={{ flex: "1 1 200px" }}>Meta<select name="meta" defaultValue=""><option value="">Sin meta</option>{metas.map((m) => <option key={m.id} value={m.id}>{m.nombre}</option>)}</select></label>
            )}
            <label style={{ flex: "1 1 240px" }}>Sale de<select name={`origen_${k}`} defaultValue={origenSugerido} required={usado}><option value="">Elige…</option>{opciones(empresa, "Empresa")}</select></label>
            <label style={{ flex: "1 1 240px" }}>Entra a
              <select name={`destino_${k}`} required={usado} defaultValue={k === "ahorro" ? ahorroSugerido : k === "mi" && personal.length === 1 ? personal[0].valor : ""}>
                <option value="">Elige…</option>{k !== "mi" && opciones(empresa, "Empresa")}{opciones(personal, "Personal")}
              </select>
            </label>
          </fieldset>
        );
      })}
      <div className="fila" style={{ flexWrap: "wrap" }}>
        <label style={{ width: 180 }}>Fecha de las transferencias<input type="date" name="fecha" required defaultValue={hoy} /></label>
        {socias.length > 1 && (
          <label style={{ flex: "1 1 280px" }}>Cuenta de la socia (para lo que entra a lo personal)
            <select name="socia" defaultValue={socias[0].id}>{socias.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}</select>
          </label>
        )}
      </div>
      <p className="sub" style={{ margin: 0 }}>Si «Sale de» y «Entra a» son la misma cuenta, el dinero queda apartado sin moverse. Lo que entra a una cuenta personal va a la cuenta de la socia en la contabilidad.</p>
    </Formulario>
  );
}
