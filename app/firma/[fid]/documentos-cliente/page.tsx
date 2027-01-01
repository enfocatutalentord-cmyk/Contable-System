import { redirect } from "next/navigation";
import { esUuid } from "@/lib/acceso";

// Fase 2, entrega 12: los documentos de un cliente se ven en su ficha.
export default async function Pantalla({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ empresa?: string }> }) {
  const { empresa } = await searchParams;
  redirect(esUuid(empresa ?? "") ? `/e/${empresa}/expediente` : `/firma/${(await params).fid}/clientes`);
}
