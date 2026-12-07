import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { listarImpuestos } from "@/lib/fiscal";
import { puede } from "@/lib/permisos";
import { llevaContabilidad } from "@/lib/reportes";
import { guardarImpuesto } from "../../../fiscal-acciones";
import { HistorialRegistro } from "../../../historial/registro";
import { CamposImpuesto } from "../../campos";

export default async function EditarImpuesto({ params }: { params: Promise<{ id: string; iid: string }> }) {
  const { id, iid } = await params;
  if (!esUuid(iid)) notFound();
  const { permisos } = await exigirPermiso(id, "impuestos");
  const { impuesto, cuentas, contable } = await conEmpresa(id, async (tx) => ({
    contable: await llevaContabilidad(tx),
    impuesto: (await listarImpuestos(tx)).find((i) => i.id === iid),
    cuentas: (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa),
  }));
  if (!impuesto) notFound();
  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Tasas", href: `/e/${id}/fiscal/impuestos` }, { texto: impuesto.nombre }]}
      titulo={impuesto.nombre}
    >
      <div className="ui-pila">
      <Panel titulo="Datos">
        <Formulario accion={guardarImpuesto.bind(null, id, iid)} boton="Guardar cambios" className="">
          <CamposImpuesto d={impuesto} cuentas={cuentas} edicion sinCuentas={!contable} />
        </Formulario>
      </Panel>
      {puede(permisos, "auditoria") && (
        <Panel titulo="Historial de cambios">
          <HistorialRegistro empresaId={id} registroId={iid} />
        </Panel>
      )}
      </div>
    </Pagina>
  );
}
