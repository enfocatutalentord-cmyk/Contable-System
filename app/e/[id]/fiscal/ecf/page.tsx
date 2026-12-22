import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { hayLlave } from "@/lib/ecf-cifrado";
import { AMBIENTES } from "@/lib/ecf-dgii";
import { certificadosDeEmpresa } from "@/lib/ecf-emision";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { cambiarAmbiente, quitarCertificado } from "../../ecf-acciones";

export const metadata = { title: "Factura electrónica · Empire Tax & Legal" };

// Factura electrónica con emisión propia: ambiente de la DGII (E2a) y los firmantes de la empresa, cada uno con su certificado (E3a).
export default async function FacturaElectronica({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { permisos } = await accesoEmpresa(id);
  const { certs, ambiente } = await conEmpresa(id, async (tx) => ({
    certs: await certificadosDeEmpresa(tx),
    ambiente: (await tx<{ ecf_ambiente: string | null }[]>`SELECT ecf_ambiente FROM empresas WHERE id = ${id}`)[0].ecf_ambiente,
  }));
  const editable = puede(permisos, "empresa");
  const hoy = hoyISO();
  const faltan = (vence: string) => Math.round((Date.parse(vence) - Date.parse(hoy)) / 86_400_000);

  return (
    <Pagina
      migas={[{ texto: "Impuestos" }, { texto: "Perfil fiscal", href: `/e/${id}/fiscal` }, { texto: "Factura electrónica" }]}
      titulo="Factura electrónica · emisión propia"
      descripcion="El sistema arma cada e-CF en el formato de la DGII, lo firma con el certificado de quien lo emite y lo envía. En esta etapa genera el XML firmado de prueba y prueba la conexión; el envío real llega cuando la DGII acepte la conexión del servidor y certifique el sistema."
    >
      <div className="ui-pila">
      {!hayLlave() && (
        <p className="ui-nota aviso">
          Falta la llave de cifrado <code>ECF_LLAVE</code> en Vercel. Sin ella los certificados no se pueden guardar. La pone quien administra Vercel
          (Settings › Environment Variables), como la clave de Gmail.
        </p>
      )}

      <Panel titulo="Firmantes">
        <p className="sub" style={{ marginTop: 0 }}>
          Cada persona que firma tiene su propio certificado, como el rol de Firmante que la empresa delega en la Oficina Virtual de la DGII. Cada
          una lo sube en <Link href={`/e/${id}/certificado`}>Mi certificado</Link>. Quien no tiene uno firma con el principal, si su dueño lo comparte.
        </p>
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Usuario</th><th>Titular del certificado</th><th>Identificación</th><th>Vence</th><th>Principal</th>{editable && <th />}</tr></thead>
            <tbody>
              {certs.map((c) => {
                const n = faltan(c.vence);
                return (
                  <tr key={c.id}>
                    <td>{c.usuario ?? "—"}</td>
                    <td>{c.titular}{c.emisor && <span className="sub"> · {c.emisor}</span>}</td>
                    <td>{c.identificacion ?? "—"}</td>
                    <td style={n <= 30 ? { color: "var(--peligro)", fontWeight: 600 } : undefined}>
                      {verFecha(c.vence)}{n < 0 ? " · vencido" : n <= 60 ? ` · faltan ${n} días` : ""}
                    </td>
                    <td>{c.principal ? <Chip tono="ok">Sí</Chip> : "—"}</td>
                    {editable && <td><Formulario accion={quitarCertificado.bind(null, id, c.id)} boton="Retirar" className="fila"><span /></Formulario></td>}
                  </tr>
                );
              })}
              {certs.length === 0 && <tr><td colSpan={editable ? 6 : 5}>Nadie ha subido su certificado en esta empresa.</td></tr>}
            </tbody>
          </table>
        </div>
        {editable && <p className="sub" style={{ margin: "8px 0 0" }}>Retira el de quien ya no firma por la empresa. Lo que ya se firmó con él queda registrado.</p>}
      </Panel>

      {editable && (
        <Panel titulo="Certificación con la DGII">
          <p className="sub" style={{ marginTop: 0 }}>
            Para certificar el sistema, la DGII da un set de pruebas en Excel. <Link href={`/e/${id}/fiscal/ecf/pruebas`}>Cargar el set de pruebas</Link>.
          </p>
        </Panel>
      )}

      <Panel titulo="Ambiente de la DGII">
        <Formulario accion={cambiarAmbiente.bind(null, id)} boton={editable ? "Guardar" : ""} className="fila">
          <label style={{ flex: "1 1 320px" }}>Ambiente
            <select name="ambiente" defaultValue={ambiente ?? "testecf"} disabled={!editable}>
              {Object.entries(AMBIENTES).map(([k, v]) => <option key={k} value={k} disabled={k === "ecf"}>{v}{k === "ecf" ? " · cuando la DGII certifique el sistema" : ""}</option>)}
            </select>
          </label>
        </Formulario>
        <p className="sub">La prueba de conexión con la DGII está en <Link href={`/e/${id}/certificado`}>Mi certificado</Link>: usa el certificado de quien la hace.</p>
      </Panel>

      <p className="sub" style={{ margin: 0 }}>
        El XML firmado de prueba se genera desde cada factura en borrador (crédito fiscal, consumo de RD$250,000 o más y notas de crédito),
        con el siguiente número del rango electrónico cargado en <Link href={`/e/${id}/comprobantes`}>Comprobantes fiscales</Link>, sin tomarlo.
        Hoy: {verFecha(hoy)}.
      </p>
      </div>
    </Pagina>
  );
}
