import { NextResponse } from "next/server";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { veAlertas } from "@/lib/alertas-resumen";
import { resumenDeAlertas } from "@/lib/resumen-alertas";

// Los números de los dos íconos de alertas de la barra de arriba y las primeras de cada grupo.
export async function GET(req: Request) {
  const fid = new URL(req.url).searchParams.get("f") ?? "";
  const vacio = { impuestos: { total: 0, urgentes: 0, items: [] }, pendientes: { total: 0, urgentes: 0, items: [] } };
  if (!esUuid(fid)) return NextResponse.json(vacio);
  const { firma, usuario } = await accesoFirma(fid, false);
  if (firma.sin_negocio && !firma.administrador || await soloCliente(fid, usuario.id)) return NextResponse.json(vacio);
  return NextResponse.json(await resumenDeAlertas(fid, usuario.id, veAlertas(firma), new URL(req.url).searchParams.has("fresco")), { headers: { "Cache-Control": "no-store" } });
}
