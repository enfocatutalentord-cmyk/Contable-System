import { notFound } from "next/navigation";
import { PantallaImportar } from "@/app/pantalla-importar";
import { accesoLista } from "@/app/importar-acceso";
import { esUuid } from "@/lib/acceso";

export const metadata = { title: "Importar empleados · Empire Tax & Legal" };

export default async function Importar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ cliente?: string }> }) {
  const { fid } = await params;
  const { cliente } = await searchParams;
  if (!cliente || !esUuid(cliente)) notFound();
  const { empresa } = await accesoLista("empleados", cliente);
  return <PantallaImportar tipo="empleados" destino={cliente} de={empresa!.nombre} volver={`/firma/${fid}/empleados?cliente=${cliente}`} />;
}
