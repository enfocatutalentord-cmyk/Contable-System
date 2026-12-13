"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";

// Un enlace que apunta a un cuadro (o a algo dentro de él) lo abre; al imprimir se abren todos.
export function AbrirCajas() {
  const ruta = usePathname();
  useEffect(() => {
    const abrir = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const destino = id ? document.getElementById(id) : null;
      let caja = destino?.closest("details.ui-caja") as HTMLDetailsElement | null;
      if (!caja) return;
      while (caja) { caja.open = true; caja = caja.parentElement?.closest("details.ui-caja") as HTMLDetailsElement | null; }
      destino!.scrollIntoView();
    };
    const alTocar = () => setTimeout(abrir, 50);
    const alImprimir = () => document.querySelectorAll<HTMLDetailsElement>("details.ui-caja").forEach((d) => { d.open = true; });
    abrir();
    window.addEventListener("hashchange", abrir);
    window.addEventListener("click", alTocar);
    window.addEventListener("beforeprint", alImprimir);
    return () => {
      window.removeEventListener("hashchange", abrir);
      window.removeEventListener("click", alTocar);
      window.removeEventListener("beforeprint", alImprimir);
    };
  }, [ruta]);
  return null;
}
