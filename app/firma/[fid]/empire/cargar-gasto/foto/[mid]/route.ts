import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";

// La foto de un gasto personal: solo para quien administra y ve el negocio.
export async function GET(_: Request, { params }: { params: Promise<{ fid: string; mid: string }> }) {
  const { fid, mid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  if (!firma.empresa_propia_id || !esUuid(mid)) return new Response("No encontrado", { status: 404 });
  const [f] = await conEmpresa(firma.empresa_propia_id, (tx) => tx<{ nombre: string; tipo: string; contenido: Buffer }[]>`
    SELECT nombre, tipo, contenido FROM fotos_personales WHERE movimiento_id = ${mid}`);
  if (!f) return new Response("No encontrado", { status: 404 });
  return new Response(new Uint8Array(f.contenido), {
    headers: {
      "Content-Type": f.tipo, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(f.nombre)}`,
      "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:", "Cache-Control": "private, no-store",
    },
  });
}
