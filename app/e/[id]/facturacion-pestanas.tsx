import Link from "next/link";
import { puedeVer } from "@/lib/pestanas";

export type ParteFacturacion = "nueva" | "propuestas" | "pagos" | "reportes" | "config";

// El módulo de Facturación (rediseño, entrega 10): las pantallas de trabajo y, al final, Reportes y Configuración.
export function PestanasFacturacion({ id, actual, pestanas }: { id: string; actual: ParteFacturacion; pestanas: string[] | null }) {
  const base = `/e/${id}`;
  const lista: [ParteFacturacion, string, string, string][] = [
    ["nueva", "Nueva factura", `${base}/facturas/nueva`, "/facturas"], ["propuestas", "Propuestas", `${base}/propuestas`, "/propuestas"],
    ["pagos", "Abonos y pagos", `${base}/cobros`, "/cobros"], ["reportes", "Reportes", `${base}/facturas/reportes`, "/facturas"],
    ["config", "Configuración", `${base}/facturas/configuracion`, "/facturas"],
  ];
  return (
    <nav className="ui-pestanas" aria-label="Facturación" style={{ marginBottom: 14 }}>
      {lista.filter(([, , , p]) => puedeVer(pestanas, p)).map(([clave, nombre, href]) => <Link key={clave} href={href} aria-current={actual === clave ? "page" : undefined}>{nombre}</Link>)}
    </nav>
  );
}
