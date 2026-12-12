"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { ResumenAlertas } from "@/lib/alertas-resumen";
import { Icono } from "./ui/icono";

const PASO_MS = 120_000;

// Los dos íconos de alertas (Pendientes e Impuestos del mes), cada uno con su número a simple vista; al tocarlo salen las primeras y el enlace
// a todas. Los números se piden al servidor al entrar, al cambiar de pantalla (si ya pasó un rato) y cada dos minutos.
export function AlertasBarra({ firmaId }: { firmaId: string }) {
  const [datos, setDatos] = useState<ResumenAlertas | null>(null);
  const [abierto, setAbierto] = useState<"pendientes" | "impuestos" | null>(null);
  const caja = useRef<HTMLDivElement>(null);
  const ultima = useRef(0);
  const ruta = usePathname();

  useEffect(() => {
    let vivo = true;
    const pedir = async (fresco = false) => {
      if (document.visibilityState === "hidden" || (!fresco && Date.now() - ultima.current < 30_000)) return;
      ultima.current = Date.now();
      try {
        const r = await fetch(`/api/alertas?f=${firmaId}${fresco ? "&fresco=1" : ""}`, { cache: "no-store" });
        if (r.ok && r.headers.get("content-type")?.includes("json")) { const d = await r.json(); if (vivo) setDatos(d); }
      } catch { /* sin conexión: queda lo anterior */ }
    };
    void pedir();
    const t = setInterval(() => void pedir(), PASO_MS);
    // Al guardar cualquier formulario se piden de nuevo, para que lo hecho se quite sin recargar.
    let esperas: ReturnType<typeof setTimeout>[] = [];
    const alGuardar = () => { esperas = [1500, 5000].map((ms) => setTimeout(() => void pedir(true), ms)); };
    document.addEventListener("submit", alGuardar, true);
    return () => { vivo = false; clearInterval(t); esperas.forEach(clearTimeout); document.removeEventListener("submit", alGuardar, true); };
  }, [firmaId, ruta]);

  useEffect(() => {
    if (!abierto) return;
    const fuera = (e: MouseEvent) => { if (!caja.current?.contains(e.target as Node)) setAbierto(null); };
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(null); };
    document.addEventListener("mousedown", fuera);
    document.addEventListener("keydown", tecla);
    return () => { document.removeEventListener("mousedown", fuera); document.removeEventListener("keydown", tecla); };
  }, [abierto]);
  useEffect(() => { setAbierto(null); }, [ruta]);

  const grupos = [
    { clave: "pendientes" as const, titulo: "Pendientes", icono: "campana" as const, vacio: "No hay pendientes." },
    { clave: "impuestos" as const, titulo: "Impuestos del mes", icono: "factura" as const, vacio: "No hay impuestos por atender." },
  ];
  return (
    <div className="acciones-superior" ref={caja}>
      {grupos.map((g) => {
        const r = datos?.[g.clave];
        return (
          <div key={g.clave} className="ancla-panel">
            <button type="button" className="icono-barra" aria-haspopup="true" aria-expanded={abierto === g.clave}
              aria-label={`${g.titulo}: ${r ? r.total : "cargando"}${r?.urgentes ? `, ${r.urgentes} urgentes` : ""}`} onClick={() => setAbierto(abierto === g.clave ? null : g.clave)}>
              <Icono nombre={g.icono} /><span className="texto-icono">{g.titulo}</span>
              {r && r.total > 0 && <span className={`contador-barra${r.urgentes ? " urgente" : ""}`}>{r.total}</span>}
            </button>
            {abierto === g.clave && (
              <div className="panel-barra" role="dialog" aria-label={g.titulo}>
                <h3>{g.titulo}{r && r.total > 0 && <span className="sub"> · {r.total}{r.urgentes ? `, ${r.urgentes} urgente${r.urgentes > 1 ? "s" : ""}` : ""}</span>}</h3>
                {!r ? <p className="sub">Cargando…</p> : r.items.length === 0 ? <p className="sub">{g.vacio}</p> : (
                  <ul>
                    {r.items.map((a, i) => (
                      <li key={i} className={a.urgente ? "urgente" : undefined}>
                        <small>{a.cliente}</small>
                        <Link href={a.enlace}>{a.texto}</Link>
                      </li>
                    ))}
                  </ul>
                )}
                <p className="pie-panel"><Link href={`/firma/${firmaId}`}>Ver {r && r.total > r.items.length ? `las ${r.total}` : "todas"}</Link></p>
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
