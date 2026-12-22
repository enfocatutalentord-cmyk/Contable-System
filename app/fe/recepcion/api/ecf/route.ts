// Servicio de recepción: otros emisores nos envían sus e-CF y respondemos con el acuse de recibo (ARECF).
import { recibirEcf, tokenValido } from "@/lib/ecf-servicios";
import { respuestaDeError, xmlDeLaPeticion } from "../../../leer-xml";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    if (!(await tokenValido(req.headers.get("authorization")))) return Response.json({ mensaje: "Falta el permiso de acceso o venció" }, { status: 401 });
    const acuse = await recibirEcf(await xmlDeLaPeticion(req));
    return new Response(acuse.xml, { headers: { "content-type": "application/xml; charset=utf-8", "cache-control": "no-store" } });
  } catch (e) { return respuestaDeError(e); }
}
