import Link from "next/link";

// Las dos pestañas del presupuesto: donde se trabaja el mes y donde se crea todo lo que lleva.
export function PestanasPresupuesto({ firmaId, actual }: { firmaId: string; actual: "mes" | "configuracion" }) {
  const base = `/firma/${firmaId}/empire/presupuesto`;
  return (
    <nav className="ui-pestanas" aria-label="Pestañas del presupuesto">
      <Link href={base} aria-current={actual === "mes" ? "page" : undefined}>El mes</Link>
      <Link href={`${base}/configuracion`} aria-current={actual === "configuracion" ? "page" : undefined}>Configuración</Link>
    </nav>
  );
}
