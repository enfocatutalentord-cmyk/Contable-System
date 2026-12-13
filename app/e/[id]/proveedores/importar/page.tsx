import { PantallaImportar } from "@/app/pantalla-importar";
import { accesoLista } from "@/app/importar-acceso";

export const metadata = { title: "Importar de Excel · Empire Tax & Legal" };

export default async function Importar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await accesoLista("proveedores", id);
  return <PantallaImportar tipo="proveedores" destino={id} volver={`/e/${id}/proveedores`} />;
}
