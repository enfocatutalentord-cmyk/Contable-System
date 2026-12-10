import { enPartes } from "@/lib/descarga";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { formatoArchivo } from "@/lib/formatos";

// Bajar un formato guardado. Solo el equipo de la firma; siempre como descarga.
export async function GET(_: Request, { params }: { params: Promise<{ fid: string; forid: string }> }) {
  const { fid, forid } = await params;
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id) || !esUuid(forid)) return new Response("No existe", { status: 404 });
  const f = await formatoArchivo(fid, forid);
  if (!f) return new Response("No existe", { status: 404 });
  return new Response(enPartes(f.archivo), {
    headers: {
      "Content-Type": f.tipo, "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(f.nombre)}`,
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}
