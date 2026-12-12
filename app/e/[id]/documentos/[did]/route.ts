import { enPartes } from "@/lib/descarga";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { puedeAbrirDocumento } from "@/lib/documentos-permiso";
import { puede } from "@/lib/permisos";

// Descarga de un documento adjunto: la base solo lo entrega si es de la empresa en curso (y, para un cliente, si no es interno).
export async function GET(_: Request, { params }: { params: Promise<{ id: string; did: string }> }) {
  const { id, did } = await params;
  const { permisos, paraClientes, pestanas, empire } = await accesoEmpresa(id);
  if (!esUuid(did) || !puede(permisos, "ver")) return new Response("No encontrado", { status: 404 });
  const [d] = await conEmpresa(id, (tx) => tx<{ nombre: string; tipo: string; contenido: Buffer; entidad: string }[]>`
    SELECT nombre, tipo, contenido, entidad FROM documentos WHERE id = ${did} AND NOT eliminado
       -- 8c: quien entra como cliente solo baja lo suyo y lo que el equipo marcó como visible; el resto del expediente es interno.
       AND (${!paraClientes} OR entidad IN ('empresa', 'notificacion', 'factura_subida', 'formulario', 'pago_impuesto') OR (entidad = 'expediente' AND visible_cliente))`);
  if (!d || (!paraClientes && !empire && !puedeAbrirDocumento(d.entidad, pestanas))) return new Response("No encontrado", { status: 404 });
  return new Response(enPartes(d.contenido), {
    headers: {
      "Content-Type": d.tipo,
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(d.nombre)}`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; img-src 'self' data:",
      "Cache-Control": "private, no-store",
    },
  });
}
