import { VistaMensajes } from "./vista";

export const metadata = { title: "Mensajes predeterminados · Empire Tax & Legal" };

export default async function Mensajes({ params }: { params: Promise<{ fid: string }> }) {
  return <VistaMensajes fid={(await params).fid} cobro={false} />;
}
