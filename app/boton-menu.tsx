"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Icono } from "./ui/icono";

// En el celular el menú se abre desde la barra de arriba (html[data-menu="abierto"]) y se cierra solo al cambiar de pantalla.
export function BotonMenu() {
  const [abierto, setAbierto] = useState(false);
  const ruta = usePathname();
  useEffect(() => { setAbierto(false); }, [ruta]);
  useEffect(() => {
    if (abierto) document.documentElement.setAttribute("data-menu", "abierto"); else document.documentElement.removeAttribute("data-menu");
    return () => document.documentElement.removeAttribute("data-menu");
  }, [abierto]);
  return (
    <button type="button" className="boton-menu" aria-expanded={abierto} aria-controls="menu-principal" aria-label={abierto ? "Cerrar el menú" : "Abrir el menú"} onClick={() => setAbierto(!abierto)}>
      <Icono nombre={abierto ? "equis" : "menu"} />
    </button>
  );
}
