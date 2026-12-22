"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export type PestanaFicha = { clave: string; nombre: string; href: string };

// En cuál pestaña de la ficha se está. Fuera de las pantallas de la ficha devuelve null y el encabezado no sale.
function actual(ruta: string, seccion: string | null): string | null {
  const resto = ruta.replace(/^\/e\/[^/]+/, "");
  if (resto === "") return "resumen";
  if (resto === "/empresa") return seccion === "citas" ? "citas" : seccion === "cobros" ? "cobros" : "datos";
  if (resto.startsWith("/expediente")) return "documentos";
  if (resto === "/bitacora/reporte") return "reportes";
  if (resto.startsWith("/bitacora")) return "actividad";
  if (resto.startsWith("/solicitudes")) return "solicitudes";
  if (resto.startsWith("/notificaciones") || resto.startsWith("/dgii")) return "impuestos";
  return null;
}

// El encabezado fijo del cliente y sus pestañas (rediseño, entrega 9): una sola ficha con todo adentro.
export function FichaPestanas({ pestanas, children }: { pestanas: PestanaFicha[]; children: React.ReactNode }) {
  const aqui = actual(usePathname(), useSearchParams().get("seccion"));
  if (!aqui) return null;
  return (
    <div className="ficha-cliente no-imprimir">
      {children}
      <nav className="ui-pestanas" aria-label="Ficha del cliente">
        {pestanas.map((p) => <Link key={p.clave} href={p.href} aria-current={p.clave === aqui ? "page" : undefined}>{p.nombre}</Link>)}
      </nav>
    </div>
  );
}
