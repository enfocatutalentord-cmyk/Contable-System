import { enPartes } from "@/lib/descarga";
import { conEmpresa } from "@/lib/db";
import { enlaceVigente } from "@/lib/mensajes-db";

// El documento final de un trámite, desde el enlace del cronograma: solo cuando ya se le envió al cliente (6b).
const CABECERAS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const e = await enlaceVigente(token);
  if (!e || e.tipo !== "cronograma") return new Response("El enlace venció o no existe.", { status: 404, headers: CABECERAS });
  const d = await conEmpresa(e.empresa_id, async (tx) => (await tx<{ nombre: string; tipo: string; contenido: Buffer }[]>`
    SELECT d.nombre, d.tipo, d.contenido FROM tramites t JOIN documentos d ON d.id = t.entrega_documento_id AND NOT d.eliminado
     WHERE t.id = ${e.ref_id} AND t.entrega_enviada IS NOT NULL`)[0] ?? null);
  if (!d) return new Response("El documento todavía no se ha entregado.", { status: 404, headers: CABECERAS });
  const nombre = d.nombre.normalize("NFD").replace(/[^A-Za-z0-9 ._-]/g, "").slice(0, 100) || "documento.pdf";
  return new Response(enPartes(d.contenido), { headers: { ...CABECERAS, "Content-Type": d.tipo, "Content-Disposition": `inline; filename="${nombre}"` } });
}
