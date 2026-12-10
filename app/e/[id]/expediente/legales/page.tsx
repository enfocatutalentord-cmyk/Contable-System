import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { verTamano } from "@/lib/documentos";
import { CLASES_LEGALES, documentosLegales, type DocumentoLegal } from "@/lib/legales";
import { verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { visibilidadDocumento } from "../../expediente-acciones";
import { cambiarDocumentoLegal, retirarDocumentoLegal, subirDocumentoLegal } from "../../legales-acciones";

export const metadata = { title: "Documentos del cliente · Empire Tax & Legal" };

const opciones = Object.entries(CLASES_LEGALES).map(([k, v]) => <option key={k} value={k}>{v}</option>);

// «Documentos del cliente»: todo lo legal de la empresa y del cliente, en un solo lugar y sin límite de documentos.
export default async function DocumentosDelCliente({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ retirados?: string }>;
}) {
  const { id } = await params;
  const retirados = (await searchParams).retirados === "1";
  const { empresa, permisos, usuario, adminFirma } = await accesoEmpresa(id);
  const lista = await conEmpresa(id, (tx) => documentosLegales(tx, id, retirados));
  const sube = puede(permisos, "adjuntar"), registra = puede(permisos, "registrar");
  // Primero lo que falta clasificar y después cada tipo, en el orden de la lista.
  const grupos: [string, string, DocumentoLegal[]][] = [["", "Sin clasificar", lista.filter((d) => !d.clase_legal || !(d.clase_legal in CLASES_LEGALES))],
    ...Object.entries(CLASES_LEGALES).map(([k, v]): [string, string, DocumentoLegal[]] => [k, v, lista.filter((d) => d.clase_legal === k)])];
  const base = `/e/${id}/expediente/legales`;

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Documentos del cliente" }]}
      titulo="Documentos del cliente"
      descripcion={`Todo lo legal de ${empresa.nombre} y de sus socios: estatutos, registro mercantil, actas, nómina de socios, cédulas y demás. Es su respaldo completo; también aparece en la carpeta 01 del expediente.`}
    >
      <div className="ui-pila">
        {sube && !retirados && (
          <Panel titulo="Cargar documentos">
            <Formulario accion={subirDocumentoLegal.bind(null, id)} boton="Guardar" className="ui-form-grilla">
              <label>Qué es
                <select name="clase" defaultValue="" required>
                  <option value="" disabled>Elige…</option>
                  {opciones}
                </select>
              </label>
              <label>Nombre del documento<input name="nombre" maxLength={300} placeholder="Ej.: Cédula de Juan Pérez, socio" /></label>
              <label className="completo">Archivos (PDF, JPG, PNG, Word o Excel; cada uno hasta 25 MB, y hasta 10 y 60 MB por envío). Si subes varios a la vez, cada uno queda con el nombre de su archivo.
                <input type="file" data-grande name="archivos" multiple required accept="application/pdf,image/jpeg,image/png,.docx,.xlsx" />
              </label>
              <label className="completo" style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <input type="checkbox" name="visible" value="1" style={{ minHeight: 0 }} /> Que el cliente lo vea en «Mis documentos» (si no, queda interno)
              </label>
            </Formulario>
          </Panel>
        )}

        <Panel titulo={retirados ? "Documentos retirados" : `Documentos · ${lista.length}`}
          acciones={<Link className="ui-boton chico" href={retirados ? base : `${base}?retirados=1`}>{retirados ? "Ver los vigentes" : "Ver retirados"}</Link>}>
          {lista.length === 0 ? (
            <Vacio icono="carpeta" titulo={retirados ? "No hay documentos retirados" : "Todavía no hay documentos legales"} />
          ) : (
            grupos.filter(([, , docs]) => docs.length).map(([clave, titulo, docs]) => (
              <section key={clave || "sin"} style={{ marginBottom: 18 }}>
                <h3 style={{ margin: "0 0 8px" }}>{titulo} <Chip tono={clave ? "neutro" : "aviso"}>{docs.length}</Chip></h3>
                <div className="ui-tabla">
                  <table>
                    <thead><tr><th>Documento</th><th>Cargado</th><th>Cliente</th>{registra && <th>Cambiar</th>}</tr></thead>
                    <tbody>
                      {docs.map((d) => (
                        <tr key={d.id}>
                          <td>
                            <a href={`/e/${id}/documentos/${d.id}`} target="_blank" rel="noreferrer">{d.descripcion || d.nombre}</a>
                            <div className="sub" style={{ margin: 0 }}>{d.descripcion ? `${d.nombre} · ` : ""}{verTamano(d.tamano)}{d.tramite && ` · ${d.definitivo ? "definitivo" : "del trámite"} «${d.tramite}»`}</div>
                          </td>
                          <td>{verFecha(d.fecha)}{d.quien && <div className="sub" style={{ margin: 0 }}>{d.quien}</div>}</td>
                          <td>
                            {d.del_expediente ? (
                              <>
                                <Chip tono={d.visible ? "ok" : "neutro"}>{d.visible ? "Lo ve el cliente" : "Interno"}</Chip>
                                {!retirados && sube && (adminFirma || d.subido_por === usuario.id) && (
                                  <Formulario accion={visibilidadDocumento.bind(null, id, d.id, !d.visible)} boton={d.visible ? "Dejar interno" : "Que lo vea el cliente"} className="fila boton-chico"><span /></Formulario>
                                )}
                              </>
                            ) : <Chip tono="neutro">Interno</Chip>}
                          </td>
                          {registra && (
                            <td style={{ minWidth: 220 }}>
                              {!retirados && (
                                <details>
                                  <summary>Nombre o qué es</summary>
                                  <Formulario accion={cambiarDocumentoLegal.bind(null, id, d.id)} boton="Guardar" className="fila">
                                    <label>Qué es<select name="clase" defaultValue={d.clase_legal ?? ""} required><option value="" disabled>Elige…</option>{opciones}</select></label>
                                    <label>Nombre<input name="nombre" defaultValue={d.descripcion ?? ""} maxLength={300} placeholder={d.nombre} /></label>
                                  </Formulario>
                                </details>
                              )}
                              <Formulario accion={retirarDocumentoLegal.bind(null, id, d.id, retirados)} boton={retirados ? "Devolver" : "Retirar"} className="fila boton-chico"><span /></Formulario>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ))
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
