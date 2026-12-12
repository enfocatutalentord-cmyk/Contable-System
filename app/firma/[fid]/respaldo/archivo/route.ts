import { accesoFirma } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { conEmpresa } from "@/lib/db";
import { zipDeFirma } from "@/lib/descargar-todo";
import { hoyISO } from "@/lib/montos";

export const maxDuration = 300;

// Todos los datos en un .zip: solo una administradora que ve el negocio y tiene la verificación en dos pasos.
export async function GET(_: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario, firma } = await accesoFirma(fid, true, true);
  if (!usuario.dosPasos) return new Response("Activa la verificación en dos pasos en Mi cuenta.", { status: 403 });
  const propia = firma.empresa_propia_id;
  if (propia) await conEmpresa(propia, (tx) => bitacora(tx, propia, usuario.id, "descarga_de_todos_los_datos", {}));
  return new Response(zipDeFirma(fid), {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="datos-empire-${hoyISO()}.zip"`,
      "Cache-Control": "private, no-store",
    },
  });
}
