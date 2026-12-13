import Link from "next/link";
import type { TipoLista } from "@/lib/importar";

// «Importar de Excel» y «Exportar» de una lista (correcciones del 12-dic, punto 2). `destino` es la empresa o la firma.
export function BotonesLista({ tipo, destino, importar }: { tipo: TipoLista; destino: string; importar: string | null }) {
  return (
    <>
      <a className="ui-boton" href={`/importar-archivo/${tipo}?de=${destino}&datos=1`}>Exportar a Excel</a>
      {importar && <Link className="ui-boton" href={importar}>Importar de Excel</Link>}
    </>
  );
}
