import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { puede } from "@/lib/permisos";
import { hojaVacaciones } from "@/lib/vacaciones-hoja";

// Lleva sueldos y cédulas: pide poder descargar y ver los sueldos («empresa»).
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const q = new URL(req.url).searchParams;
  const { usuario } = await accesoFirma(fid, false);
  const empresaId = q.get("empresa") ?? "";
  if (await soloCliente(fid, usuario.id) || !esUuid(empresaId)) return new Response("No existe", { status: 404 });
  const { empresa, permisos } = await exigirPermiso(empresaId, "exportar");
  if (empresa.firma_id !== fid || !puede(permisos, "empresa")) return new Response("No existe", { status: 404 });
  const pdf = q.get("formato") === "pdf";
  const h = await conEmpresa(empresaId, (tx) => hojaVacaciones(tx, { empresaId, empresa: empresa.nombre + (empresa.rnc ? ` · RNC ${empresa.rnc}` : ""), quien: usuario.nombre, pdf, base: q.get("base") === "promedio" ? "promedio" : "ultimo" }));
  return new Response(h.bytes, {
    headers: {
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="Vacaciones_${empresa.rnc ?? "cliente"}.${pdf ? "pdf" : "xlsx"}"`, "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
    },
  });
}
