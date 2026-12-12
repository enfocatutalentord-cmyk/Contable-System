import { FormatosPorGrupo, type Busqueda } from "../plantillas/por-grupo";

export const metadata = { title: "Cartas · Empire Tax & Legal" };

export default async function Pantalla({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<Busqueda> }) {
  return <FormatosPorGrupo fid={(await params).fid} grupo="cartas" sp={await searchParams} />;
}
