"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { AvisoAgenda as Aviso, NuevaAsignacion } from "@/lib/agenda-aviso";
import { Icono } from "./ui/icono";

const PASO_MS = 20_000;

// El ícono «Agenda» de la barra de arriba: muestra cuántos pendientes tiene la persona hoy y, cuando otra persona le asigna algo, sale un aviso
// en pantalla sin que tenga que refrescar. Si ya está en su agenda, ésta se actualiza sola. Lo que ya se avisó se recuerda en este navegador.
export function AvisoAgenda({ firmaId, usuarioId }: { firmaId: string; usuarioId: string }) {
  const clave = `agenda-avisada:${firmaId}:${usuarioId}`;
  const [abiertas, setAbiertas] = useState<number | null>(null);
  const [avisos, setAvisos] = useState<NuevaAsignacion[]>([]);
  const ruta = usePathname();
  const router = useRouter();
  const enLaAgenda = useRef(false);
  enLaAgenda.current = ruta.startsWith(`/firma/${firmaId}/auxiliar`);

  useEffect(() => {
    let vivo = true;
    const pedir = async () => {
      if (document.visibilityState === "hidden") return;
      let desde = ""; try { desde = localStorage.getItem(clave) ?? ""; } catch { /* sin almacenamiento: se avisa lo de ahora en adelante */ }
      try {
        const r = await fetch(`/api/agenda-aviso?f=${firmaId}${desde ? `&desde=${encodeURIComponent(desde)}` : ""}`, { cache: "no-store" });
        if (!r.ok || !r.headers.get("content-type")?.includes("json")) return;
        const d: Aviso = await r.json();
        if (!vivo) return;
        setAbiertas(d.abiertas);
        // La primera vez no hay marca: se parte de ahora, para no avisar de lo que se asignó antes.
        if (desde && d.nuevas.length) {
          setAvisos((a) => [...a, ...d.nuevas.filter((n) => !a.some((x) => x.id === n.id))]);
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
      <Link href={`/firma/${firmaId}/auxiliar`} className="icono-barra" aria-label={abiertas ? `Agenda: ${abiertas} pendientes` : "Agenda"}>
        <Icono nombre="calendario" /><span className="texto-icono">Agenda</span>
        {abiertas !== null && abiertas > 0 && <span className="contador-barra">{abiertas}</span>}
      </Link>
      {avisos.length > 0 && (
        <div className="avisos-agenda" role="status" aria-live="polite">
          {avisos.map((a) => (
            <div key={a.id} className="aviso-agenda">
              <strong>Te asignaron algo en la agenda</strong>
              <span>{a.titulo}{a.cliente ? ` · ${a.cliente}` : ""}{a.quien ? ` · de ${a.quien}` : ""}</span>
              <span className="fila" style={{ gap: 8 }}>
                <Link href={`/firma/${firmaId}/auxiliar?dia=${a.fecha}`} onClick={() => setAvisos((x) => x.filter((y) => y.id !== a.id))}>Abrir la agenda</Link>
                <button type="button" onClick={() => setAvisos((x) => x.filter((y) => y.id !== a.id))}>Cerrar</button>
              </span>
            </div>
          ))}
        </div>
      )}
    </>
  );
}
