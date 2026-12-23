import { aPdf, aXlsx, type Tabla } from "@/lib/exportar";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { consultaReporte } from "../consulta";

// El reporte de facturación en Excel o PDF, con los mismos filtros de la pantalla.
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const r = await consultaReporte(id, sp);
  if (!puede(r.permisos, "exportar")) return new Response("Sin permiso para descargar.", { status: 403 });
  if (!r.reporte || !r.resultado) return new Response("Reporte no encontrado.", { status: 404 });
  const tabla: Tabla = {
    titulo: r.reporte.nombre, empresa: r.empresa.nombre,
    detalle: ["anticipos", "promesas"].includes(r.reporte.clave) ? `Al ${verFecha(r.hoy)}` : `Del ${verFecha(r.filtro.desde)} al ${verFecha(r.filtro.hasta)}`,
    generado: `Generado por ${r.usuario.nombre} el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
    columnas: r.resultado.columnas.map((c) => ({ titulo: c.titulo, num: c.num, ancho: c.ancho })),
    filas: r.resultado.filas,
  };
  const pdf = sp.formato === "pdf";
  const datos = new Uint8Array(pdf ? await aPdf(tabla) : await aXlsx(tabla));
  return new Response(datos, {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename="${r.reporte.clave}.${pdf ? "pdf" : "xlsx"}"`,
    },
  });
}
