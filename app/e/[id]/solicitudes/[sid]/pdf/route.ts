import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { ESTADOS_SOLICITUD } from "@/lib/formularios";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { resumenPdf } from "@/lib/resumen-pdf";

export async function GET(_: Request, { params }: { params: Promise<{ id: string; sid: string }> }) {
  const { id, sid } = await params;
  if (!esUuid(id) || !esUuid(sid)) return new Response("No encontrado", { status: 404 });
  const { empresa, permisos, paraClientes } = await accesoEmpresa(id);
  if (paraClientes || !puede(permisos, "exportar")) return new Response("No encontrado", { status: 404 });
  const [s] = await conEmpresa(id, (tx) => tx<{ titulo: string; estado: string; fecha: string | null; entregada: string | null }[]>`
    SELECT COALESCE(NULLIF(btrim(servicio), ''), left(descripcion, 120)) AS titulo, estado, to_char(fecha_requerida, 'YYYY-MM-DD') AS fecha,
           to_char(entregada_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS entregada FROM solicitudes WHERE id = ${sid}`);
  if (!s) return new Response("No encontrado", { status: 404 });
  const pdf = await resumenPdf({ titulo: s.titulo, empresa: empresa.nombre, estado: ESTADOS_SOLICITUD[s.estado],
    entrega: ["entregada", "descartada", "cancelada"].includes(s.estado) ? null : s.fecha, entregada: s.estado === "entregada" ? s.entregada : null, contacto: null, generado: `Generado el ${verFecha(hoyISO())}`, pasos: [] });
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="solicitud-${hoyISO()}.pdf"`, "X-Content-Type-Options": "nosniff" } });
}
