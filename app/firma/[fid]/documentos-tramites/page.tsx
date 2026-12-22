import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { verFecha } from "@/lib/montos";
import { CLASES_LEGALES } from "@/lib/legales";
import { documentosDeTramites, ETAPAS } from "@/lib/tramites";
import { PestanasTramites } from "../tramites/pestanas";

export const metadata = { title: "Documentos de los trámites · Empire Tax & Legal" };

// Reconstrucción 6b: solo los documentos de los trámites en curso. En proceso (lo que se va trabajando) y definitivos (el documento final,
// sellado o firmado, listo para enviar o ya enviado). Los documentos fijos del cliente se cargan en Clientes › Documentos del cliente.
export default async function DocumentosDeTramites({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const filas = (await Promise.all(clientes.map(async (c) => ({ c, ...(await conEmpresa(c.id, (tx) => documentosDeTramites(tx))) })))).filter((f) => f.documentos.length || f.faltan.length);
  const enlace = (c: string, t: string) => `/firma/${fid}/tramites/${c}/${t}`;
  const definitivos = filas.flatMap((f) => f.documentos.filter((d) => d.definitivo).map((d) => ({ c: f.c, d })));
  const enProceso = filas.flatMap((f) => f.documentos.filter((d) => !d.definitivo && d.estado === "abierto").map((d) => ({ c: f.c, d })));
  const faltan = filas.flatMap((f) => f.faltan.map((t) => ({ c: f.c, t })));
  const porEnviar = definitivos.filter(({ d }) => !d.entrega_enviada && d.etapa === "completado").length;

  return (
    <Pagina
      migas={[{ texto: "Trámites y solicitudes" }, { texto: "Documentos de los trámites" }]}
      titulo="Documentos de los trámites"
      descripcion="Lo que se va trabajando en cada trámite abierto y, aparte, los definitivos. Los documentos fijos del cliente están en Clientes › Documentos del cliente."
      acciones={<Link className="ui-boton" href={`/firma/${fid}/documentos-cliente`}>Ver documentos del cliente</Link>}
    >
      <PestanasTramites fid={fid} actual="documentos" administrador={firma.administrador} />
      <Cifras>
        <Cifra etiqueta="En proceso" valor={enProceso.length} />
        <Cifra etiqueta="Definitivos" valor={definitivos.length} />
        <Cifra etiqueta="Listos por enviar" valor={porEnviar} tono={porEnviar ? "dorado" : "neutro"} />
        <Cifra etiqueta="Falta el definitivo" valor={faltan.length} tono={faltan.length ? "aviso" : "neutro"} />
      </Cifras>
      <div className="ui-pila">
        <Panel titulo="Definitivos" total={definitivos.length}>
          {definitivos.length === 0 ? <Vacio icono="documento" titulo="Todavía no hay definitivos" texto="Se cargan dentro de cada trámite, en «Entrega al cliente»." /> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Documento</th><th>Cliente</th><th>Trámite</th><th>Estado</th></tr></thead>
              <tbody>{definitivos.map(({ c, d }) => (
                <tr key={d.id}>
                  <td><a href={`/e/${c.id}/documentos/${d.id}`} target="_blank" rel="noreferrer">{d.nombre}</a>
                    <div className="sub" style={{ margin: 0 }}>{verFecha(d.fecha)}{d.clase_legal && ` · legal: ${CLASES_LEGALES[d.clase_legal] ?? d.clase_legal}`}</div></td>
                  <td>{c.nombre}</td>
                  <td><Link href={enlace(c.id, d.tramite_id)}>{d.tipo}</Link></td>
                  <td>{d.entrega_enviada ? <Chip tono="ok">Enviado</Chip> : d.etapa === "completado" ? <Chip tono="dorado">Listo por enviar</Chip> : <Chip tono="info">{ETAPAS[d.etapa]}</Chip>}</td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Panel>
        {faltan.length > 0 && (
          <Panel titulo="Falta el definitivo" total={faltan.length}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{faltan.map(({ c, t }) => <li key={t.id}><Link href={enlace(c.id, t.id)}><strong>{t.tipo}</strong></Link> · {c.nombre}</li>)}</ul>
          </Panel>
        )}
        <Panel titulo="En proceso" total={enProceso.length}>
          {enProceso.length === 0 ? <Vacio icono="documento" titulo="No hay documentos en proceso" /> : (
            <div className="ui-tabla"><table>
              <thead><tr><th>Documento</th><th>Cliente</th><th>Trámite</th></tr></thead>
              <tbody>{enProceso.map(({ c, d }) => (
                <tr key={d.id}>
                  <td><a href={`/e/${c.id}/documentos/${d.id}`} target="_blank" rel="noreferrer">{d.nombre}</a>
                    <div className="sub" style={{ margin: 0 }}>{verFecha(d.fecha)}{d.descripcion && ` · ${d.descripcion}`}</div></td>
                  <td>{c.nombre}</td>
                  <td><Link href={enlace(c.id, d.tramite_id)}>{d.tipo}</Link></td>
                </tr>))}</tbody>
            </table></div>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
