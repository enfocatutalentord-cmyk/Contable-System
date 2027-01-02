import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { nombreSeguro } from "@/lib/documentos";
import { aPdf } from "@/lib/exportar";
import { tablaFactura } from "@/lib/pdf-documentos";
import { puede } from "@/lib/permisos";
import { clienteEnEmpire } from "@/lib/portal-cliente";

// El PDF de una factura de la firma al cliente: solo las suyas y solo las emitidas.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos, paraClientes, supervision } = await accesoEmpresa(id);
  if (supervision || !paraClientes || !puede(permisos, "exportar")) return new Response("No disponible", { status: 403 });
  const rid = new URL(req.url).searchParams.get("id") ?? "";
  const e = esUuid(rid) ? await clienteEnEmpire(id) : null;
  const f = e && await conEmpresa(e.propia, async (tx) => {
    const [mia] = await tx`SELECT 1 FROM facturas WHERE id = ${rid} AND empresa_id = ${e.propia} AND cliente_id = ${e.clienteId} AND estado = 'emitida' AND NOT anulada`;
    if (!mia) return null;
    const [p] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${e.propia}`;
    const t = await tablaFactura(tx, rid, { empresa: p.nombre + (p.rnc ? ` · RNC ${p.rnc}` : ""), generado: "Copia para el cliente" });
    return t && { nombre: `${t[0]}.pdf`, bytes: await aPdf(t[1]) };
  });
  if (!f) return new Response("Esa factura no está disponible.", { status: 404 });
  return new Response(new Uint8Array(f.bytes), {
    headers: {
      "Content-Type": "application/pdf", "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow",
      "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(nombreSeguro(f.nombre))}`,
    },
  });
}
