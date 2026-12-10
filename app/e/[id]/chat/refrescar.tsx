"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Trae lo nuevo cada 15 segundos mientras la pantalla está a la vista, y baja al último mensaje.
export function Refrescar({ cantidad }: { cantidad: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => { if (document.visibilityState === "visible") router.refresh(); }, 15000);
    return () => clearInterval(t);
  }, [router]);
  useEffect(() => { document.getElementById("chat-fin")?.scrollIntoView({ block: "nearest" }); }, [cantidad]);
  return null;
}
