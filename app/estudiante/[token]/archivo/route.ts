import { esUuid } from "@/lib/acceso";
import { archivoDeCertificado } from "@/lib/certificado";
import { nombreSeguro } from "@/lib/documentos";
import { aPdf } from "@/lib/exportar";
import { tablaFactura } from "@/lib/pdf-documentos";
import { archivoDelEstudiante, enEmpresaPublica, estudianteDelEnlace } from "@/lib/talleres-portal";

const noEsta = () => new Response("No disponible. Pida que le envíen su enlace de nuevo.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });

// Lo que baja el estudiante desde su enlace: solo lo suyo.
export async function GET(req: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const sp = new URL(req.url).searchParams;
  const tipo = sp.get("tipo") ?? "", id = sp.get("id") ?? "";
  const yo = await estudianteDelEnlace(token);
  if (!yo || !esUuid(id)) return noEsta();
  const a = await enEmpresaPublica(yo.empresaId, async (tx) => {
    if (tipo === "certificado") {
      const [mio] = await tx`SELECT 1 FROM taller_certificados c JOIN taller_inscripciones i ON i.id = c.inscripcion_id WHERE c.id = ${id} AND i.contacto_id = ${yo.contactoId}`;
      const c = mio ? await archivoDeCertificado(tx, id) : null;
      return c && { ...c, tipo: "application/pdf" };
    }
    if (tipo === "factura") {
      const [mia] = await tx`SELECT 1 FROM taller_pagos p JOIN taller_inscripciones i ON i.id = p.inscripcion_id WHERE p.factura_id = ${id} AND i.contacto_id = ${yo.contactoId}`;
      if (!mia) return null;
      const [e] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${yo.empresaId}`;
      const f = await tablaFactura(tx, id, { empresa: e.nombre + (e.rnc ? ` · RNC ${e.rnc}` : ""), generado: "Copia para el estudiante" });
      return f && { bytes: await aPdf(f[1]), nombre: `${f[0]}.pdf`, tipo: "application/pdf" };
    }
    return archivoDelEstudiante(tx, yo.contactoId, tipo, id);
  });
  if (!a) return noEsta();
  return new Response(new Uint8Array(a.bytes), {
    headers: {
      "Content-Type": a.tipo, "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer", "X-Content-Type-Options": "nosniff",
      "Content-Disposition": `${a.tipo === "application/pdf" || a.tipo.startsWith("image/") ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(nombreSeguro(a.nombre))}`,
    },
  });
}
