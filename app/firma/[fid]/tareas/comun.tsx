import Link from "next/link";

// Las pestañas de Tareas del mes (rediseño, entrega 8).
export function PestanasTareas({ fid, actual, administrador }: { fid: string; actual: "mes" | "reportes" | "config"; administrador: boolean }) {
  const base = `/firma/${fid}/tareas`;
  const lista = [["mes", "Tareas del mes", base], ["reportes", "Reportes", `${base}/reportes`],
    ...(administrador ? [["config", "Configuración", `${base}/configuracion`]] : [])];
  return (
    <nav className="ui-pestanas" aria-label="Tareas del mes">
      {lista.map(([clave, nombre, href]) => <Link key={clave} href={href} aria-current={clave === actual ? "page" : undefined}>{nombre}</Link>)}
    </nav>
  );
}
