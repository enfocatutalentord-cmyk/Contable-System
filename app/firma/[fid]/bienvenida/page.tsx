import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { DIAS_DE_BIENVENIDA, listasDe, PARA, type Para } from "@/lib/bienvenida";
import { guardarBienvenida } from "./acciones";

export const metadata = { title: "Bienvenida del cliente · Empire Tax & Legal" };

export default async function Bienvenida({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid); // solo administradoras
  const listas = await listasDe(fid);
  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Bienvenida del cliente" }]}
      titulo="Bienvenida del cliente"
      descripcion={`Los documentos que se le piden a un cliente nuevo. Los ve en el inicio de su aplicación mientras no haya firmado y durante sus primeros ${DIAS_DE_BIENVENIDA} días.`}
    >
      <Panel titulo="Qué documentos pedir">
        <p className="sub" style={{ marginTop: 0 }}>Escribe un documento por línea. Lo que dejes vacío no se muestra.</p>
        <Formulario accion={guardarBienvenida.bind(null, fid)} boton="Guardar">
          {(Object.keys(PARA) as Para[]).map((p) => (
            <label key={p}>{PARA[p]}<textarea name={p} rows={4} maxLength={3000} defaultValue={listas[p] ?? ""} placeholder={p === "todos" ? "Cédula del dueño o representante" : ""} /></label>
          ))}
        </Formulario>
      </Panel>
    </Pagina>
  );
}
