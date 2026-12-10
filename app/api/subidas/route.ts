import { usuarioActual } from "@/lib/auth";
import { PARTE } from "@/lib/limites";
import { ErrorSubida, guardarParte } from "@/lib/subidas";

// Recibe una parte de un archivo grande. Solo con la sesión abierta y desde la misma página.
export async function POST(req: Request) {
  const origen = req.headers.get("origin");
  if (origen && new URL(origen).host !== req.headers.get("host")) return new Response("No permitido", { status: 403 });
  const usuario = await usuarioActual();
  if (!usuario) return new Response("Vuelve a entrar.", { status: 401 });
  if (Number(req.headers.get("content-length") ?? 0) > PARTE) return new Response("La parte es demasiado grande.", { status: 413 });
  const q = new URL(req.url).searchParams;
  try {
    await guardarParte(usuario.id, q.get("id") ?? "", Number(q.get("n")), new Uint8Array(await req.arrayBuffer()));
  } catch (e) {
    if (e instanceof ErrorSubida) return new Response(e.message, { status: 400 });
    throw e;
  }
  return new Response(null, { status: 204 });
}
