import Link from "next/link";
import { Chip, Cifra, Cifras, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO } from "@/lib/montos";
import { ESTADOS_REPORTE } from "@/lib/reporte-mensual";

export const metadata = { title: "Reportes del mes · Empire Tax & Legal" };

const TONO: Record<string, Tono> = { borrador: "neutro", revisado: "info", aprobado: "aviso", enviado: "ok" };
const fechaHora = (d: Date | null) => d?.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" }) ?? "";

// Reportes del mes (bloque 4b): en qué paso va el reporte mensual de cada cliente (en preparación, revisado, aprobado, enviado).
export default async function ReportesDelMes({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : moverMes(hoyISO().slice(0, 7), -1);
  const periodo = mes.replace("-", "");
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.activa && !c.propia);
  const filas = await Promise.all(clientes.map(async (c) => {
    const [r] = await conEmpresa(c.id, (tx) => tx<{ estado: string; aprobado_en: Date | null; enviado_en: Date | null; quien: string | null }[]>`
      SELECT m.estado, m.aprobado_en, m.enviado_en, u.nombre AS quien FROM reportes_mensuales m LEFT JOIN usuarios u ON u.id = m.aprobado_por
       WHERE m.periodo = ${periodo}`);
    return { c, r };
  }));
  const cuenta = (e: string) => filas.filter((f) => (f.r?.estado ?? "borrador") === e).length;

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Reportes del mes" }]}
      titulo="Reportes del mes"
      descripcion={`El reporte mensual de cada cliente de ${nombreMes(mes)}: la coordinadora lo prepara, la socia o la contadora lo revisa, Patricia lo aprueba y sale por WhatsApp con la factura del mes.`}
    >
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={`/firma/${fid}/reportes?mes=${moverMes(mes, -1)}`}>← {nombreMes(moverMes(mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
        <Link className="ui-boton chico" href={`/firma/${fid}/reportes?mes=${moverMes(mes, 1)}`}>{nombreMes(moverMes(mes, 1))} →</Link>
      </nav>
      <Cifras>
        {Object.entries(ESTADOS_REPORTE).map(([k, v]) => <Cifra key={k} etiqueta={v} valor={cuenta(k)} tono={k === "enviado" && cuenta(k) ? "ok" : "neutro"} />)}
      </Cifras>
      {filas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="No hay clientes activos" /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Cliente</th><th>Responsable</th><th>Estado</th><th>Aprobado</th><th>Enviado</th></tr></thead>
            <tbody>
              {filas.map(({ c, r }) => (
                <tr key={c.id}>
                  <td><Link href={`/e/${c.id}/bitacora/reporte?mes=${mes}`}>{c.nombre}</Link></td>
                  <td>{c.responsable ?? "—"}</td>
                  <td><Chip tono={TONO[r?.estado ?? "borrador"]}>{ESTADOS_REPORTE[r?.estado ?? "borrador"]}</Chip></td>
                  <td>{r?.aprobado_en ? `${fechaHora(r.aprobado_en)}${r.quien ? ` · ${r.quien}` : ""}` : ""}</td>
                  <td>{fechaHora(r?.enviado_en ?? null)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Pagina>
  );
}
