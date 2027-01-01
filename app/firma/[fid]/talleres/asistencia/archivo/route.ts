import { zipSync } from "fflate";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { archivoDeCertificado } from "@/lib/certificado";
import { conEmpresa } from "@/lib/db";
import { nombreSeguro } from "@/lib/documentos";

// Descargas del Laboratorio (entrega 16): el formato de una tarea, un trabajo, su corrección, todo un grupo o un certificado.

type Archivo = { bytes: Uint8Array; nombre: string; tipo: string };

export async function GET(pedido: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma } = await accesoFirma(fid, true, true);
  const url = new URL(pedido.url);
  const id = url.searchParams.get("id") ?? "";
  const tipo = url.searchParams.get("tipo");
  const empresaId = firma.empresa_propia_id;
  if (!empresaId || !esUuid(id)) return new Response("No existe", { status: 404 });
  const archivo = await conEmpresa(empresaId, async (tx): Promise<Archivo | null> => {
    if (tipo === "certificado") {
      const c = await archivoDeCertificado(tx, id);
      return c && { ...c, tipo: "application/pdf" };
    }
    if (tipo === "formato") {
      const [f] = await tx<Archivo[]>`SELECT archivo AS bytes, archivo_nombre AS nombre, archivo_tipo AS tipo FROM taller_tarea_formatos WHERE id = ${id} AND archivo IS NOT NULL`;
      return f ?? null;
    }
    if (tipo === "entrega" || tipo === "corregido") {
      const [f] = tipo === "entrega"
        ? await tx<Archivo[]>`SELECT archivo AS bytes, nombre, tipo FROM tarea_entregas WHERE id = ${id}`
        : await tx<Archivo[]>`SELECT corregido AS bytes, corregido_nombre AS nombre, corregido_tipo AS tipo FROM tarea_entregas WHERE id = ${id} AND corregido IS NOT NULL`;
      return f ?? null;
    }
    if (tipo === "grupo") {
      const filas = await tx<{ bytes: Buffer; nombre: string; quien: string }[]>`
        SELECT e.archivo AS bytes, e.nombre, COALESCE(c.nombre, 'Equipo ' || e.equipo) AS quien
          FROM tarea_entregas e LEFT JOIN taller_inscripciones i ON i.id = e.inscripcion_id LEFT JOIN taller_contactos c ON c.id = i.contacto_id
         WHERE e.edicion_tarea_id = ${id} ORDER BY 3`;
      if (!filas.length) return null;
      const zip = zipSync(Object.fromEntries(filas.map((f, n) => [`${n + 1} - ${nombreSeguro(f.quien)} - ${nombreSeguro(f.nombre)}`, new Uint8Array(f.bytes)])));
      return { bytes: zip, nombre: "Trabajos del grupo.zip", tipo: "application/zip" };
    }
    return null;
  });
  if (!archivo) return new Response("No existe", { status: 404 });
  const enPantalla = !url.searchParams.get("descargar") && (archivo.tipo === "application/pdf" || archivo.tipo.startsWith("image/"));
  return new Response(new Uint8Array(archivo.bytes), {
    headers: {
      "Content-Type": archivo.tipo, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${enPantalla ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nombreSeguro(archivo.nombre))}`,
    },
  });
}
