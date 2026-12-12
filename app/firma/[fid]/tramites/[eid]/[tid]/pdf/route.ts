import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { resumenPdf } from "@/lib/resumen-pdf";
import { cronogramaDeTramite, ETAPAS } from "@/lib/tramites";

const PASO: Record<string, string> = { hecho: "Hecho", en_proceso: "En proceso", espera_cliente: "Esperando su respuesta", pendiente: "Pendiente" };

export async function GET(_: Request, { params }: { params: Promise<{ fid: string; eid: string; tid: string }> }) {
  const { fid, eid, tid } = await params;
  if (!esUuid(eid) || !esUuid(tid)) return new Response("No encontrado", { status: 404 });
  const { empresa, permisos, paraClientes } = await accesoEmpresa(eid);
  if (paraClientes || empresa.firma_id !== fid || !puede(permisos, "exportar")) return new Response("No encontrado", { status: 404 });
  const c = await conEmpresa(eid, (tx) => cronogramaDeTramite(tx, tid, hoyISO()));
  if (!c) return new Response("No encontrado", { status: 404 });
  const pdf = await resumenPdf({ titulo: c.tipo, empresa: c.empresa, estado: c.entregado ? "Entregado" : ETAPAS[c.etapa], entrega: c.entrega, contacto: null,
    generado: `Generado el ${verFecha(hoyISO())}`, pasos: c.pasos.map((p) => ({ texto: p.texto, estado: PASO[p.estado] })) });
  return new Response(new Uint8Array(pdf), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `attachment; filename="tramite-${hoyISO()}.pdf"`, "X-Content-Type-Options": "nosniff" } });
}
