import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { casosDelSet } from "@/lib/ecf-set-db";
import { puede } from "@/lib/permisos";
import { subirSetPruebas } from "../../../ecf-set-acciones";

export const metadata = { title: "Set de pruebas e-CF · Empire Tax & Legal" };

const ESTADOS: Record<string, { texto: string; tono: "neutro" | "ok" | "aviso" | "peligro" | "info" }> = {
  generado: { texto: "Firmado, sin enviar", tono: "info" }, enviado: { texto: "Enviado", tono: "aviso" },
  aceptado: { texto: "Aceptado", tono: "ok" }, rechazado: { texto: "Rechazado", tono: "peligro" }, error: { texto: "Error", tono: "peligro" },
};

// Certificación con la DGII (portal CerteCF, Paso 2): el Excel con el set de pruebas se convierte en un XML firmado por caso.
export default async function SetPruebas({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos } = await accesoEmpresa(id);
  const editable = puede(permisos, "empresa");
  const casos = editable ? await conEmpresa(id, (tx) => casosDelSet(tx)) : [];
  const ecf = casos.filter((c) => c.clase === "ecf");
  const rfce = casos.filter((c) => c.clase === "rfce");
  const consumo = ecf.filter((c) => c.tipo === "32" && Number(c.monto_total ?? 0) < 250000);
  const conAvisos = casos.filter((c) => c.avisos.length).length;
  const base = `/e/${id}/fiscal/ecf/pruebas/archivo`;

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Perfil fiscal", href: `/e/${id}/fiscal` }, { texto: "Factura electrónica", href: `/e/${id}/fiscal/ecf` }, { texto: "Set de pruebas" }]}
      titulo="Set de pruebas de la certificación"
      descripcion="Paso 2 del portal de la DGII: sube el Excel que descargaste en «Descargar comprobantes». El sistema arma el XML de cada caso con sus datos, lo valida contra el formato oficial y lo firma con tu certificado."
    >
      <div className="ui-pila">
        {!editable && <p className="ui-nota aviso">Solo quien tiene el permiso «empresa» ve y carga el set de pruebas.</p>}
        {editable && (
          <Panel titulo="Cargar el Excel">
            <Formulario accion={subirSetPruebas.bind(null, id)} boton="Armar y firmar los casos" className="fila">
              <label style={{ flex: "2 1 320px" }}>Excel del set de pruebas (.xlsx)
                <input type="file" name="set" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" required />
              </label>
            </Formulario>
            <p className="sub">Se firma con tu certificado (el tuyo, o el principal de la empresa). Si ya cargaste uno, se reemplaza mientras no se haya enviado ningún caso. Este paso no envía nada a la DGII.</p>
          </Panel>
        )}
        {editable && casos.length > 0 && (
          <>
            <Cifras>
              <Cifra etiqueta="Comprobantes" valor={String(ecf.length)} nota="hoja ECF" />
              <Cifra etiqueta="Resúmenes de consumo" valor={String(rfce.length)} nota="hoja RFCE, menores a RD$250,000" />
              <Cifra etiqueta="Con avisos" valor={String(conAvisos)} tono={conAvisos ? "aviso" : "ok"} />
            </Cifras>
            <Panel titulo="Casos" total={`${casos.length}`} acciones={
              <span className="fila">
                <Link className="boton" href={`${base}`}>Todos (.zip)</Link>
                {rfce.length > 0 && <Link className="boton" href={`${base}?grupo=rfce`}>Resúmenes (.zip)</Link>}
                {consumo.length > 0 && <Link className="boton" href={`${base}?grupo=consumo`}>Facturas de consumo íntegras (.zip)</Link>}
              </span>
            }>
              <div className="ui-tabla">
                <table>
                  <thead><tr><th>Tipo</th><th>e-NCF</th><th>Qué es</th><th>Monto total</th><th>Código de seguridad</th><th>Estado</th><th>Avisos</th><th /></tr></thead>
                  <tbody>
                    {casos.map((c) => (
                      <tr key={c.id}>
                        <td>E{c.tipo}</td>
                        <td><code>{c.encf}</code></td>
                        <td>{c.clase === "rfce" ? "Resumen de consumo" : consumo.some((x) => x.id === c.id) ? "Factura de consumo íntegra" : "Comprobante"}</td>
                        <td>{c.monto_total ?? "—"}</td>
                        <td><code>{c.codigo_seguridad}</code></td>
                        <td><Chip tono={ESTADOS[c.estado]?.tono ?? "neutro"}>{ESTADOS[c.estado]?.texto ?? c.estado}</Chip></td>
                        <td>{c.avisos.length ? c.avisos.join("; ") : "—"}</td>
                        <td><Link href={`${base}?caso=${c.id}`}>XML</Link></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="sub">Los XML se bajan tal como se firmaron: si les cambias algo, la firma deja de valer. El envío a la DGII llega en la siguiente parte.</p>
            </Panel>
          </>
        )}
      </div>
    </Pagina>
  );
}
