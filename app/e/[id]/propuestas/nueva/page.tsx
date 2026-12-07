import { Pagina } from "@/app/ui/componentes";
import { exigirPermiso } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { guardarPropuestaAccion } from "../../propuestas-acciones";
import { datosFormulario } from "../../facturas/datos-formulario";
import { FormularioPropuesta } from "../formulario-propuesta";

export const metadata = { title: "Nueva propuesta · Empire Tax & Legal" };

export default async function NuevaPropuesta({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await exigirPermiso(id, "registrar", "/propuestas");
  const hoy = hoyISO();
  const d = await conEmpresa(id, (tx) => datosFormulario(tx, hoy));
  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Propuestas", href: `/e/${id}/propuestas` }, { texto: "Nueva propuesta" }]}
      titulo="Nueva propuesta"
      descripcion="El precio de lista sale de la categoría del cliente; el descuento que pongas se ve aparte en la propuesta."
    >
      <FormularioPropuesta accion={guardarPropuestaAccion.bind(null, id, null)} clientes={d.clientes} servicios={d.servicios}
        impuestos={d.impuestos} impuestoPorDefecto={d.impuestoPorDefecto} unidades={d.unidades} hoy={hoy} />
    </Pagina>
  );
}
