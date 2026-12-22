// Servicio de autenticación (2 de 2): recibe la semilla firmada y entrega el permiso de acceso (token).
import { validarSemilla } from "@/lib/ecf-servicios";
import { respuestaDeError, xmlDeLaPeticion } from "../../../leer-xml";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    return Response.json(await validarSemilla(await xmlDeLaPeticion(req)), { headers: { "cache-control": "no-store" } });
  } catch (e) { return respuestaDeError(e); }
}
