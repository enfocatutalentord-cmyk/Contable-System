import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { FormularioMensaje } from "../formulario";

export const metadata = { title: "Crear mensaje · Empire Tax & Legal" };

export default async function NuevoMensaje({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid); // solo administradoras
  return (
    <Pagina migas={[{ texto: "Mensajes predeterminados", href: `/firma/${fid}/mensajes` }, { texto: "Crear mensaje" }]} titulo="Crear mensaje">
      <div style={{ maxWidth: 860 }}><Panel><FormularioMensaje fid={fid} /></Panel></div>
    </Pagina>
  );
}
