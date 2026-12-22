import { redirect } from "next/navigation";

// «Pendientes del día» pasó a «Mi agenda» (rediseño del 21-dic-2026): los enlaces guardados siguen sirviendo.
export default async function Auxiliar({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ dia?: string; de?: string }> }) {
  const { fid } = await params;
  const { dia, de } = await searchParams;
  redirect(`/firma/${fid}/mi-agenda?${new URLSearchParams({ ...(dia ? { dia } : {}), ...(de ? { de } : {}) })}`);
}
