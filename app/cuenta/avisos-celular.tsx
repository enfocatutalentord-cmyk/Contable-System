"use client";

import { useEffect, useState } from "react";
import { activarAvisos, desactivarAvisos } from "./avisos-acciones";

const aBytes = (b64: string) => Uint8Array.from(atob((b64 + "=".repeat((4 - (b64.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

// Activar o quitar los avisos en este teléfono o computadora.
export function AvisosCelular({ clave }: { clave: string }) {
  const [estado, setEstado] = useState<"viendo" | "no_puede" | "activo" | "inactivo">("viendo");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return setEstado("no_puede");
    navigator.serviceWorker.getRegistration("/").then(async (r) => setEstado((await r?.pushManager.getSubscription()) ? "activo" : "inactivo")).catch(() => setEstado("inactivo"));
  }, []);

  async function activar() {
    setError("");
    try {
      if ((await Notification.requestPermission()) !== "granted") return setError("No diste permiso para los avisos. Actívalo en los ajustes del navegador o del teléfono.");
      await navigator.serviceWorker.register("/sw.js");
      const r = await navigator.serviceWorker.ready;
      const s = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: aBytes(clave) });
      const j = s.toJSON();
      if (!(await activarAvisos({ endpoint: s.endpoint, p256dh: j.keys?.p256dh ?? "", auth: j.keys?.auth ?? "" }))) return setError("Este navegador no se pudo registrar.");
      setEstado("activo");
    } catch {
      setError("No se pudieron activar en este equipo. En iPhone, primero agrega el sistema a la pantalla de inicio y ábrelo desde ahí.");
    }
  }

  async function quitar() {
    const r = await navigator.serviceWorker.getRegistration("/");
    const s = await r?.pushManager.getSubscription();
    if (s) {
      await desactivarAvisos(s.endpoint);
      await s.unsubscribe();
    }
    setEstado("inactivo");
  }

  if (estado === "viendo") return null;
  if (estado === "no_puede") return <p className="sub">Este navegador no admite avisos. En iPhone, agrega el sistema a la pantalla de inicio (Compartir, Agregar a inicio) y ábrelo desde ahí.</p>;
  return (
    <>
      <p style={{ marginTop: 0 }}>{estado === "activo" ? "Este equipo recibe avisos aunque el sistema esté cerrado." : "Recibe un aviso en este equipo cuando te asignen o te escriban algo, aunque no tengas el sistema abierto."}</p>
      {estado === "activo" ? <button type="button" onClick={quitar}>Dejar de recibirlos aquí</button> : <button type="button" className="primario" onClick={activar}>Activar avisos en este equipo</button>}
      {error && <p className="aviso" role="alert">{error}</p>}
    </>
  );
}
