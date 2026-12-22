import { soloCliente } from "@/lib/acceso";
import { aPdf, aXlsx } from "@/lib/exportar";
import { verFecha } from "@/lib/montos";
import { tablaTareas } from "@/lib/tareas-reporte";
import { consultaReporte } from "../consulta";

// El reporte de tareas en Excel o PDF, con los mismos filtros de la pantalla.
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const { firma, usuario, hoy, desde, hasta, filas } = await consultaReporte(fid, sp);
  if (await soloCliente(fid, usuario.id)) return new Response("Solo para el equipo de la firma.", { status: 403 });
  const tabla = tablaTareas(filas, {
    empresa: firma.nombre, detalle: `Del ${verFecha(desde)} al ${verFecha(hasta)}`,
    generado: `Generado por ${usuario.nombre} el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
  }, hoy);
  const pdf = sp.formato === "pdf";
  const datos = new Uint8Array(pdf ? await aPdf(tabla) : await aXlsx(tabla));
  return new Response(datos, {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename="tareas-${desde}-${hasta}.${pdf ? "pdf" : "xlsx"}"`,
    },
  });
}
