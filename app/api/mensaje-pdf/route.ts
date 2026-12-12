import { accesoEmpresa, esUuid, soloCliente } from "@/lib/acceso";
import { armarArchivo, nombreSeguro, type Compartible } from "@/lib/archivo-compartido";
import { conEmpresa } from "@/lib/db";
import { enPartes } from "@/lib/descarga";
import { TIPOS_ARCHIVO } from "@/lib/mensajes";
import { datosDe, ErrorMensaje, type Ref, TIPOS_REF } from "@/lib/mensajes-db";
import { puede } from "@/lib/permisos";

// El archivo que se va a enviar («Enviar el PDF»): el mismo que antes viajaba como enlace. Solo para el equipo con permiso «exportar».
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const empresaId = q.get("empresa") ?? "";
  const tipo = q.get("tipo") as Ref["tipo"];
  const id = q.get("id") ?? "";
  if (!esUuid(empresaId) || !esUuid(id) || !TIPOS_REF.includes(tipo)) return new Response("No válido.", { status: 400 });
  const { empresa, usuario, permisos } = await accesoEmpresa(empresaId);
  if (!puede(permisos, "exportar") || (await soloCliente(empresa.firma_id, usuario.id))) return new Response("Sin permiso.", { status: 403 });
  try {
    const { enlace } = await conEmpresa(empresaId, (tx) => datosDe(tx, empresaId, { tipo, id }));
    const archivo = enlace && TIPOS_ARCHIVO.includes(enlace.tipo)
      ? await armarArchivo({ tipo: enlace.tipo as Compartible["tipo"], empresaId, refId: enlace.refId }) : null;
    if (!archivo) return new Response("El documento ya no está disponible.", { status: 404 });
    return new Response(enPartes(new Uint8Array(archivo.datos)), {
      headers: {
        "Content-Type": archivo.tipo, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
        "X-Nombre": encodeURIComponent(nombreSeguro(archivo.nombre)), "Content-Disposition": `attachment; filename="${nombreSeguro(archivo.nombre)}"`,
      },
    });
  } catch (e) {
    if (e instanceof ErrorMensaje) return new Response(e.message, { status: 404 });
    throw e;
  }
}
