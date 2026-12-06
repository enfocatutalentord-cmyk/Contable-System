"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { SelectorTema } from "./tema";

// El menú de la persona (arriba a la derecha): quién es, su cuenta, la apariencia y salir. «salir» es la acción del servidor ya hecha formulario.
export function MenuUsuario({ nombre, perfil, firma, salir }: { nombre: string; perfil: string; firma: string; salir: React.ReactNode }) {
  const [abierto, setAbierto] = useState(false);
  const caja = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(false); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);
  const iniciales = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
  return (
    <div className="ancla-panel menu-usuario" ref={caja}>
      <button type="button" className="icono-barra" aria-haspopup="true" aria-expanded={abierto} aria-label={`Menú de ${nombre}`} onClick={() => setAbierto(!abierto)}>
        <span aria-hidden="true" style={{ display: "inline-grid", placeItems: "center", width: 26, height: 26, borderRadius: "50%", background: "var(--dorado)", color: "#14110a", fontWeight: 700, fontSize: "0.8rem" }}>{iniciales || "·"}</span>
      </button>
      {abierto && (
        <div className="panel-barra" role="menu">
          <p className="quien"><strong>{nombre}</strong><small>{perfil} · {firma}</small></p>
          <Link href="/cuenta" className="opcion" onClick={() => setAbierto(false)}>Mi cuenta</Link>
          <SelectorTema />
          <div style={{ marginTop: 6 }}>{salir}</div>
        </div>
      )}
    </div>
  );
}
