import { PantallaImportar } from "@/app/pantalla-importar";
import { accesoLista } from "@/app/importar-acceso";

export const metadata = { title: "Importar de Excel · Empire Tax & Legal" };

export default async function Importar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await accesoLista("servicios", id);
  return <PantallaImportar tipo="servicios" destino={id} volver={`/e/${id}/servicios`} nota="Si el servicio ya existe (por su código o su nombre), se actualizan sus precios desde hoy." />;
}
