import { redirect } from "next/navigation";

// «Documentos recibidos» se unió con «Facturas del cliente» en «Facturas y documentos» (rediseño por menú, entrega F).
export default async function DocumentosFirma({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ cliente?: string }>;
}) {
  const { fid } = await params;
  const { cliente } = await searchParams;
  redirect(`/firma/${fid}/facturas-subidas${cliente ? `?${new URLSearchParams({ cliente })}` : ""}`);
}
