// Servicio de aprobación comercial: el comprador nos manda si aceptó o rechazó un e-CF que emitimos (ACECF).
import { recibirAprobacion, tokenValido } from "@/lib/ecf-servicios";
import { respuestaDeError, xmlDeLaPeticion } from "../../../leer-xml";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    if (!(await tokenValido(req.headers.get("authorization")))) return Response.json({ mensaje: "Falta el permiso de acceso o venció" }, { status: 401 });
    await recibirAprobacion(await xmlDeLaPeticion(req));
    return Response.json({ mensaje: "Aprobación comercial recibida" }, { headers: { "cache-control": "no-store" } });
  } catch (e) { return respuestaDeError(e); }
}
