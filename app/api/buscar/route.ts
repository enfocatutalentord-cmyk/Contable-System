import { NextResponse } from "next/server";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { buscar, leerConsulta } from "@/lib/buscar";
import { clientesDeFirma } from "@/lib/firma";

// Buscador de la barra de arriba. Solo busca entre lo que la persona ya puede ver; los usuarios de clientes no lo tienen.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const fid = url.searchParams.get("f") ?? "";
  const q = leerConsulta(url.searchParams.get("q"));
  if (!esUuid(fid) || !q) return NextResponse.json({ resultados: [] }, { headers: { "Cache-Control": "no-store" } });
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) return NextResponse.json({ resultados: [] }, { headers: { "Cache-Control": "no-store" } });
  const clientes = await clientesDeFirma(fid, usuario.id, firma.administrador);
  const resultados = await buscar(fid, clientes, q);
  return NextResponse.json({ resultados }, { headers: { "Cache-Control": "no-store" } });
}
