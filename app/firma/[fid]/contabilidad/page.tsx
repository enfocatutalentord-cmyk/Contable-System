import { redirect } from "next/navigation";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";

export const metadata = { title: "Contabilidad · Empire Tax & Legal" };

// Empire es la matriz y no se elige (ajustes del 11-dic-2026): aquí ya no se agregan ni se quitan empresas; se entra a su contabilidad.
export default async function Contabilidad({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  if (firma.empresa_propia_id) redirect(`/e/${firma.empresa_propia_id}`);
  return (
    <Pagina migas={[{ texto: "Contabilidad" }]} titulo="Contabilidad de Empire">
      <p className="ui-nota aviso">
        {(firma.rnc ?? "").replace(/\D/g, "").length === 9
          ? "No se pudo preparar la contabilidad de Empire. El RNC de la firma está bien: el problema es otro. Recarga la página y, si sigue igual, avisa a soporte con una captura de esta pantalla."
          : "Falta el RNC de la firma (9 dígitos). Escríbelo en Administración › Empresas Empire › Datos de la firma y la contabilidad de Empire queda preparada sola."}
      </p>
    </Pagina>
  );
}
