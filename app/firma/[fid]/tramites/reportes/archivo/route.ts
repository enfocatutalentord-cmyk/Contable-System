import { aXlsx } from "@/lib/exportar";
import { verFecha } from "@/lib/montos";
import { reporteDeTramites, type Filtros } from "../datos";

export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const d = await reporteDeTramites(fid, Object.fromEntries(new URL(req.url).searchParams) as Filtros);
  const contenido = await aXlsx({
    titulo: "Trámites", empresa: d.firma.nombre, detalle: `Del ${verFecha(d.desde)} al ${verFecha(d.hasta)}`, generado: `Generado por ${d.usuario.nombre}`, horizontal: true,
    columnas: [{ titulo: "Cliente" }, { titulo: "Trámite" }, { titulo: "Institución" }, { titulo: "Inicio" }, { titulo: "Entrega" }, { titulo: "Estado" }, { titulo: "Cerrado" }, { titulo: "Responsable" }],
    filas: d.visibles.map((t) => [t.cliente, t.tramite, d.ante(t.institucion), verFecha(t.inicio), verFecha(t.plazo), d.estado(t.etapa), t.cerrado ? verFecha(t.cerrado) : "", t.responsable ?? ""]),
  });
  return new Response(new Uint8Array(contenido), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="tramites_${d.desde}_${d.hasta}.xlsx"`, "Cache-Control": "private, no-store",
    },
  });
}
