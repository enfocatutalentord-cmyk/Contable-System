// Lee el XML que manda otro sistema: campo «xml» de un formulario con archivo (como lo envía la DGII) o el XML directo en el cuerpo.
import { ErrorServicio, TAMANO_MAXIMO } from "@/lib/ecf-servicios";

export async function xmlDeLaPeticion(req: Request): Promise<string> {
  const tipo = req.headers.get("content-type") ?? "";
  const largo = Number(req.headers.get("content-length") ?? 0);
  if (largo > TAMANO_MAXIMO) throw new ErrorServicio("El archivo es demasiado grande", 413);
  let texto: string;
  if (tipo.includes("multipart/form-data")) {
    const f = await req.formData();
    const x = f.get("xml") ?? [...f.values()].find((v) => typeof v !== "string");
    if (!x) throw new ErrorServicio("Falta el archivo xml", 400);
    if (typeof x !== "string" && x.size > TAMANO_MAXIMO) throw new ErrorServicio("El archivo es demasiado grande", 413);
    texto = typeof x === "string" ? x : await x.text();
  } else {
    texto = await req.text();
  }
  if (!texto.trim()) throw new ErrorServicio("El XML viene vacío", 400);
  if (texto.length > TAMANO_MAXIMO) throw new ErrorServicio("El archivo es demasiado grande", 413);
  return texto;
}

export function respuestaDeError(e: unknown): Response {
  if (e instanceof ErrorServicio) return Response.json({ mensaje: e.message }, { status: e.estado });
  console.error("[fe]", e);
  return Response.json({ mensaje: "No se pudo procesar la solicitud" }, { status: 500 });
}
