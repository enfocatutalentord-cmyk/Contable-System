import { redirect } from "next/navigation";

// «Agenda de citas» pasó a «Mi agenda» (rediseño del 21-dic-2026): los enlaces guardados siguen sirviendo.
export default async function AgendaCitas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ dia?: string; cliente?: string; nueva?: string }> }) {
  const { fid } = await params;
  const { dia, cliente, nueva } = await searchParams;
  if (nueva) redirect(`/firma/${fid}/mi-agenda/asignar?${new URLSearchParams({ tipo: "cita", ...(cliente ? { cliente } : {}) })}`);
  redirect(`/firma/${fid}/mi-agenda${dia ? `?${new URLSearchParams({ dia })}` : ""}`);
}
