import Link from "next/link";

export type PestanaTramite = "nuevo" | "abiertos" | "calendario" | "documentos" | "reportes" | "config";

// Las pestañas del módulo (rediseño, entrega 5). La configuración (plantillas y feriados) es solo de la administradora.
export function PestanasTramites({ fid, actual, administrador }: { fid: string; actual: PestanaTramite; administrador: boolean }) {
  const base = `/firma/${fid}/tramites`;
  const lista: [PestanaTramite, string, string][] = [["nuevo", "Crear trámite", `${base}/nuevo`], ["abiertos", "Trámites abiertos", base],
    ["calendario", "Calendario de trabajo", `${base}/calendario`], ["documentos", "Documentos", `/firma/${fid}/documentos-tramites`], ["reportes", "Reportes", `${base}/reportes`]];
  if (administrador) lista.push(["config", "Configuración", `/firma/${fid}/tipos-tramite`]);
  return (
    <nav className="ui-pestanas" aria-label="Trámites">
      {lista.map(([clave, nombre, href]) => <Link key={clave} href={href} aria-current={clave === actual ? "page" : undefined}>{nombre}</Link>)}
    </nav>
  );
}
