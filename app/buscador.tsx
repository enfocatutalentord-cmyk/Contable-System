"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Resultado } from "@/lib/buscar";
import { Icono } from "./ui/icono";

export type Pantalla = { nombre: string; href: string; seccion: string };

const sinAcentos = (t: string) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();

// Buscador global (Ctrl+K o /): las pantallas del menú se buscan aquí mismo; los clientes, trámites y facturas se piden al servidor, que solo
// devuelve lo que la persona ya puede ver.
export function Buscador({ firmaId, pantallas }: { firmaId: string; pantallas: Pantalla[] }) {
  const dialogo = useRef<HTMLDialogElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const router = useRouter();
  const [q, setQ] = useState("");
  const [remotos, setRemotos] = useState<Resultado[]>([]);
  const [buscando, setBuscando] = useState(false);
  const [elegido, setElegido] = useState(0);

  const abrir = () => { dialogo.current?.showModal(); setTimeout(() => campo.current?.select(), 0); };
  const cerrar = () => dialogo.current?.close();

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => {
      const escribiendo = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target as HTMLElement)?.tagName ?? "") || (e.target as HTMLElement)?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); abrir(); }
      else if (e.key === "/" && !escribiendo && !dialogo.current?.open) { e.preventDefault(); abrir(); }
    };
    document.addEventListener("keydown", tecla);
    return () => document.removeEventListener("keydown", tecla);
  }, []);

  // Las pantallas: lo que el menú ofrece, sin repetir.
  const locales = useMemo(() => {
    const n = sinAcentos(q);
    if (n.length < 1) return [];
    const vistos = new Set<string>();
    return pantallas.filter((p) => (sinAcentos(p.nombre).includes(n) || sinAcentos(p.seccion).includes(n)) && !vistos.has(p.href) && vistos.add(p.href)).slice(0, 7);
  }, [q, pantallas]);

  useEffect(() => {
    const consulta = q.replace(/\s+/g, " ").trim();
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (consulta.length < 2) { setRemotos([]); setBuscando(false); return; }
    setBuscando(true);
    const control = new AbortController();
    const t = setTimeout(async () => {
      try {
        const r = await fetch(`/api/buscar?f=${firmaId}&q=${encodeURIComponent(consulta)}`, { signal: control.signal, cache: "no-store" });
        if (r.ok && r.headers.get("content-type")?.includes("json")) setRemotos((await r.json()).resultados ?? []);
      } catch { /* cancelada o sin conexión */ }
      if (!control.signal.aborted) setBuscando(false);
    }, 200);
    return () => { clearTimeout(t); control.abort(); };
  }, [q, firmaId]);

  const lista: (Resultado | (Pantalla & { grupo: "Pantallas" }))[] = [
    ...locales.map((p) => ({ ...p, grupo: "Pantallas" as const })),
    ...remotos,
  ];
  useEffect(() => { setElegido(0); }, [q, remotos.length]);

  const titulo = (r: (typeof lista)[number]) => ("titulo" in r ? r.titulo : r.nombre);
  const detalle = (r: (typeof lista)[number]) => ("detalle" in r ? r.detalle : r.seccion);
  const ir = (href: string) => { cerrar(); setQ(""); router.push(href); };
  const teclado = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setElegido((x) => Math.min(x + 1, lista.length - 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setElegido((x) => Math.max(x - 1, 0)); }
    else if (e.key === "Enter" && lista[elegido]) { e.preventDefault(); ir(lista[elegido].href); }
  };

  let ultimoGrupo = "";
  return (
    <>
      <button type="button" className="icono-barra buscar-boton" onClick={abrir} aria-label="Buscar (Ctrl+K)">
        <span className="buscar-etiqueta"><Icono nombre="buscar" /><span className="texto-buscar">Buscar clientes, trámites, facturas…</span></span>
        <kbd>Ctrl K</kbd>
      </button>
      <dialog ref={dialogo} className="paleta" aria-label="Buscar" onClick={(e) => { if (e.target === dialogo.current) cerrar(); }}>
        <input ref={campo} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={teclado} placeholder="Busca un cliente, un RNC, un trámite, una factura o una pantalla" aria-label="Buscar" autoComplete="off" />
        <div className="resultados" role="listbox">
          {lista.map((r, i) => {
            const nuevo = r.grupo !== ultimoGrupo;
            ultimoGrupo = r.grupo;
            return (
              <div key={`${r.href}${i}`}>
                {nuevo && <div className="grupo-resultados">{r.grupo}</div>}
                <Link href={r.href} className="resultado" role="option" aria-selected={i === elegido} onClick={(e) => { e.preventDefault(); ir(r.href); }} onMouseEnter={() => setElegido(i)}>
                  <span>{titulo(r)}</span><small>{detalle(r)}</small>
                </Link>
              </div>
            );
          })}
          {lista.length === 0 && <p className="vacio">{q.trim().length < 1 ? "Escribe para buscar. Esc cierra." : buscando ? "Buscando…" : "No encontré nada con eso."}</p>}
        </div>
      </dialog>
    </>
  );
}
