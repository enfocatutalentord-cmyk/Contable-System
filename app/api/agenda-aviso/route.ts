import { NextResponse } from "next/server";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { avisoDeAgenda } from "@/lib/agenda-aviso";
import { hoyISO } from "@/lib/montos";

// Lo que asignaron a la persona desde `desde` y cuántos pendientes tiene abiertos hoy: lo pide la barra de arriba cada pocos segundos.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const fid = u.searchParams.get("f") ?? "";
  const vacio = { ahora: new Date().toISOString(), nuevas: [], abiertas: 0 };
  if (!esUuid(fid)) return NextResponse.json(vacio);
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) return NextResponse.json(vacio);
  const d = new Date(u.searchParams.get("desde") ?? "");
  const desde = Number.isNaN(d.getTime()) ? new Date() : d;
  return NextResponse.json(await avisoDeAgenda(fid, usuario.id, desde, hoyISO()), { headers: { "Cache-Control": "no-store" } });
}
