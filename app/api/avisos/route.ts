import { NextResponse } from "next/server";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { avisosSinVer, marcarAvisosVistos, ultimosAvisos } from "@/lib/avisos";

// La campanita: cuántos avisos no ha visto la persona y los últimos; con POST quedan vistos. Siempre solo los suyos.
async function quien(req: Request) {
  const fid = new URL(req.url).searchParams.get("f") ?? "";
  if (!esUuid(fid)) return null;
  const { usuario } = await accesoFirma(fid, false);
  return (await soloCliente(fid, usuario.id)) ? null : { fid, usuario: usuario.id };
}

export async function GET(req: Request) {
  const q = await quien(req);
  if (!q) return NextResponse.json({ nuevos: 0, ultimos: [] });
  const [nuevos, ultimos] = await Promise.all([avisosSinVer(q.fid, q.usuario), ultimosAvisos(q.fid, q.usuario, 8)]);
  return NextResponse.json({ nuevos, ultimos }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  // Solo desde el propio sistema.
  const origen = req.headers.get("origin");
  if (origen && new URL(origen).host !== req.headers.get("host")) return new NextResponse(null, { status: 403 });
  const q = await quien(req);
  if (q) await marcarAvisosVistos(q.fid, q.usuario);
  return NextResponse.json({ ok: true });
}
