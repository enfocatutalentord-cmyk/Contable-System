import { after, NextResponse } from "next/server";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { avisoDeAgenda } from "@/lib/agenda-aviso";
import { anotarRecordatorios, avisosDesde } from "@/lib/avisos";
import { enviarAvisosPendientes } from "@/lib/push";
import { hoyISO } from "@/lib/montos";

// Lo que asignaron a la persona desde `desde` y cuántos pendientes tiene abiertos hoy: lo pide la barra de arriba cada pocos segundos.
export async function GET(req: Request) {
  const u = new URL(req.url);
  const fid = u.searchParams.get("f") ?? "";
  const vacio = { ahora: new Date().toISOString(), nuevas: [], abiertas: 0, avisos: [] };
  if (!esUuid(fid)) return NextResponse.json(vacio);
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) return NextResponse.json(vacio);
  const d = new Date(u.searchParams.get("desde") ?? "");
  const desde = Number.isNaN(d.getTime()) ? new Date() : d;
  await anotarRecordatorios(fid).catch((e) => console.error(e));
  // De paso, lo que falte por salir a los celulares.
  after(() => enviarAvisosPendientes().catch((e) => console.error(e)));
  const [agenda, avisos] = await Promise.all([avisoDeAgenda(fid, usuario.id, desde, hoyISO()), avisosDesde(fid, usuario.id, desde)]);
  return NextResponse.json({ ...agenda, avisos }, { headers: { "Cache-Control": "no-store" } });
}
