"use client";

import { useState } from "react";

export type OpcionTipo = { id: string; nombre: string; responsable: string | null; requisitos: number };

// Qué es lo que pide (reconstrucción 5b): se elige el tipo de solicitud y el sistema pone lo demás. «Otra cosa» deja los campos de antes.
export function CamposTipoSolicitud({ tipos }: { tipos: OpcionTipo[] }) {
  const [elegido, setElegido] = useState(tipos.length ? "" : "otro");
  const tipo = tipos.find((t) => t.id === elegido);
  return (
    <>
      {tipos.length > 0 && (
        <label style={{ flex: "1 1 240px" }}>
          Tipo de solicitud
          <select name="tipo_solicitud" required value={elegido} onChange={(e) => setElegido(e.target.value)}>
            <option value="" disabled>Elige el tipo…</option>
            {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
            <option value="otro">Otra cosa (sin tipo)</option>
          </select>
        </label>
      )}
      {tipo && (
        <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>
          {tipo.responsable ? `La trabaja ${tipo.responsable}.` : "Sin persona fija: la trabaja quien elijas abajo."}{" "}
          {tipo.requisitos ? `Pide ${tipo.requisitos === 1 ? "1 requisito" : `${tipo.requisitos} requisitos`} al cliente.` : "No pide requisitos."}
        </p>
      )}
      {elegido === "otro" && (
        <>
          <label>Es<select name="tipo" defaultValue="servicio"><option value="servicio">Servicio para cotizar</option><option value="requerimiento">Requerimiento (carta, certificación…)</option></select></label>
          <label style={{ flex: "1 1 220px" }}>Servicio<input name="servicio" maxLength={200} placeholder="Ej.: Carta de ingresos" /></label>
        </>
      )}
      <label style={{ flex: "1 1 100%" }}>
        {tipo ? "Detalle de lo que pide (si hace falta)" : "Qué pide"}
        <input name="descripcion" required={!tipo} maxLength={2000} />
      </label>
    </>
  );
}
