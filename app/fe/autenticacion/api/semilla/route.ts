// Servicio de autenticación (1 de 2): entrega una semilla para que quien se conecta la firme con su certificado.
import { nuevaSemilla } from "@/lib/ecf-servicios";
import { respuestaDeError } from "../../../leer-xml";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  try {
    return new Response(await nuevaSemilla(), { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) { return respuestaDeError(e); }
}
