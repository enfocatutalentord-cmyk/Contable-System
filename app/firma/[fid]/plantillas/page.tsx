import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { asegurarFormatos } from "@/lib/formatos-de-inicio";
import { CARPETAS } from "@/lib/expediente";
import { clientesDeFirma } from "@/lib/firma";
import { formatosParaElegir, tiposDeFormato } from "@/lib/formatos";
import { plantillasDeFirma } from "@/lib/plantillas-documento";
import { CLAVES_ESPACIOS, ESPACIOS } from "@/lib/plantillas-word";
import { verTamano } from "@/lib/documentos";
import { SelectorFormato } from "@/app/selector-formato";
import { cambiarTipoPlantillaAccion } from "../../formatos-acciones";
import { quitarPlantillaAccion, subirPlantilla } from "../../plantillas-acciones";
import { DocumentoHecho } from "./documento-hecho";

export const metadata = { title: "Documentos y plantillas · Empire Tax & Legal" };

// Documentos y plantillas (Prioridad 3, P3d): la firma sube plantillas de Word con espacios {{así}} y el sistema las llena con los datos del cliente. El
// documento sale en Word, con su número de referencia, y queda en el expediente del cliente.
export default async function DocumentosYPlantillas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ hecho?: string; e?: string; ref?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  await asegurarFormatos(fid, usuario.id);
  const plantillas = await plantillasDeFirma(fid);
  const { formatos: opciones, tipos: tiposUsados } = await formatosParaElegir(fid);
  const tipos = await tiposDeFormato(fid);
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => c.estado_cliente !== "retirado");
  const sinReferencia = plantillas.filter((p) => !p.campos.includes("referencia")).length;
  const grupos = [...new Set(ESPACIOS.map((e) => e.grupo))];

  return (
    <Pagina
      migas={[{ texto: "Documentos" }, { texto: "Documentos y plantillas" }]}
      titulo="Documentos y plantillas"
      descripcion={<>Sube un documento de Word con espacios escritos entre llaves dobles, como {"{{nombre_empresa}}"} o {"{{gerente}}"}, y el sistema lo llena con los datos del cliente. El documento sale en Word, con su número de referencia (ETL-XX-AAAA-NNNN), y queda en el expediente del cliente.</>}
      acciones={firma.administrador ? <a className="ui-boton primario" href="#subir-plantilla"><Icono nombre="mas" />Subir plantilla</a> : undefined}
    >
      <Cifras>
        <Cifra etiqueta="Plantillas" valor={plantillas.length} />
        <Cifra etiqueta="Sin número de referencia" valor={sinReferencia} tono={sinReferencia ? "aviso" : "neutro"} nota="No llevan {{referencia}}" />
      </Cifras>

      <DocumentoHecho hecho={sp.hecho} empresa={sp.e} referencia={sp.ref} />

      <Panel titulo="Generar un documento">
        {plantillas.length === 0 ? (
          <Vacio icono="documento" titulo="Todavía no hay plantillas" texto={firma.administrador ? "Sube la primera aquí abajo." : "Pídele a una administradora que suba la primera."} />
        ) : (
          <form method="get" action={`/firma/${fid}/plantillas/generar`} className="ui-filtros" style={{ margin: 0 }}>
            <label style={{ flex: "2 1 260px" }}>Cliente
              <select name="empresa" required defaultValue="">
                <option value="" disabled>Elige el cliente</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <label style={{ flex: "2 1 260px" }}>Plantilla
              <SelectorFormato name="plantilla" formatos={opciones} tipos={tiposUsados} requerido vacio="Elige la plantilla" />
            </label>
            <button className="ui-boton primario" type="submit">Continuar<Icono nombre="flecha" /></button>
          </form>
        )}
      </Panel>

      <h2 style={{ fontSize: "1.05rem", margin: "18px 0 10px" }}>Plantillas de la firma</h2>
      {plantillas.length === 0 ? (
        <div className="ui-panel"><Vacio icono="documento" titulo="No hay plantillas" /></div>
      ) : (
        <div className="ui-tabla">
          <table>
            <thead><tr><th>Plantilla</th><th>Tipo</th><th>Espacios</th><th>Se guarda en</th>{firma.administrador && <th />}</tr></thead>
            <tbody>
              {plantillas.map((p) => (
                <tr key={p.id}>
                  <td>
                    <strong>{p.nombre}</strong> <Chip>{p.codigo}</Chip>
                    {p.descripcion && <div className="sub" style={{ margin: 0 }}>{p.descripcion}</div>}
                    <div className="sub" style={{ margin: 0 }}>{p.archivo_nombre} · {verTamano(p.tamano)} · subida el {p.creado}</div>
                    {!p.campos.includes("referencia") && <p className="ui-nota aviso" style={{ margin: "6px 0 0" }}>No lleva {"{{referencia}}"}: el documento saldrá sin su número.</p>}
                  </td>
                  <td>
                    {firma.administrador ? (
                      <Formulario accion={cambiarTipoPlantillaAccion.bind(null, fid, p.id)} boton="Guardar" className="fila boton-chico">
                        <select name="tipo" defaultValue={p.tipo_id ?? ""} aria-label={`Tipo de ${p.nombre}`}>
                          <option value="">Sin tipo</option>
                          {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                          {p.tipo_id && !tipos.some((t) => t.id === p.tipo_id) && <option value={p.tipo_id}>{p.tipo}</option>}
                        </select>
                      </Formulario>
                    ) : (p.tipo ?? "Sin tipo")}
                  </td>
                  <td>
                    <div className="chips-espacios">
                      {p.campos.map((c) => <span key={c} className={`chip-espacio${CLAVES_ESPACIOS.has(c) ? "" : " manual"}`} title={CLAVES_ESPACIOS.has(c) ? "El sistema lo llena" : "Se escribe a mano al generar"}>{`{{${c}}}`}</span>)}
                    </div>
                  </td>
                  <td>{CARPETAS[p.carpeta]?.nombre ?? p.carpeta}</td>
                  {firma.administrador && (
                    <td>
                      <a href={`/firma/${fid}/plantillas/${p.id}/archivo`}>Bajar</a>
                      <Formulario accion={quitarPlantillaAccion.bind(null, fid, p.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="sub">En verde, los espacios que el sistema llena solo con los datos del cliente; en amarillo, los que se escriben a mano al generar el documento.</p>

      {firma.administrador && (
        <details className="ui-panel" id="subir-plantilla" style={{ marginBottom: 14 }}>
          <summary><strong><Icono nombre="mas" /> Subir una plantilla</strong></summary>
          <div className="cuerpo">
            <Formulario accion={subirPlantilla.bind(null, fid)} boton="Guardar la plantilla" className="fila">
              <label style={{ flex: "2 1 260px" }}>Nombre<input name="nombre" required maxLength={120} placeholder="Carta de ingresos" /></label>
              <label>Código (XX)<input name="codigo" required maxLength={3} placeholder="CA" style={{ width: 80, textTransform: "uppercase" }} /></label>
              <label>Se guarda en
                <select name="carpeta" defaultValue="06">{Object.entries(CARPETAS).map(([k, v]) => <option key={k} value={k}>{k} · {v.nombre}</option>)}</select>
              </label>
              <label>Tipo
                <select name="tipo" defaultValue=""><option value="">Sin tipo</option>{tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}</select>
              </label>
              <label style={{ flex: "1 1 100%" }}>Para qué sirve (opcional)<input name="descripcion" maxLength={500} /></label>
              <label style={{ flex: "1 1 100%" }}>Documento de Word (.docx, hasta 4 MB)<input type="file" name="archivo" accept=".docx" required /></label>
            </Formulario>
            <p className="sub">
              El código son dos o tres letras y forman el XX de la referencia (CA para cartas, AC para actas, NS para nóminas de socios…). Un espacio que no está en la lista de abajo se
              escribe a mano cada vez que se genera el documento.
            </p>
          </div>
        </details>
      )}

      <Panel titulo="Espacios que el sistema llena solo">
        <p className="sub" style={{ marginTop: 0 }}>Se escriben tal cual en el Word, con dos llaves a cada lado. Da igual si van en mayúsculas o con tildes: {"{{Nombre Empresa}}"} y {"{{nombre_empresa}}"} son lo mismo.</p>
        <div className="ui-tabla">
          <table>
            <tbody>
              {grupos.map((g) => (
                <tr key={g}>
                  <th style={{ whiteSpace: "nowrap", verticalAlign: "top" }}>{g}</th>
                  <td>
                    {ESPACIOS.filter((e) => e.grupo === g).map((e) => (
                      <div key={e.clave}><code>{`{{${e.clave}}}`}</code> <span className="sub">{e.nombre}</span></div>
                    ))}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </Pagina>
  );
}
