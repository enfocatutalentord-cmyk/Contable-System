import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aPdf, aXlsx } from "@/lib/exportar";
import { hoyISO, verFecha } from "@/lib/montos";
import { esReporteTaller, REPORTES_TALLER, tablaDeTaller } from "@/lib/talleres-reportes";
import { leerFiltroTaller } from "../consulta";

export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const propia = firma.empresa_propia_id;
  if (!propia) return new Response("Falta preparar la contabilidad de Empire.", { status: 409 });
  const reporte = sp.r ?? "";
  if (!esReporteTaller(reporte)) return new Response("Ese reporte no existe.", { status: 404 });
  const filtro = leerFiltroTaller(sp);
  const tabla = await conEmpresa(propia, async (tx) => {
    const [e] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${propia}`;
    return {
      titulo: `Laboratorio de Imperios · ${REPORTES_TALLER[reporte]}`, empresa: e.nombre + (e.rnc ? ` · RNC ${e.rnc}` : ""),
      detalle: [filtro.desde && `Desde ${verFecha(filtro.desde)}`, filtro.hasta && `Hasta ${verFecha(filtro.hasta)}`].filter(Boolean).join(" · ") || "Todas las fechas",
      generado: `Generado por ${usuario.nombre} el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
      ...await tablaDeTaller(tx, reporte, filtro, hoyISO()),
    };
  });
  const pdf = sp.formato === "pdf";
  return new Response(new Uint8Array(pdf ? await aPdf(tabla) : await aXlsx(tabla)), {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename="talleres-${reporte}.${pdf ? "pdf" : "xlsx"}"`,
    },
  });
}
