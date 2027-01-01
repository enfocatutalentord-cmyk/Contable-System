import { accesoFirma } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { aPdf } from "@/lib/exportar";
import { hoyISO, verFecha } from "@/lib/montos";
import { periodoReporte } from "@/lib/reportes-empire";
import { resumenContable, tablaResumen } from "@/lib/resumen-contable";

// El Resumen de Contabilidad en PDF. Solo quien ve el negocio.
export async function GET(req: Request, { params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const sp = new URL(req.url).searchParams;
  const { firma, usuario } = await accesoFirma(fid, true, true);
  const propia = firma.empresa_propia_id;
  if (!propia) return new Response("Primero hay que preparar la contabilidad de Empire.", { status: 409 });
  const hoy = hoyISO();
  const p = periodoReporte(sp.get("mes") ?? undefined, sp.get("periodo") ?? undefined, hoy);
  const tabla = await conEmpresa(propia, async (tx) => {
    const [e] = await tx<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE id = ${propia}`;
    return tablaResumen(await resumenContable(tx, { desde: p.desde, hasta: p.hasta, hoy }), {
      empresa: e.nombre + (e.rnc ? ` · RNC ${e.rnc}` : ""),
      periodo: `Del ${verFecha(p.desde)} al ${verFecha(p.hasta)} · lo que deben y hay que pagar, al ${verFecha(hoy)}`,
      generado: `Generado por ${usuario.nombre} el ${new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
    });
  });
  return new Response(new Uint8Array(await aPdf(tabla)), {
    headers: {
      "X-Content-Type-Options": "nosniff", "Cache-Control": "private, no-store", "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="resumen-${p.mes}${p.anio ? "-anio" : ""}.pdf"`,
    },
  });
}
