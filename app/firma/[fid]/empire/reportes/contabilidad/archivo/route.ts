import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aPdf, aXlsx } from "@/lib/exportar";
import { hoyISO, verFecha } from "@/lib/montos";
import { periodoReporte, reporteEmpire, tablaReporteEmpire } from "@/lib/reportes-empire";

// El reporte de la contabilidad de Empire en Excel o PDF. Solo quien ve el negocio.
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const sp = new URL(req.url).searchParams;
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const propia = firma.empresa_propia_id;
  if (!propia) return new Response("Primero elige la empresa que factura en Contabilidad.", { status: 409 });
  const hoy = hoyISO();
  const p = periodoReporte(sp.get("mes") ?? undefined, sp.get("periodo") ?? undefined, hoy);
  const pdf = sp.get("formato") === "pdf";
  const tabla = await conEmpresa(propia, async (tx) => {
    const [e] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${propia}`;
    const rep = await reporteEmpire(tx, { desde: p.desde, hasta: p.hasta, corte: hoy });
    const ahora = new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
    return tablaReporteEmpire(rep, {
      empresa: e.nombre + (e.rnc ? ` · RNC ${e.rnc}` : ""),
      detalle: `Del ${verFecha(p.desde)} al ${verFecha(p.hasta)} · lo que deben y hay que pagar, al ${verFecha(hoy)}`,
      generado: `Generado por ${usuario.nombre} el ${ahora}`,
    });
  });
  const datos = new Uint8Array(pdf ? await aPdf(tabla) : await aXlsx(tabla));
  return new Response(datos, {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename="reporte-contabilidad-${p.mes}${p.anio ? "-anio" : ""}.${pdf ? "pdf" : "xlsx"}"`,
    },
  });
}
