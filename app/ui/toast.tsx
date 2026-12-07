"use client";

import { useEffect, useState } from "react";

// Avisos que desaparecen solos. Cualquier componente del navegador llama a avisar("Guardado") y el Toaster (puesto una vez en el diseño raíz) lo muestra.
type Aviso = { id: number; texto: string; error: boolean };
const EVENTO = "ui-aviso";

export function avisar(texto: string, error = false) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(EVENTO, { detail: { texto, error } }));
}

export function Toaster() {
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  useEffect(() => {
    let n = 0;
    const alLlegar = (e: Event) => {
      const { texto, error } = (e as CustomEvent<{ texto: string; error: boolean }>).detail;
      const id = ++n;
      setAvisos((a) => [...a.slice(-2), { id, texto, error }]);
      setTimeout(() => setAvisos((a) => a.filter((x) => x.id !== id)), error ? 7000 : 4000);
    };
    window.addEventListener(EVENTO, alLlegar);
    return () => window.removeEventListener(EVENTO, alLlegar);
  }, []);
  return (
    <div className="ui-toasts" aria-live="polite">
      {avisos.map((a) => <div key={a.id} className={`ui-toast${a.error ? " error" : ""}`} role={a.error ? "alert" : "status"}>{a.texto}</div>)}
    </div>
  );
}
