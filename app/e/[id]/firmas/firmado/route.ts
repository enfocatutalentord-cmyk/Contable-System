import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { enPartes } from "@/lib/descarga";
import { nombreSeguro } from "@/lib/documentos";
import { archivoDe } from "@/lib/firma-digital";
import { puede } from "@/lib/permisos";

// La copia firmada, desde la aplicación del cliente.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, paraClientes, supervision } = await accesoEmpresa(id);
  if (supervision || !paraClientes || !puede(permisos, "exportar")) return new Response("No disponible", { status: 403 });
  const rid = new URL(req.url).searchParams.get("id") ?? "";
  const a = esUuid(rid) ? await conEmpresa(id, (tx) => archivoDe(tx, rid, "firmado")) : null;
  if (!a) return new Response("Ese documento no está disponible.", { status: 404 });
  return new Response(enPartes(a.bytes), {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nombreSeguro(`${a.titulo} (firmado).pdf`))}`,
    },
  });
}
