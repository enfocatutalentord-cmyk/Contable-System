import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { enPartes } from "@/lib/descarga";
import { nombreSeguro } from "@/lib/documentos";
import { comprobanteAvisado } from "@/lib/portal-cliente";
import { puedeVer } from "@/lib/pestanas";

// El comprobante que mandó un cliente, para quien confirma los pagos.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { pestanas, paraClientes, supervision } = await accesoEmpresa(id);
  if (supervision || paraClientes || !puedeVer(pestanas, "/cobros")) return new Response("No disponible", { status: 403 });
  const rid = new URL(req.url).searchParams.get("id") ?? "";
  const a = esUuid(rid) ? await conEmpresa(id, (tx) => comprobanteAvisado(tx, rid)) : null;
  if (!a) return new Response("No existe", { status: 404 });
  return new Response(enPartes(a.bytes), {
    headers: {
      "Content-Type": a.tipo, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nombreSeguro(a.nombre))}`,
    },
  });
}
