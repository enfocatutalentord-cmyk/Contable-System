import { PantallaImportar } from "@/app/pantalla-importar";
import { accesoLista } from "@/app/importar-acceso";

export const metadata = { title: "Importar de Excel · Empire Tax & Legal" };

export default async function Importar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await accesoLista("clientes", id);
  return <PantallaImportar tipo="clientes" destino={id} volver={`/e/${id}/clientes`} />;
}
