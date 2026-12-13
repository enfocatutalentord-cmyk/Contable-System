import { PantallaImportar } from "@/app/pantalla-importar";
import { accesoLista } from "@/app/importar-acceso";

export const metadata = { title: "Importar clientes · Empire Tax & Legal" };

export default async function Importar({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoLista("clientes-firma", fid);
  return <PantallaImportar tipo="clientes-firma" destino={fid} volver={`/firma/${fid}/clientes`}
    nota="El que ya está (por su RNC o su nombre) no se duplica. Las condiciones y los precios se ponen en la ficha de cada uno." />;
}
