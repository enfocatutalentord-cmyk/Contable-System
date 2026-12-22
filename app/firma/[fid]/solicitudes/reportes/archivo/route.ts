import { aXlsx } from "@/lib/exportar";
import { verFecha } from "@/lib/montos";
import { reporteDeSolicitudes, type Filtros } from "../datos";

export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const d = await reporteDeSolicitudes(fid, Object.fromEntries(new URL(req.url).searchParams) as Filtros);
  const contenido = await aXlsx({
    titulo: "Solicitudes", empresa: d.firma.nombre, detalle: `Del ${verFecha(d.desde)} al ${verFecha(d.hasta)}`, generado: `Generado por ${d.usuario.nombre}`, horizontal: true,
    columnas: [{ titulo: "Cliente" }, { titulo: "Solicitud" }, { titulo: "Recibida" }, { titulo: "Estado" }, { titulo: "Responsable" }, { titulo: "Cobro" }, { titulo: "Facturado", num: true }, { titulo: "Saldo", num: true }],
    filas: d.visibles.map((s) => [s.cliente, s.solicitud, verFecha(s.recibida), d.estadoTexto(s.estado), s.responsable ?? "", s.cobro === "iguala" ? "Iguala" : s.cobro === "pago" ? "De pago" : "", s.total ?? "", s.saldo ?? ""]),
    totales: ["Total", "", "", "", "", "", d.totales.total, d.totales.saldo],
  });
  return new Response(new Uint8Array(contenido), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="solicitudes_${d.desde}_${d.hasta}.xlsx"`, "Cache-Control": "private, no-store",
    },
  });
}
