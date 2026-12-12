import Link from "next/link";
import { accesoFirma } from "@/lib/acceso";
import { Pagina, Panel } from "@/app/ui/componentes";

export const metadata = { title: "Respaldo y descarga" };

export default async function Respaldo({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid, true, true);
  return (
    <Pagina migas={[{ texto: "Administración" }, { texto: "Respaldo y descarga" }]} titulo="Respaldo y descarga">
      <Panel titulo="Descargar todos los datos">
        <p style={{ marginTop: 0 }}>
          Un archivo .zip con la información de la firma y de cada cliente: los datos en hojas que se abren con Excel y los documentos subidos.
          No incluye contraseñas ni el certificado de firma electrónica. Puede tardar unos minutos.
        </p>
        <p>Lleva sueldos, cédulas y contabilidad: guárdalo en un lugar privado, no en una carpeta compartida.</p>
        {usuario.dosPasos
          ? <a className="ui-boton primario" href={`/firma/${fid}/respaldo/archivo`} download>Descargar todo</a>
          : <p className="aviso">Para descargar, primero activa la verificación en dos pasos en <Link href="/cuenta">Mi cuenta</Link>.</p>}
      </Panel>
    </Pagina>
  );
}
