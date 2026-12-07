import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa } from "@/lib/db";
import { listarRetenciones } from "@/lib/fiscal";
import { puede } from "@/lib/permisos";
import { llevaContabilidad } from "@/lib/reportes";
import { guardarRetencion } from "../../../fiscal-acciones";
import { HistorialRegistro } from "../../../historial/registro";
import { CamposRetencion } from "../../campos";

export default async function EditarRetencion({ params }: { params: Promise<{ id: string; rid: string }> }) {
  const { id, rid } = await params;
  if (!esUuid(rid)) notFound();
  const { permisos } = await exigirPermiso(id, "impuestos");
  const { retencion, cuentas, contable } = await conEmpresa(id, async (tx) => ({
    contable: await llevaContabilidad(tx),
    retencion: (await listarRetenciones(tx)).find((r) => r.id === rid),
    cuentas: (await listarCuentas(tx)).filter((c) => c.de_detalle && c.activa),
  }));
  if (!retencion) notFound();
  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Retenciones", href: `/e/${id}/fiscal/retenciones` }, { texto: retencion.nombre }]}
      titulo={retencion.nombre}
    >
      <div className="ui-pila">
      <Panel titulo="Datos">
        <Formulario accion={guardarRetencion.bind(null, id, rid)} boton="Guardar cambios" className="">
          <CamposRetencion d={retencion} cuentas={cuentas} edicion sinCuentas={!contable} />
        </Formulario>
      </Panel>
      {puede(permisos, "auditoria") && (
        <Panel titulo="Historial de cambios">
          <HistorialRegistro empresaId={id} registroId={rid} />
        </Panel>
      )}
      </div>
    </Pagina>
  );
}
