import Link from "next/link";
import { notFound } from "next/navigation";
import { Pagina } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { puedeVer } from "@/lib/pestanas";
import { PestanasFacturacion } from "../../facturacion-pestanas";

export const metadata = { title: "Configuración de facturación · Empire Tax & Legal" };

// Lo que se prepara una vez o cada mes para que facturar sea rápido (rediseño, entrega 10).
export default async function ConfiguracionFacturacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { empire, pestanas } = await accesoEmpresa(id);
  if (!empire) notFound();
  const lista: [string, string, string, string][] = [
    ["Catálogo de servicios", "Servicios, precios por categoría y lista de precios", "/servicios", "/servicios"],
    ["Igualas del mes", "Las facturas fijas de cada mes: revisar, emitir y cobrar", "/igualas", "/igualas"],
    ["Precios por cliente", "Precios acordados por un tiempo", "/igualas/precios", "/igualas"],
    ["Clientes de la facturación", "Datos fiscales y condiciones de a quién se factura", "/clientes", "/clientes"],
    ["Facturas recurrentes", "Las que se repiten cada cierto tiempo", "/recurrentes", "/recurrentes"],
    ["Rangos de comprobantes", "Los NCF autorizados y cuántos quedan", "/comprobantes", "/comprobantes"],
    ["Factura electrónica", "Cómo va y cómo registrar una e-CF emitida fuera", "/facturas/electronica", "/facturas"],
  ];
  return (
    <Pagina migas={[{ texto: "Facturación" }, { texto: "Configuración" }]} titulo="Configuración de facturación">
      <PestanasFacturacion id={id} actual="config" pestanas={pestanas} />
      <div className="ui-tarjetas">
        {lista.filter(([, , , p]) => puedeVer(pestanas, p)).map(([nombre, nota, ruta]) => (
          <Link key={ruta} className="ui-tarjeta" href={`/e/${id}${ruta}`}><strong>{nombre}</strong><span className="sub">{nota}</span></Link>
        ))}
      </div>
    </Pagina>
  );
}
