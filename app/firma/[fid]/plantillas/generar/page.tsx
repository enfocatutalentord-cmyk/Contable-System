import Link from "next/link";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { FormularioDocumento } from "../formulario-documento";

export const metadata = { title: "Generar un documento · Empire Tax & Legal" };

export default async function Generar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string; plantilla?: string; empleado?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  return (
    <>
      <p><Link href={`/firma/${fid}/plantillas`}>← Documentos y plantillas</Link></p>
      <h1>Generar un documento</h1>
      <FormularioDocumento firma={firma} usuario={usuario} empresaId={sp.empresa ?? ""} plantillaId={sp.plantilla ?? ""} empleadoId={sp.empleado} volver="plantillas" />
    </>
  );
}
