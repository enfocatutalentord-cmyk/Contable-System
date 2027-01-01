"use client";

import { useEffect } from "react";
import { usePathname, useSearchParams } from "next/navigation";

// Fase 2, entrega 2 (30-dic-2026): nada se despliega hacia abajo ni se abre al lado. Al tocar un cuadrito, su contenido ocupa la
// pantalla completa con «← Volver» (el estilo está en ui.css). Lo que una página muestra ya abierto (un filtro puesto, un formulario
// que se pidió por la dirección) se queda a la vista, sin tapar el resto.
const PLEGABLES = ".contenido details:not(.ui-ayuda):not(.ui-menu-puntos)";
const EN_PANTALLA = ".contenido details[data-pantalla][open]";

const enPantalla = (d: HTMLDetailsElement) => { d.setAttribute("data-pantalla", ""); };
const volver = (d: HTMLDetailsElement) => { d.open = false; d.removeAttribute("data-pantalla"); };

export function AbrirCajas() {
  const ruta = usePathname();
  const consulta = useSearchParams().toString();
  useEffect(() => {
    // Al pasar a otra pantalla (o al guardar y volver con un aviso) se cierra lo que estaba abierto, para que se vea el resultado.
    document.querySelectorAll<HTMLDetailsElement>(".contenido details[data-pantalla]").forEach(volver);
    // Un enlace que apunta a un cuadro (o a algo dentro de él) lo abre.
    const abrir = () => {
      const id = decodeURIComponent(window.location.hash.slice(1));
      const destino = id ? document.getElementById(id) : null;
      let caja = destino?.closest<HTMLDetailsElement>(PLEGABLES);
      if (!caja) return;
      while (caja) { caja.open = true; enPantalla(caja); caja = caja.parentElement?.closest<HTMLDetailsElement>(PLEGABLES); }
      destino!.scrollIntoView();
    };
    const alTocar = (e: MouseEvent) => {
      const toque = e.target as Element;
      if (toque.closest('a[href*="#"]')) { setTimeout(abrir, 50); return; }
      const titulo = toque.closest("summary");
      const d = titulo?.parentElement as HTMLDetailsElement | null;
      if (!titulo || !d?.matches(PLEGABLES) || toque.closest("a, button, input, select, textarea, label")) return;
      // Aquí `open` todavía es el de antes del toque.
      if (d.open) d.removeAttribute("data-pantalla");
      else enPantalla(d);
    };
    const alTeclear = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || document.querySelector("dialog[open]")) return;
      const ultima = [...document.querySelectorAll<HTMLDetailsElement>(EN_PANTALLA)].pop();
      if (ultima) volver(ultima);
    };
    const alImprimir = () => document.querySelectorAll<HTMLDetailsElement>("details.ui-caja").forEach((d) => { d.open = true; });
    abrir();
    window.addEventListener("hashchange", abrir);
    window.addEventListener("click", alTocar);
    window.addEventListener("keydown", alTeclear);
    window.addEventListener("beforeprint", alImprimir);
    return () => {
      window.removeEventListener("hashchange", abrir);
      window.removeEventListener("click", alTocar);
      window.removeEventListener("keydown", alTeclear);
      window.removeEventListener("beforeprint", alImprimir);
    };
  }, [ruta, consulta]);
  return null;
}
