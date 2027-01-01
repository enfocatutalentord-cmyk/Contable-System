import { redirect } from "next/navigation";

// Fase 2, entrega 12: hay un solo generador de documentos; estas direcciones llevan a él.
export default async function Pantalla({ params }: { params: Promise<{ fid: string }> }) {
  redirect(`/firma/${(await params).fid}/plantillas`);
}
