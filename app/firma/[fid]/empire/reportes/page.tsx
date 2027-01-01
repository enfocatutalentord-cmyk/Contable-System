import Link from "next/link";
import { Pagina } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { REPORTES } from "../../negocio/comun";

export const metadata = { title: "Reportes · Empire Tax & Legal" };

// Una sola opción «Reportes» (fase 2, entrega 9): junta el reporte de la contabilidad y los reportes del negocio, cada uno en su cuadrito.
const QUE: Record<keyof typeof REPORTES, string> = {
  resumen: "Ingresos, gastos, utilidad y descuentos", gastos: "Mes por mes y contra el presupuesto", ingresos: "Por servicio y por cliente",
  descuentos: "Cuánto se ha rebajado y a quién", cobros: "Facturado, cobrado, pendiente y suspensiones", clientes: "Activos, nuevos e inactivos",
  origen: "Por dónde llegan y quién refiere", solicitudes: "Lo atendido y lo atrasado", agenda: "Lo hecho por cada persona", mensajes: "Lo enviado",
  impuestos: "Declaraciones a tiempo", trabajo: "Rentabilidad y trabajo de cada cliente",
};

export default async function Reportes({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  await accesoFirma(fid, true, true);
  const cuadros = [
    { href: `/firma/${fid}/empire/reportes/contabilidad`, titulo: "Contabilidad", texto: "Quiénes deben, qué hay que pagar, gastos, bancos, estados y la revisión de asientos" },
    ...(Object.keys(REPORTES) as (keyof typeof REPORTES)[]).map((r) => ({
      href: `/firma/${fid}/negocio${REPORTES[r][0]}`, titulo: r === "resumen" ? "Resumen del negocio" : REPORTES[r][1], texto: QUE[r],
    })),
  ];
  return (
    <Pagina migas={[{ texto: "Contabilidad" }, { texto: "Reportes" }]} titulo="Reportes" descripcion="Todos los reportes en un solo lugar. Toca uno para abrirlo.">
      <div style={{ display: "grid", gap: 12, gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))" }}>
        {cuadros.map((c) => (
          <Link key={c.href} href={c.href} className="ui-panel" style={{ padding: 16, textDecoration: "none", color: "inherit", display: "block" }}>
            <strong style={{ display: "block", marginBottom: 4 }}>{c.titulo}</strong>
            <span className="sub">{c.texto}</span>
          </Link>
        ))}
      </div>
    </Pagina>
  );
}
