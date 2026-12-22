"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AvisoAgenda } from "@/lib/agenda-aviso";
import type { Aviso } from "@/lib/avisos";
import { Icono } from "./ui/icono";

const PASO_MS = 20_000;

// Dos tonos cortos. El navegador solo deja sonar después de que la persona haya tocado la pantalla alguna vez.
function sonar(audio: AudioContext) {
  [880, 1175].forEach((f, i) => {
    const o = audio.createOscillator(), g = audio.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.15, audio.currentTime + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.001, audio.currentTime + i * 0.18 + 0.16);
    o.connect(g).connect(audio.destination);
    o.start(audio.currentTime + i * 0.18);
    o.stop(audio.currentTime + i * 0.18 + 0.17);
  });
}

// El ícono «Agenda» de la barra de arriba: muestra cuántos pendientes tiene la persona hoy y, cuando otra persona le asigna algo, sale un aviso
// en pantalla sin que tenga que refrescar. Si ya está en su agenda, ésta se actualiza sola. Lo que ya se avisó se recuerda en este navegador.
export function AvisoAgenda({ firmaId, usuarioId }: { firmaId: string; usuarioId: string }) {
  const clave = `agenda-avisada:${firmaId}:${usuarioId}`;
  const [abiertas, setAbiertas] = useState<number | null>(null);
  const [avisos, setAvisos] = useState<Aviso[]>([]);
  const audio = useRef<AudioContext | null>(null);
  const ruta = usePathname();
  const router = useRouter();
  const enLaAgenda = useRef(false);
  enLaAgenda.current = ruta.startsWith(`/firma/${firmaId}/mi-agenda`);

  useEffect(() => {
    const preparar = () => { try { audio.current ??= new AudioContext(); void audio.current.resume(); } catch { /* sin sonido */ } };
    document.addEventListener("pointerdown", preparar);
    return () => document.removeEventListener("pointerdown", preparar);
  }, []);

  useEffect(() => {
    let vivo = true;
    const pedir = async () => {
            let desde = ""; try { desde = localStorage.getItem(clave) ?? ""; } catch { /* sin almacenamiento: se avisa lo de ahora en adelante */ }
      try {
        const r = await fetch(`/api/agenda-aviso?f=${firmaId}${desde ? `&desde=${encodeURIComponent(desde)}` : ""}`, { cache: "no-store" });
        if (!r.ok || !r.headers.get("content-type")?.includes("json")) return;
        const d: AvisoAgenda & { avisos: Aviso[] } = await r.json();
        if (!vivo) return;
        setAbiertas(d.abiertas);
        // La primera vez no hay marca: se parte de ahora, para no avisar de lo que se asignó antes.
        if (desde && d.avisos.length) {
          setAvisos((a) => [...a, ...d.avisos.filter((n) => !a.some((x) => x.id === n.id))].slice(-4));
          if (audio.current) sonar(audio.current);
          if (enLaAgenda.current) router.refresh();
        }
        try { localStorage.setItem(clave, d.ahora); } catch { /* ver arriba */ }
      } catch { /* sin conexión: se vuelve a intentar */ }
    };
    void pedir();
    const t = setInterval(pedir, PASO_MS);
    const volver = () => { if (document.visibilityState === "visible") void pedir(); };
    document.addEventListener("visibilitychange", volver);
    return () => { vivo = false; clearInterval(t); document.removeEventListener("visibilitychange", volver); };
  }, [firmaId, clave, router]);

  return (
    <>
      <Link href={`/firma/${firmaId}/mi-agenda`} className="icono-barra" aria-label={abiertas ? `Agenda: ${abiertas} pendientes` : "Agenda"}>
        <Icono nombre="calendario" /><span className="texto-icono">Agenda</span>
        {abiertas !== null && abiertas > 0 && <span className="contador-barra">{abiertas}</span>}
      </Link>
      {avisos.length > 0 && (
        <div className="avisos-agenda" role="status" aria-live="polite">
          {avisos.map((a) => (
            <div key={a.id} className="aviso-agenda">
              <strong>{a.titulo}</strong>
              <span>{a.texto}</span>
              <span className="fila" style={{ gap: 8 }}>
                <Link href={a.enlace} onClick={() => setAvisos((x) => x.filter((y) => y.id !== a.id))}>Abrir</Link>
                <button type="button" onClick={() => setAvisos((x) => x.filter((y) => y.id !== a.id))}>Cerrar</button>
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
