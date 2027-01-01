import { notFound } from "next/navigation";
import { Pagina, Vacio, type Miga } from "@/app/ui/componentes";
import { accesoFirma, esUuid } from "@/lib/acceso";

// Laboratorio de Imperios: solo administradoras. Devuelve la empresa que factura (o null si falta prepararla).
export async function empireDe(fid: string, ...ids: string[]): Promise<string | null> {
  const { firma } = await accesoFirma(fid, true, true);
  if (!ids.every(esUuid)) notFound();
  return firma.empresa_propia_id ?? null;
}

export function SinEmpire({ migas, titulo }: { migas: Miga[]; titulo: string }) {
  return (
    <Pagina migas={migas} titulo={titulo}>
      <div className="ui-panel"><Vacio titulo="Falta preparar la contabilidad de Empire" texto="Los talleres se facturan a nombre de Empire. Escribe el RNC de la firma en Clientes › Configuración de clientes." /></div>
    </Pagina>
  );
}
