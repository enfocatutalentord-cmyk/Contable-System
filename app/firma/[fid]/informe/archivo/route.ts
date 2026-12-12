import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { archivoInforme } from "@/lib/informe-archivo";
import { fechaValida } from "@/lib/reportes";

export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const q = new URL(req.url).searchParams;
  const empresaId = q.get("empresa") ?? "", cierre = q.get("cierre") ?? "", documento = q.get("doc") === "dictamen" ? "dictamen" as const : "estados" as const;
  const { usuario, firma } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id) || !esUuid(empresaId) || !fechaValida(cierre) || (documento === "dictamen" && !firma.administrador)) return new Response("No existe", { status: 404 });
  const { empresa } = await exigirPermiso(empresaId, "exportar", "/estados");
  if (empresa.firma_id !== fid) return new Response("No existe", { status: 404 });
  const r = await archivoInforme({ empresa, firma: { nombre: firma.nombre, rnc: firma.rnc, empireId: firma.empresa_propia_id }, cierre, documento });
  if (typeof r === "string") return new Response(r, { status: 400 });
  return new Response(Buffer.from(r.datos), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "Content-Disposition": `attachment; filename="${r.nombre}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}
