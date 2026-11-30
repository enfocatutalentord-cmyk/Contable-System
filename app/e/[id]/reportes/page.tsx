import { redirect } from "next/navigation";

// El «Centro de reportes» se quitó del sistema (rediseño por menú, entrega A): repetía lo que ya está en Estados financieros y en
// Reportes DGII. La dirección queda para quien la tenga guardada.
export default async function Reportes({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/e/${id}/estados`);
}
