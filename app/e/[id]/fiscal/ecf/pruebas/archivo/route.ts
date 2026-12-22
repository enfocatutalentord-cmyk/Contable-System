import { zipSync, strToU8 } from "fflate";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { puede } from "@/lib/permisos";
import { representacionesImpresas } from "@/lib/ecf-impresa";

// Descarga los XML firmados del set de pruebas: uno (?caso=<id>), solo los resúmenes o facturas de consumo (?grupo=rfce | consumo) o todos en un .zip.
// Se bajan tal cual se firmaron: alterarlos invalida la firma.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos } = await accesoEmpresa(id);
  if (!puede(permisos, "empresa")) return new Response("No existe", { status: 404 });
  const q = new URL(req.url).searchParams;
  const caso = q.get("caso");
  const grupo = q.get("grupo");
  const etapa = q.get("paso") === "4" ? 4 : 2;
  if (grupo === "impresas") {
    const pdfs = await conEmpresa(id, (tx) => representacionesImpresas(tx, id));
    if (!pdfs.length) return new Response("No hay casos", { status: 404 });
    const z = zipSync(Object.fromEntries(pdfs.map((p) => [p.nombre, new Uint8Array(p.pdf)])));
    return new Response(Buffer.from(z), { headers: { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store", "Content-Type": "application/zip", "Content-Disposition": 'attachment; filename="representaciones-impresas.zip"' } });
  }
  const filas = await conEmpresa(id, (tx) => tx<{ id: string; clase: string; tipo: string; archivo: string; xml: string; monto_total: string | null }[]>`
    SELECT id, clase, tipo, archivo, xml, monto_total FROM ecf_set_pruebas WHERE etapa = ${etapa} ORDER BY clase, tipo, encf`);
  const cabeceras = { "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
  if (caso) {
    const f = filas.find((x) => x.id === caso);
    if (!f) return new Response("No existe", { status: 404 });
    return new Response(f.xml, { headers: { ...cabeceras, "Content-Type": "application/xml; charset=utf-8", "Content-Disposition": `attachment; filename="${f.archivo}"` } });
  }
  const elegidas = filas.filter((f) =>
    grupo === "rfce" ? f.clase === "rfce"
    : grupo === "consumo" ? f.clase === "ecf" && f.tipo === "32" && Number(f.monto_total ?? 0) < 250000   // las facturas íntegras que se cargan en el portal
    : true);
  if (!elegidas.length) return new Response("No hay casos", { status: 404 });
  const zip = zipSync(Object.fromEntries(elegidas.map((f) => [f.clase === "rfce" ? `resumenes/${f.archivo}` : `${f.archivo}`, strToU8(f.xml)])));
  const nombre = grupo === "rfce" ? "resumenes-consumo" : grupo === "consumo" ? "facturas-consumo-menores-250mil" : "set-pruebas-ecf";
  return new Response(Buffer.from(zip), { headers: { ...cabeceras, "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${nombre}.zip"` } });
}
