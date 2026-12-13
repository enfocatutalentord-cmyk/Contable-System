import Link from "next/link";

// Las pestañas del presupuesto: el Registro (donde se crea y se planifica), el mes (donde se ve y se paga) y los reportes.
export function PestanasPresupuesto({ firmaId, actual }: { firmaId: string; actual: "mes" | "configuracion" }) {
  const base = `/firma/${firmaId}/empire/presupuesto`;
  return (
    <nav className="ui-pestanas" aria-label="Pestañas del presupuesto">
      <Link href={`${base}/configuracion`} aria-current={actual === "configuracion" ? "page" : undefined}>Registro</Link>
      <Link href={base} aria-current={actual === "mes" ? "page" : undefined}>Presupuesto del mes</Link>
      <Link href={`/firma/${firmaId}/empire/reportes`}>Reportes</Link>
    </nav>
  );
}
