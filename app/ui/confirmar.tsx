"use client";

import { useActionState, useEffect, useRef } from "react";
import type { Estado } from "../acciones-cuenta";
import { alEnviar } from "../enviar";
import { avisar } from "./toast";

// Botón que abre una ventana para confirmar antes de hacer algo que se nota (inactivar, anular…). Con `pedirMotivo` exige escribir por qué.
export function Confirmar({ etiqueta, titulo, mensaje, accion, pedirMotivo = false, peligro = false, textoConfirmar }: {
  etiqueta: string; titulo: string; mensaje?: string; accion: (estado: Estado, fd: FormData) => Promise<Estado>;
  pedirMotivo?: boolean; peligro?: boolean; textoConfirmar?: string;
}) {
  const ventana = useRef<HTMLDialogElement>(null);
  const [estado, enviar, enviando] = useActionState(accion, {});
  useEffect(() => {
    if (estado.ok) { ventana.current?.close(); avisar(estado.ok); }
  }, [estado]);
  return (
    <>
      <button type="button" className={`ui-boton chico${peligro ? " peligro" : ""}`} onClick={() => ventana.current?.showModal()}>{etiqueta}</button>
      <dialog ref={ventana} className="ui-confirmar" aria-labelledby="ui-confirmar-titulo">
        <form onSubmit={alEnviar(enviar)}>
          <h2 id="ui-confirmar-titulo">{titulo}</h2>
          {mensaje && <p>{mensaje}</p>}
          {pedirMotivo && <label>Motivo<textarea name="motivo" required minLength={5} placeholder="Escribe por qué" /></label>}
          {estado.error && <p className="error" role="alert">{estado.error}</p>}
          <div className="pie">
            <button type="button" className="ui-boton" onClick={() => ventana.current?.close()}>Cancelar</button>
            <button className={`ui-boton ${peligro ? "peligro lleno" : "primario"}`} disabled={enviando}>{enviando ? "Un momento…" : (textoConfirmar ?? "Confirmar")}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}
