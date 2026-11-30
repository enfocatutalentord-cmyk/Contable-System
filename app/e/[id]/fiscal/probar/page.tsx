import { redirect } from "next/navigation";

// «Probar cálculo» se quitó del sistema (rediseño por menú, entrega A). La dirección queda para quien la tenga guardada.
export default async function Probar({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  redirect(`/e/${id}/fiscal/impuestos`);
}
