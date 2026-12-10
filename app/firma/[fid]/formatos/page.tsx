import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Vacio } from "@/app/ui/componentes";
import { Icono } from "@/app/ui/icono";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { verTamano } from "@/lib/documentos";
import { CARPETAS } from "@/lib/expediente";
import { formatosDeFirma, TERMINACIONES_FORMATO, tiposDeFormato } from "@/lib/formatos";
import { agregarTipoAccion, cambiarActivoTipoAccion, devolverFormatoAccion, quitarFormatoAccion, renombrarTipoAccion, subirFormatos, usarComoPlantilla } from "../../formatos-acciones";

export const metadata = { title: "Cargar formatos · Empire Tax & Legal" };

// «Cargar formatos» (rediseño por menú, entrega H): la firma guarda aquí todos sus formatos de trabajo como respaldo. Los Word con espacios
// {{así}} se pueden usar como plantilla para que el sistema genere el documento con los datos del cliente.
export default async function Formatos({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ tipo?: string; texto?: string; quitados?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const todosLosTipos = await tiposDeFormato(fid, true);
  const tipos = todosLosTipos.filter((t) => t.activo);
  const tipo = todosLosTipos.find((t) => t.id === sp.tipo)?.id ?? null;
  const buscar = sp.texto?.trim().slice(0, 100) || null;
  const quitados = firma.administrador && sp.quitados === "1";
  const formatos = await formatosDeFirma(fid, { tipoId: tipo, texto: buscar, quitados });
  const grupos = todosLosTipos.map((t) => ({ k: t.id, nombre: t.nombre, lista: formatos.filter((f) => f.tipo_id === t.id) })).filter((g) => g.lista.length);

  const total = formatos.length;
  const conPlantilla = formatos.filter((f) => f.plantilla_id).length;

  return (
    <Pagina
      migas={[{ texto: "Cargar formatos" }, { texto: "Formatos guardados" }]}
      titulo="Cargar formatos"
      descripcion={<>Todos los formatos de trabajo de la firma —estados financieros, levantamientos, cartas y demás, cada uno con su tipo— guardados como respaldo. Los de Word que tengan espacios como {"{{nombre_empresa}}"} se pueden usar como plantilla: el sistema los llena con los datos del cliente en <Link href={`/firma/${fid}/plantillas`}>Documentos y plantillas</Link>.</>}
      acciones={firma.administrador ? <a className="ui-boton primario" href="#guardar-formatos"><Icono nombre="mas" />Guardar formatos</a> : undefined}
    >
      <Cifras>
        <Cifra etiqueta={quitados ? "Formatos quitados" : "Formatos guardados"} valor={total} />
        <Cifra etiqueta="Tipos con formatos" valor={grupos.length} />
        <Cifra etiqueta="Ya son plantilla" valor={conPlantilla} />
      </Cifras>

      <form className="ui-filtros" aria-label="Buscar formatos">
        <label>Tipo
          <select key={tipo ?? ""} name="tipo" defaultValue={tipo ?? ""}>
            <option value="">Todos</option>
            {todosLosTipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}{t.activo ? "" : " (escondido)"}</option>)}
          </select>
        </label>
        <input key={buscar ?? ""} type="search" name="texto" defaultValue={buscar ?? ""} maxLength={100} placeholder="Buscar por nombre o descripción" aria-label="Buscar por nombre o descripción" />
        {quitados && <input type="hidden" name="quitados" value="1" />}
        <button className="ui-boton"><Icono nombre="buscar" />Ver</button>
        {(tipo || buscar) && <Link href={`/firma/${fid}/formatos${quitados ? "?quitados=1" : ""}`}>Quitar filtros</Link>}
      </form>
      {firma.administrador && (
        <div className="ui-pastillas" style={{ marginBottom: 14 }} role="navigation" aria-label="Guardados o quitados">
          <Link className="ui-pastilla" aria-current={!quitados ? "true" : undefined} href={`/firma/${fid}/formatos`}>Guardados</Link>
          <Link className="ui-pastilla" aria-current={quitados ? "true" : undefined} href={`/firma/${fid}/formatos?quitados=1`}>Quitados</Link>
        </div>
      )}

      {grupos.length === 0 && (
        <div className="ui-panel">
          <Vacio icono="carpeta"
            titulo={tipo || buscar ? "No hay formatos que coincidan" : quitados ? "No hay formatos quitados" : "Todavía no hay formatos guardados"}
            texto={!firma.administrador && !tipo && !buscar ? "Los guarda una administradora." : undefined} />
        </div>
      )}
      {grupos.map(({ k, nombre, lista }) => (
        <section key={k} style={{ marginBottom: 14 }}>
          <h2 style={{ fontSize: "1.05rem", margin: "14px 0 10px" }}>{nombre} <Chip>{lista.length}</Chip></h2>
          <div style={{ display: "grid", gap: 8 }}>
            {lista.map((f) => (
              <div key={f.id} className="ui-panel" style={{ padding: 14 }}>
                <div className="entre">
                  <div>
                    <strong>{f.nombre}</strong>
                    {f.descripcion && <div className="sub" style={{ margin: 0 }}>{f.descripcion}</div>}
                    <div className="sub" style={{ margin: 0 }}>{f.archivo_nombre} · {verTamano(f.tamano)} · guardado el {f.creado}{f.por ? ` por ${f.por}` : ""}</div>
                  </div>
                  <a className="ui-boton chico" href={`/firma/${fid}/formatos/${f.id}`}>Bajar</a>
                </div>
                {f.plantilla_id ? (
                  <p className="sub" style={{ margin: "8px 0 0" }}><Chip tono="ok">Plantilla</Chip> <Link href={`/firma/${fid}/plantillas`}>Generar un documento</Link></p>
                ) : f.espacios > 0 && !quitados && (
                  firma.administrador ? (
                    <details style={{ marginTop: 8 }}>
                      <summary>Usar como plantilla ({f.espacios} {f.espacios === 1 ? "espacio" : "espacios"} para llenar)</summary>
                      <Formulario accion={usarComoPlantilla.bind(null, fid, f.id)} boton="Crear la plantilla" className="fila">
                        <label>Código (XX)<input name="codigo" required maxLength={3} placeholder="CA" style={{ width: 80, textTransform: "uppercase" }} /></label>
                        <label style={{ flex: "1 1 220px" }}>Lo que se genere se guarda en
                          <select name="carpeta" defaultValue="06">{Object.entries(CARPETAS).map(([c, v]) => <option key={c} value={c}>{c} · {v.nombre}</option>)}</select>
                        </label>
                      </Formulario>
                    </details>
                  ) : <p className="sub" style={{ margin: "8px 0 0" }}>Tiene espacios para llenar: una administradora puede convertirlo en plantilla.</p>
                )}
                {firma.administrador && (
                  quitados
                    ? <Formulario accion={devolverFormatoAccion.bind(null, fid, f.id)} boton="Devolver a la lista" className="fila boton-chico"><></></Formulario>
                    : <Formulario accion={quitarFormatoAccion.bind(null, fid, f.id)} boton="Quitar" className="fila boton-chico"><></></Formulario>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}

      {firma.administrador && (
        <details className="ui-panel" id="guardar-formatos" style={{ marginTop: 14 }}>
          <summary><strong><Icono nombre="mas" /> Guardar formatos</strong></summary>
          <div className="cuerpo">
            <Formulario accion={subirFormatos.bind(null, fid)} boton="Guardar" className="fila">
              <label style={{ flex: "1 1 220px" }}>Tipo
                <select key={tipo ?? ""} name="tipo" required defaultValue={tipos.some((t) => t.id === tipo) ? (tipo ?? "") : ""}>
                  <option value="" disabled>Elige…</option>
                  {tipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
                </select>
              </label>
              <label style={{ flex: "2 1 260px" }}>Nombre (si subes uno solo; opcional)<input name="nombre" maxLength={150} /></label>
              <label style={{ flex: "1 1 100%" }}>Archivos (Word, Excel, PowerPoint, PDF, imágenes o texto; hasta 10 archivos, 25 MB cada uno)
                <input type="file" data-grande name="archivos" multiple required accept={TERMINACIONES_FORMATO.map((t) => `.${t}`).join(",")} />
              </label>
              <label style={{ flex: "1 1 100%" }}>Para qué sirve (opcional)<input name="descripcion" maxLength={500} /></label>
            </Formulario>
          </div>
        </details>
      )}

      {firma.administrador && (
        <details className="ui-panel" id="tipos-formato" style={{ marginTop: 14 }}>
          <summary><strong>Tipos de formato</strong> <span className="sub">({tipos.length} en uso)</span></summary>
          <div className="cuerpo">
            <p className="sub" style={{ marginTop: 0 }}>
              Los tipos agrupan los formatos y sirven para filtrarlos al elegir uno en una solicitud, en un trámite o al generar un documento. Cambiarle el nombre a un tipo no mueve nada:
              los formatos siguen siendo los mismos. Esconder un tipo solo deja de ofrecerlo para los formatos nuevos.
            </p>
            <div style={{ display: "grid", gap: 6 }}>
              {todosLosTipos.map((t) => (
                <div key={t.id} className="fila" style={{ alignItems: "center", gap: 8, opacity: t.activo ? 1 : 0.7 }}>
                  <Formulario accion={renombrarTipoAccion.bind(null, fid, t.id)} boton="Cambiar el nombre" className="fila boton-chico">
                    <input name="nombre" defaultValue={t.nombre} maxLength={60} required aria-label={`Nombre del tipo ${t.nombre}`} style={{ minWidth: 220 }} />
                  </Formulario>
                  <span className="sub" style={{ margin: 0 }}>{t.formatos} {t.formatos === 1 ? "formato" : "formatos"}{t.activo ? "" : " · escondido"}</span>
                  <Formulario accion={cambiarActivoTipoAccion.bind(null, fid, t.id, !t.activo)} boton={t.activo ? "Esconder" : "Devolver a la lista"} className="fila boton-chico"><span /></Formulario>
                </div>
              ))}
            </div>
            <h3 style={{ fontSize: "1rem", margin: "14px 0 8px" }}>Agregar un tipo</h3>
            <Formulario accion={agregarTipoAccion.bind(null, fid)} boton="Agregar el tipo" className="fila">
              <label style={{ flex: "1 1 260px" }}>Nombre del tipo<input name="nombre" required maxLength={60} placeholder="Ej.: Poderes y autorizaciones" /></label>
            </Formulario>
          </div>
        </details>
      )}
    </Pagina>
  );
}
