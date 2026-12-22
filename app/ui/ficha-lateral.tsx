"use client";

import { useRef } from "react";
import type { Tono } from "./componentes";

// Una línea de la lista que, al tocarla, abre su ficha en un panel a la derecha sin perder la lista (rediseño del 21-dic-2026).
// `linea` no puede llevar botones ni enlaces (toda ella es el botón); las acciones van dentro de la ficha. Se usa dentro de ListaEstado.
export function FichaLateral({ tono = "neutro", titulo, linea, children }: { tono?: Tono; titulo: string; linea: React.ReactNode; children: React.ReactNode }) {
  const ficha = useRef<HTMLDialogElement>(null);
  return (
    <li className={`t-${tono}`}>
      <button type="button" className="ui-linea" onClick={() => ficha.current?.showModal()}>{linea}</button>
      {/* Al tocar fuera del panel se cierra. */}
      <dialog ref={ficha} className="ui-ficha" aria-label={titulo} onClick={(e) => { if (e.target === e.currentTarget) e.currentTarget.close(); }}>
        <div className="ui-ficha-caja">
          <header>
            <h2>{titulo}</h2>
            <button type="button" className="ui-boton chico" onClick={() => ficha.current?.close()}>Cerrar</button>
          </header>
          <div className="cuerpo">{children}</div>
        </div>
      </dialog>
    </li>
  );
}
