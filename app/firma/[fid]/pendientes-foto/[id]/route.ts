import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { veAlertas } from "@/lib/alertas-resumen";
import { db } from "@/lib/db";

// La constancia de un pendiente terminado a mano: la ve quien lo terminó y la administración.
export async function GET(_: Request, { params }: { params: Promise<{ fid: string; id: string }> }) {
  const { fid, id } = await params;
  const { usuario, firma } = await accesoFirma(fid, false);
  if (!esUuid(id) || await soloCliente(fid, usuario.id)) return new Response("No existe.", { status: 404 });
  const [r] = await db()<{ foto: Buffer | null; foto_tipo: string | null }[]>`
    SELECT foto, foto_tipo FROM pendientes_terminados WHERE id = ${id} AND firma_id = ${fid} AND (${veAlertas(firma)} OR usuario_id = ${usuario.id})`;
  if (!r?.foto) return new Response("No existe.", { status: 404 });
  return new Response(new Uint8Array(r.foto), { headers: { "Content-Type": r.foto_tipo!, "Content-Disposition": "inline", "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store" } });
}
