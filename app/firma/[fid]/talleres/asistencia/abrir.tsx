"use client";

import { useState } from "react";

// Abre WhatsApp con el mensaje. La ventana se abre al tocar (si se abre después de esperar, el navegador la bloquea).
export function AbrirWhatsApp({ obtener, texto }: { obtener: () => Promise<{ url?: string; error?: string }>; texto: string }) {
  const [error, setError] = useState("");
  const [ocupado, setOcupado] = useState(false);
  return (
    <>
      <button type="button" className="ui-boton" disabled={ocupado} onClick={async () => {
        const v = window.open("about:blank", "_blank");
        setOcupado(true);
        const r = await obtener();
        setOcupado(false);
        setError(r.error ?? "");
        if (v && r.url) { v.opener = null; v.location.href = r.url; } else v?.close();
      }}>{texto}</button>
      {error && <span className="error" role="alert">{error}</span>}
    </>
  );
}
