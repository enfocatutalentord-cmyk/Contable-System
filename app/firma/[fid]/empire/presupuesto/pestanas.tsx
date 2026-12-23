import Link from "next/link";

// Las pestañas del presupuesto (rediseño de la firma, entrega 12). El mes elegido viaja de una a otra.
export const VISTAS = [
  ["resumen", "Resumen del mes"], ["presupuesto", "Presupuesto"], ["por-pagar", "Por pagar"], ["movimientos", "Movimientos"], ["ahorro", "Ahorro y metas"],
] as const;
export type Vista = (typeof VISTAS)[number][0];

export function PestanasPresupuesto({ firmaId, actual, mes }: { firmaId: string; actual: Vista | "configuracion"; mes?: string }) {
  const base = `/firma/${firmaId}/empire/presupuesto`;
  return (
    <nav className="ui-pestanas" aria-label="Pestañas del presupuesto">
      {VISTAS.map(([k, v]) => <Link key={k} href={`${base}?ver=${k}${mes ? `&${mes}` : ""}`} aria-current={actual === k ? "page" : undefined}>{v}</Link>)}
      <Link href={`/firma/${firmaId}/empire/reportes`}>Reportes</Link>
      <Link href={`${base}/configuracion`} aria-current={actual === "configuracion" ? "page" : undefined}>Configuración</Link>
    </nav>
  );
}
