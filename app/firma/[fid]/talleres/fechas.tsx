"use client";

import { useState } from "react";

// Las fechas de una edición: una por sesión. «Semanales» llena las demás a partir de la primera.
const mas = (f: string, dias: number) => new Date(Date.parse(`${f}T00:00:00Z`) + dias * 86400000).toISOString().slice(0, 10);

export function Fechas({ iniciales, sesiones }: { iniciales: string[]; sesiones: number }) {
  const total = Math.max(1, iniciales.length || sesiones);
  const [fechas, setFechas] = useState<string[]>(() => Array.from({ length: total }, (_, i) => iniciales[i] ?? ""));
  const poner = (i: number, v: string) => setFechas((f) => f.map((x, j) => (j === i ? v : x)));
  return (
    <fieldset className="fechas-taller">
      <legend>Fechas (una por sesión)</legend>
      {fechas.map((f, i) => (
        <div key={i} className="fila">
          <label>Sesión {i + 1}<input type="date" name="fecha" value={f} onChange={(e) => poner(i, e.target.value)} /></label>
          {fechas.length > 1 && <button type="button" className="ui-boton chico" onClick={() => setFechas((x) => x.filter((_, j) => j !== i))}>Quitar</button>}
        </div>
      ))}
      <div className="fila">
        <button type="button" className="ui-boton chico" onClick={() => setFechas((f) => [...f, ""])}>Agregar fecha</button>
        {fechas.length > 1 && <button type="button" className="ui-boton chico" disabled={!fechas[0]} onClick={() => setFechas((f) => f.map((_, i) => mas(f[0], i * 7)))}>Semanales desde la primera</button>}
      </div>
    </fieldset>
  );
}
