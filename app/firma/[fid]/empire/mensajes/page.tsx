import { VistaMensajes } from "../../mensajes/vista";

export const metadata = { title: "Mensajes de cobro · Empire Tax & Legal" };

// Contabilidad Empire (rediseño R2, n.º 6 de la lista): los mensajes de cobro.
export default async function MensajesCobro({ params }: { params: Promise<{ fid: string }> }) {
  return <VistaMensajes fid={(await params).fid} cobro />;
}
