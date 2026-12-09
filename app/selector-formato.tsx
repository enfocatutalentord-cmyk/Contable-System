"use client";

import { useState } from "react";

// Elegir un formato (plantilla de Word) filtrando antes por su tipo: estados financieros, cartas laborales, actas… Sin tipos, es una lista simple.
// El filtro no se envía: solo el formato elegido, con el nombre de campo que se pida.
export function SelectorFormato({ name, formatos, tipos, inicial = "", requerido = false, vacio = "Elige el formato…", opcional = false, alCambiar }: {
  name?: string; alCambiar?: (id: string) => void; formatos: { id: string; nombre: string; tipoId: string | null }[]; tipos: { id: string; nombre: string }[];
  inicial?: string; requerido?: boolean; vacio?: string; opcional?: boolean;
}) {
  const delInicial = formatos.find((f) => f.id === inicial)?.tipoId ?? "";
  const [tipo, setTipo] = useState(delInicial);
  const [valorPropio, setValor] = useState(inicial);
  const valor = alCambiar ? inicial : valorPropio; // con «alCambiar» el valor lo lleva quien lo usa
  const visibles = tipo === "" ? formatos : tipo === "_sin" ? formatos.filter((f) => !f.tipoId) : formatos.filter((f) => f.tipoId === tipo);
  const hayFiltro = tipos.length > 0;
  return (
    <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {hayFiltro && (
        <select aria-label="Tipo de formato" value={tipo} style={{ flex: "1 1 150px" }}
          onChange={(e) => { setTipo(e.target.value); if (!formatos.some((f) => f.id === valor && (e.target.value === "" || (e.target.value === "_sin" ? !f.tipoId : f.tipoId === e.target.value)))) { setValor(""); alCambiar?.(""); } }}>
          <option value="">Todos los tipos</option>
          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
          {formatos.some((f) => !f.tipoId) && <option value="_sin">Sin tipo</option>}
        </select>
      )}
      <select name={name} required={requerido} value={valor} onChange={(e) => { setValor(e.target.value); alCambiar?.(e.target.value); }} style={{ flex: "2 1 220px" }}>
        {opcional ? <option value="">Ninguno</option> : <option value="" disabled>{vacio}</option>}
        {visibles.map((f) => <option key={f.id} value={f.id}>{f.nombre}</option>)}
      </select>
    </span>
  );
}
