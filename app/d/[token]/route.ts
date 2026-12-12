import { armarArchivo, nombreSeguro } from "@/lib/archivo-compartido";
import { enPartes } from "@/lib/descarga";
import { enlaceVigente } from "@/lib/mensajes-db";

// Descarga sin sesión desde el enlace seguro de WhatsApp (bloque 3c). El enlace vale 30 días y se puede retirar antes; solo se
// guarda su hash. Entrega un único documento: la factura, la propuesta o el PDF subido (como la notificación de pago).

const CABECERAS = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow", "Referrer-Policy": "no-referrer" };

function aviso(estado: number, texto: string) {
  const html = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Documento</title><style>body{font-family:system-ui,sans-serif;background:#F6F3EC;color:#1d1d1b;margin:0;padding:48px 16px}
main{max-width:480px;margin:auto;background:#fff;border-top:4px solid #B88A40;border-radius:8px;padding:24px}h1{color:#003D19;font-size:1.3rem;margin-top:0}</style>
</head><body><main><h1>No se puede abrir este documento</h1><p>${texto}</p></main></body></html>`;
  return new Response(html, { status: estado, headers: { ...CABECERAS, "Content-Type": "text/html; charset=utf-8" } });
}

export async function GET(_: Request, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const e = await enlaceVigente(token);
  if (!e) return aviso(404, "El enlace venció, fue retirado o no existe. Pida que se lo envíen de nuevo.");
  if (e.tipo === "cronograma") return aviso(404, "Este enlace es del cronograma de un trámite: ábralo desde el mensaje que recibió.");
  const archivo = await armarArchivo({ tipo: e.tipo, empresaId: e.empresa_id, refId: e.ref_id });
  if (!archivo) return aviso(404, "El documento ya no está disponible. Pida que se lo envíen de nuevo.");
  return new Response(enPartes(new Uint8Array(archivo.datos)), {
    headers: { ...CABECERAS, "Content-Type": archivo.tipo, "Content-Disposition": `inline; filename="${nombreSeguro(archivo.nombre)}"` },
  });
}
