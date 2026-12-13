import { Pagina, Panel } from "@/app/ui/componentes";
import { LISTAS, type TipoLista } from "@/lib/importar";
import { guardarImportacion, revisarArchivo } from "./importar-acciones";
import { ImportarLista } from "./importar-lista";

export function PantallaImportar({ tipo, destino, volver, de, nota }: { tipo: TipoLista; destino: string; volver: string; de?: string; nota?: string }) {
  const def = LISTAS[tipo];
  return (
    <Pagina
      migas={[{ texto: def.nombre, href: volver }, { texto: "Importar de Excel" }]}
      titulo={`Importar ${def.nombre.toLowerCase()}${de ? ` de ${de}` : ""}`}
      descripcion={`Descarga la plantilla, llénala con un ${def.uno} por fila y súbela. Primero se revisa; nada se guarda hasta que no quede ningún error. ${nota ?? ""}`}
      acciones={<a className="ui-boton primario" href={`/importar-archivo/${tipo}?de=${destino}`}>Descargar la plantilla</a>}
    >
      <Panel titulo="Subir el archivo">
        <ImportarLista revisar={revisarArchivo.bind(null, tipo, destino)} guardar={guardarImportacion.bind(null, tipo, destino)}
          columnas={def.columnas.map((c) => ({ clave: c.clave, titulo: c.titulo }))} />
      </Panel>
    </Pagina>
  );
}
