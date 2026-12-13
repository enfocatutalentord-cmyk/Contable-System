import { notFound } from "next/navigation";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { asegurarFormatos } from "@/lib/formatos-de-inicio";
import { FormularioDocumento } from "../formulario-documento";

export const metadata = { title: "Generar un documento · Empire Tax & Legal" };

export default async function Generar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; plantilla?: string; empleado?: string; solicitud?: string; tramite?: string; paso?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  await asegurarFormatos(fid, usuario.id);
  const tramite = esUuid(sp.tramite ?? "") && esUuid(sp.paso ?? "") ? { id: sp.tramite!, paso: sp.paso! } : undefined;
  return (
    <Pagina
      migas={[{ texto: "Documentos" }, { texto: "Documentos y plantillas", href: `/firma/${fid}/plantillas` }, { texto: "Generar" }]}
      titulo="Generar un documento"
    >
      <FormularioDocumento firma={firma} usuario={usuario} empresaId={sp.empresa ?? ""} plantillaId={sp.plantilla ?? ""} empleadoId={sp.empleado}
        volver={tramite ? "tramite" : esUuid(sp.solicitud ?? "") ? "solicitud" : "plantillas"} solicitudId={esUuid(sp.solicitud ?? "") ? sp.solicitud : undefined} tramite={tramite} />
    </Pagina>
  );
}
