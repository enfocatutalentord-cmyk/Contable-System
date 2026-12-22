import Link from "next/link";

export type PestanaSolicitud = "nueva" | "abiertas" | "levantamientos" | "reportes" | "config";

// Las pestañas del módulo (rediseño, entrega 4). La configuración es solo de la administradora.
export function PestanasSolicitudes({ fid, actual, administrador }: { fid: string; actual: PestanaSolicitud; administrador: boolean }) {
  const base = `/firma/${fid}/solicitudes`;
  const lista: [PestanaSolicitud, string, string][] = [["nueva", "Crear solicitud", `${base}/nueva`], ["abiertas", "Solicitudes abiertas", base],
    ["levantamientos", "Levantamientos", `${base}/levantamientos`], ["reportes", "Reportes", `${base}/reportes`]];
  if (administrador) lista.push(["config", "Configuración", `/firma/${fid}/tipos-solicitud`]);
  return (
    <nav className="ui-pestanas" aria-label="Solicitudes">
      {lista.map(([clave, nombre, href]) => <Link key={clave} href={href} aria-current={clave === actual ? "page" : undefined}>{nombre}</Link>)}
    </nav>
  );
}
