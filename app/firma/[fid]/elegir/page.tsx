import Link from "next/link";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { clientesDeFirma } from "@/lib/firma";
import { PESTANAS_CLIENTE } from "@/lib/pestanas";

export const metadata = { title: "Elige un cliente · Empire Tax & Legal" };

// Se llega aquí al tocar en el menú una pestaña de cliente sin tener ningún cliente abierto: el cliente se elige dentro de la pestaña.
export default async function Elegir({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ a?: string }> }) {
  const { fid } = await params;
  const { a } = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  // El resumen («») llega como «/» en la dirección.
  const pestanas = [...PESTANAS_CLIENTE.flatMap((s) => s.enlaces).map(([r, n]) => [r || "/", n] as const), ["/expediente/legales", "Documentos del cliente"] as const, ["/dgii/fuera-606", "Facturas fuera del 606"] as const];
  const pestana = pestanas.find(([r]) => r === a);
  const ruta = pestana && pestana[0] !== "/" ? pestana[0] : "";
  const titulo = pestana ? pestana[1] : "Elige un cliente";
  return (
    <Pagina migas={[{ texto: "Clientes" }, { texto: titulo }]} titulo={titulo} descripcion="¿De qué cliente?">
      {clientes.length === 0 ? (
        <div className="ui-panel"><Vacio icono="usuarios" titulo="No tienes clientes todavía" /></div>
      ) : (
        <div className="elegir-cliente">
          {clientes.map((c) => (
            <Link key={c.id} className="tarjeta" href={`/e/${c.id}${ruta}`}>
              <strong>{c.nombre}</strong>
              <span className="sub">{c.rnc ?? "Sin RNC"}{c.responsable && ` · ${c.responsable}`}</span>
            </Link>
          ))}
        </div>
      )}
    </Pagina>
  );
}
