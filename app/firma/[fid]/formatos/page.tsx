import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { verTamano } from "@/lib/documentos";
import { CARPETAS } from "@/lib/expediente";
import { CATEGORIAS_FORMATO, formatosDeFirma, TERMINACIONES_FORMATO, type CategoriaFormato } from "@/lib/formatos";
import { devolverFormatoAccion, quitarFormatoAccion, subirFormatos, usarComoPlantilla } from "../../formatos-acciones";

export const metadata = { title: "Cargar formatos · Empire Tax & Legal" };

// «Cargar formatos» (rediseño por menú, entrega H): la firma guarda aquí todos sus formatos de trabajo como respaldo. Los Word con espacios
// {{así}} se pueden usar como plantilla para que el sistema genere el documento con los datos del cliente.
export default async function Formatos({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ categoria?: string; texto?: string; quitados?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const categoria = sp.categoria && sp.categoria in CATEGORIAS_FORMATO ? sp.categoria : null;
  const buscar = sp.texto?.trim().slice(0, 100) || null;
  const quitados = firma.administrador && sp.quitados === "1";
  const formatos = await formatosDeFirma(fid, { categoria, texto: buscar, quitados });
  const grupos = (Object.keys(CATEGORIAS_FORMATO) as CategoriaFormato[]).map((k) => ({ k, lista: formatos.filter((f) => f.categoria === k) })).filter((g) => g.lista.length);

  return (
    <>
      <h1>Cargar formatos</h1>
      <p className="sub">
        Todos los formatos de trabajo de la firma —estados financieros, levantamientos, cartas y demás— guardados como respaldo. Los de Word que tengan
        espacios como {"{{nombre_empresa}}"} se pueden usar como plantilla: el sistema los llena con los datos del cliente en{" "}
        <Link href={`/firma/${fid}/plantillas`}>Documentos y plantillas</Link>.
      </p>

      {firma.administrador && (
        <section className="tarjeta" style={{ marginBottom: 16 }}>
          <h2 style={{ marginTop: 0 }}>Guardar formatos</h2>
          <Formulario accion={subirFormatos.bind(null, fid)} boton="Guardar" className="fila">
            <label style={{ flex: "1 1 220px" }}>Categoría
              <select key={categoria ?? ""} name="categoria" required defaultValue={categoria ?? ""}>
                <option value="" disabled>Elige…</option>
                {Object.entries(CATEGORIAS_FORMATO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label style={{ flex: "2 1 260px" }}>Nombre (si subes uno solo; opcional)<input name="nombre" maxLength={150} /></label>
            <label style={{ flex: "1 1 100%" }}>Archivos (Word, Excel, PowerPoint, PDF, imágenes o texto; hasta 10 y 4 MB entre todos)
              <input type="file" name="archivos" multiple required accept={TERMINACIONES_FORMATO.map((t) => `.${t}`).join(",")} />
            </label>
            <label style={{ flex: "1 1 100%" }}>Para qué sirve (opcional)<input name="descripcion" maxLength={500} /></label>
          </Formulario>
        </section>
      )}

      <form className="fila" style={{ marginBottom: 12, alignItems: "flex-end" }} aria-label="Buscar formatos">
        <label style={{ flex: "1 1 200px" }}>Categoría
          <select key={categoria ?? ""} name="categoria" defaultValue={categoria ?? ""}>
            <option value="">Todas</option>
            {Object.entries(CATEGORIAS_FORMATO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label style={{ flex: "2 1 240px" }}>Buscar<input key={buscar ?? ""} name="texto" defaultValue={buscar ?? ""} maxLength={100} placeholder="Nombre o descripción" /></label>
        {quitados && <input type="hidden" name="quitados" value="1" />}
        <button>Ver</button>
      </form>
      {firma.administrador && (
        <nav className="fila" style={{ gap: 8, marginBottom: 12 }}>
          <Link className={`boton${quitados ? "" : " primario"}`} href={`/firma/${fid}/formatos`}>Guardados</Link>
          <Link className={`boton${quitados ? " primario" : ""}`} href={`/firma/${fid}/formatos?quitados=1`}>Quitados</Link>
        </nav>
      )}

      {grupos.length === 0 && (
        <p className="sub">
          {categoria || buscar ? "No hay formatos que coincidan." : quitados ? "No hay formatos quitados." : "Todavía no hay formatos guardados."}
          {!firma.administrador && !categoria && !buscar && " Los guarda una administradora."}
        </p>
      )}
      {grupos.map(({ k, lista }) => (
        <section key={k} style={{ marginBottom: 16 }}>
          <h2>{CATEGORIAS_FORMATO[k]} <span className="sub" style={{ fontSize: "0.7em", fontWeight: 400 }}>· {lista.length}</span></h2>
          {lista.map((f) => (
            <div key={f.id} className="tarjeta" style={{ marginBottom: 8 }}>
              <div className="entre">
                <div>
                  <strong>{f.nombre}</strong>
                  {f.descripcion && <div className="sub" style={{ margin: 0 }}>{f.descripcion}</div>}
                  <div className="sub" style={{ margin: 0 }}>{f.archivo_nombre} · {verTamano(f.tamano)} · guardado el {f.creado}{f.por ? ` por ${f.por}` : ""}</div>
                </div>
                <a className="boton" href={`/firma/${fid}/formatos/${f.id}`}>Bajar</a>
              </div>
              {f.plantilla_id ? (
                <p className="sub" style={{ margin: "8px 0 0" }}>Ya es una plantilla: <Link href={`/firma/${fid}/plantillas`}>generar un documento</Link>.</p>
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
        </section>
      ))}
    </>
  );
}
