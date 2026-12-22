import { VistaTareas, type FiltrosTareas } from "./vista";

export const metadata = { title: "Tareas del mes · Empire Tax & Legal" };

export default async function Tareas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<FiltrosTareas> }) {
  return <VistaTareas fid={(await params).fid} sp={await searchParams} seccion="firma" />;
}
