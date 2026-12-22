import { aPdf, aXlsx, type Tabla } from "@/lib/exportar";
import { reporteDeClientes } from "../consulta";

// El reporte de clientes en Excel o PDF, con los mismos filtros de la pantalla.
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const sp = Object.fromEntries(new URL(req.url).searchParams);
  const r = await reporteDeClientes(fid, sp);
  const tabla: Tabla = {
    titulo: `Clientes · ${r.titulo}`, empresa: r.firma.nombre, detalle: `${r.filas.length} clientes`,
    generado: `Generado por ${r.usuario.nombre} el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
    columnas: [{ titulo: "Cliente", ancho: 40 }, { titulo: "RNC", ancho: 18 }, { titulo: r.columna, ancho: 40 }, { titulo: "Responsable", ancho: 22 }],
    filas: r.filas.map((f) => [f.nombre, f.rnc, f.dato, f.responsable]),
  };
  const pdf = sp.formato === "pdf";
  const datos = new Uint8Array(pdf ? await aPdf(tabla) : await aXlsx(tabla));
  return new Response(datos, {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store",
      "Content-Type": pdf ? "application/pdf" : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `${pdf ? "inline" : "attachment"}; filename="clientes-${r.ver}.${pdf ? "pdf" : "xlsx"}"`,
    },
  });
}
