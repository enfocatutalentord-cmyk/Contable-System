"use client";

import { useState } from "react";
import { deshacerMensaje } from "@/app/e/[id]/mensajes-acciones";

// Deshacer un envío por WhatsApp de hoy: vuelve a la bandeja. Un correo ya salió y no se puede deshacer.
export function Deshacer({ empresaId, mensajeId }: { empresaId: string; mensajeId: string }) {
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(false);
  return (
    <>
      <button type="button" disabled={cargando} onClick={async () => {
        setCargando(true);
        const r = await deshacerMensaje(empresaId, mensajeId);
        setCargando(false);
        setError(r.error ?? "");
      }}>Deshacer</button>
      {error && <p className="error" role="alert" style={{ margin: 0 }}>{error}</p>}
    </>
  );
}
