// La plantilla vacía o, con ?datos=1, la lista actual en las mismas columnas.
import { accesoLista } from "@/app/importar-acceso";
import { accesoEmpresa, esUuid } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { esLista, LISTAS, libroDeLista, type Valores } from "@/lib/importar";
import { datosDeLista } from "@/lib/importar-db";
import { datosClientesFirma } from "@/lib/importar-firma";
import { hoyISO } from "@/lib/montos";
import { puede } from "@/lib/permisos";

export async function GET(req: Request, { params }: { params: Promise<{ tipo: string }> }) {
  const { tipo } = await params;
  const sp = new URL(req.url).searchParams;
  const destino = sp.get("de") ?? "", datos = sp.get("datos") === "1";
  if (!esLista(tipo) || !esUuid(destino)) return new Response("No encontrado", { status: 404 });
  let filas: Valores[] = [];
  const acceso = await accesoLista(tipo, destino);
  if (datos && acceso.tipo === "clientes-firma") {
    const clientes = (await clientesDeFirma(destino, acceso.usuario.id, acceso.firma!.administrador)).filter((c) => !c.propia);
    filas = await datosClientesFirma(clientes.map((c) => c.id));
  } else if (datos && acceso.tipo !== "clientes-firma") {
    if (!puede((await accesoEmpresa(destino)).permisos, "exportar")) return new Response("Tu perfil no permite descargar.", { status: 403 });
    filas = await conEmpresa(destino, (tx) => datosDeLista(tx, acceso.tipo));
  }
  const nombre = `${datos ? "lista" : "plantilla"}-${tipo}${datos ? `-${hoyISO()}` : ""}.xlsx`;
  return new Response(new Uint8Array(await libroDeLista(tipo, filas)), {
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": `attachment; filename="${nombre}"`, "X-Content-Type-Options": "nosniff" },
  });
}
