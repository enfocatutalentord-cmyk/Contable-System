import Link from "next/link";
import { puedeVer } from "@/lib/pestanas";

// Las dos caras de Abonos y pagos: lo que ya entró y lo que falta por cobrar.
export function PestanasPagos({ id, actual, pestanas }: { id: string; actual: "recibidos" | "cobrar"; pestanas: string[] | null }) {
  return (
    <nav className="ui-pastillas" aria-label="Abonos y pagos" style={{ marginBottom: 12 }}>
      {puedeVer(pestanas, "/cobros") && <Link className="ui-pastilla" href={`/e/${id}/cobros`} aria-current={actual === "recibidos" ? "true" : undefined}>Pagos recibidos</Link>}
      {puedeVer(pestanas, "/cxc") && <Link className="ui-pastilla" href={`/e/${id}/cxc/lista`} aria-current={actual === "cobrar" ? "true" : undefined}>Por cobrar</Link>}
    </nav>
  );
}
