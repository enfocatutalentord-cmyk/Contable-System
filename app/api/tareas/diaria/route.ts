// Tarea de cada madrugada (vercel.json › crons, 10:00 UTC = 6:00 a. m. en República Dominicana): prepara las igualas que tocan hoy y manda los mensajes automáticos.
// Vercel la llama con Authorization: Bearer <CRON_SECRET>. Sin esa variable no corre y las igualas se preparan cuando alguien entra.
import { timingSafeEqual } from "node:crypto";
import type { NextRequest } from "next/server";
import { generarTodas } from "@/lib/generar-igualas";
import { mensajesDelDia } from "@/lib/mensajes-diarios";
import { hoyISO } from "@/lib/montos";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function autorizada(req: NextRequest): boolean {
  const clave = process.env.CRON_SECRET;
  if (!clave) return false;
  const a = Buffer.from(req.headers.get("authorization") ?? "");
  const b = Buffer.from(`Bearer ${clave}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function GET(req: NextRequest) {
  if (!autorizada(req)) return Response.json({ error: "unauthorized" }, { status: 401 });
  const igualas = await generarTodas(hoyISO());
  return Response.json({ ...igualas, mensajes: await mensajesDelDia(hoyISO()) });
}
