import Link from "next/link";

// Las pestañas del módulo Clientes (rediseño, entrega 9).
export function PestanasClientes({ fid, actual, admin }: { fid: string; actual: "lista" | "reportes" | "config"; admin: boolean }) {
  const base = `/firma/${fid}/clientes`;
  const pestanas = [["lista", "Lista de clientes", base], ["reportes", "Reportes", `${base}/reportes`], ...(admin ? [["config", "Configuración", `${base}/configuracion`]] : [])];
  return (
    <nav className="ui-pestanas" aria-label="Clientes">
      {pestanas.map(([k, t, href]) => <Link key={k} href={href} aria-current={actual === k ? "page" : undefined}>{t}</Link>)}
    </nav>
  );
}
