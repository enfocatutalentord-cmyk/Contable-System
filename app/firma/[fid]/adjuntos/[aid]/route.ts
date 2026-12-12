import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { leerAdjunto } from "@/lib/adjuntos-agenda";
import { enPartes } from "@/lib/descarga";
import { clientesDeFirma } from "@/lib/firma";

export async function GET(_: Request, { params }: { params: Promise<{ fid: string; aid: string }> }) {
  const { fid, aid } = await params;
  const { usuario, firma } = await accesoFirma(fid, false);
  if (!esUuid(aid) || await soloCliente(fid, usuario.id)) return new Response("No existe.", { status: 404 });
  const empresas = (await clientesDeFirma(fid, usuario.id, firma.administrador)).map((c) => c.id);
  const a = await leerAdjunto({ firmaId: fid, usuarioId: usuario.id, administrador: firma.administrador, empresas }, aid);
  if (!a) return new Response("No existe.", { status: 404 });
  const enLinea = a.tipo === "application/pdf" || a.tipo.startsWith("image/");
  return new Response(enPartes(new Uint8Array(a.contenido)), { headers: {
    "Content-Type": a.tipo, "Content-Disposition": `${enLinea ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.nombre)}`,
    "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
  } });
}
