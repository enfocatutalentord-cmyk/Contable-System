"use client";

import { useEffect, useState } from "react";

type Tema = "auto" | "light" | "dark";
const CLAVE = "tema";

// Claro, oscuro o automático (el del equipo). Se guarda en este navegador y app/layout.tsx lo aplica antes de pintar.
export function SelectorTema() {
  const [tema, setTema] = useState<Tema>("auto");
  useEffect(() => {
    try {
      const t = localStorage.getItem(CLAVE);
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setTema(t === "dark" || t === "light" ? t : "auto");
    } catch { /* sin almacenamiento: queda automático */ }
  }, []);
  const elegir = (t: Tema) => {
    setTema(t);
    try {
      if (t === "auto") { localStorage.removeItem(CLAVE); document.documentElement.removeAttribute("data-theme"); }
      else { localStorage.setItem(CLAVE, t); document.documentElement.setAttribute("data-theme", t); }
    } catch { /* sin almacenamiento */ }
  };
  const opciones: [Tema, string][] = [["light", "Claro"], ["dark", "Oscuro"], ["auto", "Automático"]];
  return (
    <div>
      <div className="sub" style={{ margin: 0, fontSize: "0.8rem" }}>Apariencia</div>
      <div className="tema-opciones" role="group" aria-label="Apariencia">
        {opciones.map(([t, nombre]) => <button key={t} type="button" aria-pressed={tema === t} onClick={() => elegir(t)}>{nombre}</button>)}
      </div>
    </div>
  );
}
