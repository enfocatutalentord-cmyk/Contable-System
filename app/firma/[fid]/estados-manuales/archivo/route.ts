import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { archivoEstados } from "@/lib/estados-manuales-archivo";
import { fechaValida } from "@/lib/reportes";

export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const q = new URL(req.url).searchParams;
  const empresaId = q.get("empresa") ?? "", desde = q.get("desde") ?? "", hasta = q.get("hasta") ?? "";
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id) || !esUuid(empresaId) || !fechaValida(desde) || !fechaValida(hasta)) return new Response("No existe", { status: 404 });
  const { empresa } = await exigirPermiso(empresaId, "exportar", "/estados");
  if (empresa.firma_id !== fid) return new Response("No existe", { status: 404 });
  const pdf = q.get("formato") !== "xlsx";
  const r = await archivoEstados(empresa, usuario.nombre, desde, hasta, pdf ? "pdf" : "xlsx");
  if (typeof r === "string") return new Response(r, { status: 400 });
  return new Response(r.datos, {
    headers: {
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${r.nombre}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}
