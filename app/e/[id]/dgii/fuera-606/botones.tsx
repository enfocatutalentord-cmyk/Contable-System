"use client";

import { useState, useTransition } from "react";
import type { Estado } from "@/app/acciones-cuenta";

// Botones de la pantalla «Facturas fuera del 606» que llaman a una acción sin formulario y muestran lo que respondió.
export function BotonAccion({ accion, texto, ocupado, primario = false }: { accion: () => Promise<Estado>; texto: string; ocupado: string; primario?: boolean }) {
  const [r, setR] = useState<Estado | null>(null);
  const [pendiente, empezar] = useTransition();
  return (
    <span>
      <button type="button" className={primario ? "primario" : undefined} disabled={pendiente} onClick={() => empezar(async () => setR(await accion()))}>
        {pendiente ? ocupado : texto}
      </button>
      {r?.error && <p className="error" role="alert">{r.error}</p>}
      {r?.ok && <p className="exito" role="status">{r.ok}</p>}
    </span>
  );
}
