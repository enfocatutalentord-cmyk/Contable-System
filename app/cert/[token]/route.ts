import { archivoDeCertificado, certificadoPublico } from "@/lib/certificado";
import { conEmpresa, db } from "@/lib/db";
import { nombreSeguro } from "@/lib/documentos";

// El certificado desde el enlace que recibe el estudiante (sin sesión). Solo se guarda el código del enlace en forma de huella.
export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const c = await certificadoPublico(db() as never, token);
  const a = c && (await conEmpresa(c.empresa_id, (tx) => archivoDeCertificado(tx, c.id)));
  if (!a) return new Response("Este enlace ya no sirve. Pida que le envíen el certificado de nuevo.", { status: 404, headers: { "Content-Type": "text/plain; charset=utf-8" } });
  return new Response(new Uint8Array(a.bytes), {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nombreSeguro(a.nombre))}`,
    },
  });
}
