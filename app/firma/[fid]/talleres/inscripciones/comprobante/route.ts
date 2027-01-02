import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { nombreSeguro } from "@/lib/documentos";

// El comprobante que subió un estudiante, para mirarlo antes de confirmar.
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  const id = new URL(req.url).searchParams.get("id") ?? "";
  const propia = firma.empresa_propia_id;
  const a = propia && esUuid(id) ? await conEmpresa(propia, async (tx) => (await tx<{ archivo: Buffer; nombre: string; tipo: string }[]>`
    SELECT archivo, archivo_nombre AS nombre, archivo_tipo AS tipo FROM taller_avisos_pago WHERE id = ${id}`)[0]) : null;
  if (!a) return new Response("No existe.", { status: 404 });
  return new Response(new Uint8Array(a.archivo), {
    headers: {
      "Content-Type": a.tipo, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nombreSeguro(a.nombre))}`,
    },
  });
}
