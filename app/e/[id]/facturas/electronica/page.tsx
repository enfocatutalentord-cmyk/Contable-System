import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { certificadosDeEmpresa } from "@/lib/ecf-emision";
import { hoyISO, verFecha } from "@/lib/montos";
import { dondeEmiteEcf, emisorEcf } from "@/lib/ventas";

export const metadata = { title: "Factura electrónica · Empire Tax & Legal" };

// Sección «en construcción» (ajustes del 11-dic-2026, entrega 7c): dice qué hay listo para emitir e-CF desde Facturación y qué falta.
// No envía nada a la DGII.
export default async function FacturaElectronicaDeFacturacion({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { empire } = await accesoEmpresa(id);
  if (!empire) notFound();
  const hoy = hoyISO();
  const { emisor, certificado, rangos } = await conEmpresa(id, async (tx) => ({
    emisor: await emisorEcf(tx, id),
    certificado: (await certificadosDeEmpresa(tx)).find((c) => c.principal && c.vence >= hoy) ?? null,
    rangos: (await tx<{ tipo: string }[]>`
      SELECT DISTINCT tipo FROM secuencias_ncf WHERE activa AND tipo LIKE 'E%' AND siguiente <= hasta AND vence >= ${hoy}::date ORDER BY tipo`).map((r) => r.tipo),
  }));

  const pasos: { listo: boolean; que: string; detalle: string; href?: string; enlace?: string }[] = [
    { listo: emisor.emisor_ecf, que: "Empire marcada como emisora de e-CF",
      detalle: emisor.emisor_ecf ? (emisor.ecf_desde ? `Desde el ${verFecha(emisor.ecf_desde)}.` : "Marcada.") : "Se marca en el Perfil fiscal cuando la DGII la autorice.",
      href: `/e/${id}/fiscal`, enlace: "Perfil fiscal" },
    { listo: rangos.length > 0, que: "Secuencia de e-NCF cargada",
      detalle: rangos.length ? `Disponibles: ${rangos.join(", ")}.` : "Falta cargar el rango autorizado (E31, E32, E34).", href: `/e/${id}/comprobantes`, enlace: "Comprobantes NCF" },
    { listo: !!certificado, que: "Certificado de firma digital",
      detalle: certificado ? `De ${certificado.titular}, vence el ${verFecha(certificado.vence)}.` : "Falta subir un certificado vigente.", href: `/e/${id}/certificado`, enlace: "Mi certificado" },
    { listo: false, que: "Envío a la DGII desde este módulo", detalle: "En construcción. Hoy el sistema arma y firma un XML de prueba, pero todavía no envía facturas." },
    { listo: false, que: "Certificación del sistema ante la DGII", detalle: "Pendiente: el set de pruebas y la declaración jurada." },
    { listo: false, que: "Factura impresa con su código QR", detalle: "Pendiente." },
  ];

  return (
    <Pagina
      migas={[{ texto: "Facturación" }, { texto: "Factura electrónica" }]}
      titulo="Factura electrónica"
      descripcion="Emitir e-CF directamente desde Facturación está en construcción."
    >
      <div className="ui-pila">
        <p className="ui-nota aviso">
          <strong>En construcción.</strong> Las facturas que se emiten aquí todavía no son comprobantes electrónicos válidos ante la DGII.
        </p>
        <Panel titulo="Mientras tanto">
          <ol>
            <li>Emite la factura electrónica en {dondeEmiteEcf(emisor)}.</li>
            <li>Abre el borrador en <Link href={`/e/${id}/facturas`}>Facturas emitidas</Link> y usa «Registrar como e-CF emitida» con su e-NCF.</li>
            <li>El sistema la anota en la contabilidad, en las cuentas por cobrar y en los reportes.</li>
          </ol>
        </Panel>
        <Panel titulo="Qué está listo y qué falta">
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Paso</th><th>Estado</th><th>Detalle</th></tr></thead>
              <tbody>
                {pasos.map((p) => (
                  <tr key={p.que}>
                    <td>{p.que}</td>
                    <td><Chip tono={p.listo ? "ok" : "aviso"}>{p.listo ? "Listo" : "Falta"}</Chip></td>
                    <td>{p.detalle}{p.href && <> <Link href={p.href}>{p.enlace}</Link></>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      </div>
    </Pagina>
  );
}
