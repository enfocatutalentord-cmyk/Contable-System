import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { NOMBRE_TIPO, MIME } from "@/lib/archivos-banco";
import { TIPOS, verTamano } from "@/lib/documentos";
import { documentosParaElCliente } from "@/lib/expediente";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { CATEGORIAS, ESTADOS, listarRecepciones } from "@/lib/recepciones";
import { cambiarEstadoRecepcion, subirDocumentos } from "../recepcion-acciones";

export const metadata = { title: "Documentos · Empire Tax & Legal" };

const TIPOS_BANCO = Object.fromEntries(Object.entries(MIME).map(([k, v]) => [v, NOMBRE_TIPO[k as keyof typeof NOMBRE_TIPO]]));
const fechaHora = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "medium", timeStyle: "short" });
const FILTROS: Record<string, string> = { pendientes: "Por procesar", procesado: "Procesados", descartado: "Descartados", todos: "Todos" };

// Bandeja de documentos del cliente: el cliente sube fotos de gastos, facturas recibidas, estados bancarios o contratos,
// y el equipo los procesa (por ejemplo, registrando la compra con ese documento como soporte).
export default async function Recepcion({ params, searchParams }: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ estado?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, usuario, permisos, pestanas } = await accesoEmpresa(id);
  const cliente = await soloCliente(empresa.firma_id, usuario.id);
  const filtro = FILTROS[sp.estado ?? ""] ? sp.estado! : cliente ? "todos" : "pendientes";
  const { lista, deLaFirma } = await conEmpresa(id, async (tx) => ({
    lista: await listarRecepciones(tx, filtro === "todos" ? null : filtro),
    deLaFirma: cliente ? await documentosParaElCliente(tx, id) : [],
  }));
  const sube = puede(permisos, "adjuntar");
  const procesa = puede(permisos, "registrar") && !cliente;
  const haceCompras = procesa && puedeVer(pestanas, "/compras");
  const haceBancos = procesa && puedeVer(pestanas, "/bancos");

  return (
    <Pagina
      migas={cliente ? [{ texto: "Mis documentos" }] : [{ texto: "Clientes" }, { texto: "Documentos del cliente" }]}
      titulo={cliente ? "Mis documentos" : "Documentos recibidos"}
      descripcion={cliente
        ? "Sube aquí las fotos o PDF de tus gastos, facturas de proveedores, estados bancarios y contratos. Tu firma los recibe y te avisa cuando estén procesados."
        : `Lo que sube ${empresa.nombre} para que el equipo lo procese. Un gasto o una factura recibida se convierte en compra con el documento como soporte.`}
    >
      <div className="ui-pila">
        {cliente && deLaFirma.length > 0 && (
          <Panel titulo={`Documentos que tu firma preparó para ti`} total={deLaFirma.length}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Documento</th><th>Fecha</th></tr></thead>
                <tbody>
                  {deLaFirma.map((d) => (
                    <tr key={d.id}>
                      <td>
                        <a href={`/e/${id}/mis-documentos/expediente/${d.id}`} target="_blank" rel="noopener">{d.descripcion || d.nombre}</a>
                        <div className="sub" style={{ margin: 0 }}>{d.descripcion ? `${d.nombre} · ` : ""}{verTamano(d.tamano)}</div>
                      </td>
                      <td>{d.fecha.split("-").reverse().join("/")}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
        {sube && (
          <Panel titulo="Subir documentos">
            <Formulario accion={subirDocumentos.bind(null, id)} boton="Subir" className="ui-form-grilla">
              <label className="completo">Archivos (PDF, JPG o PNG, hasta 25 MB cada uno; desde el celular puedes tomar la foto; los estados bancarios también en Excel, CSV u OFX)
                <input type="file" data-grande name="archivos" accept="application/pdf,image/jpeg,image/png,.xlsx,.csv,.ofx" multiple required />
              </label>
              <label>Qué es
                <select name="categoria" defaultValue="gasto">
                  {Object.entries(CATEGORIAS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>Nota (opcional)<input name="nota" maxLength={500} placeholder="Ej.: pagado con la tarjeta de la empresa" /></label>
            </Formulario>
          </Panel>
        )}

        <Panel titulo="Documentos">
          <nav className="ui-filtros ui-pastillas" aria-label="Filtro">
            {Object.entries(FILTROS).map(([k, v]) => (
              <Link key={k} className="ui-pastilla" aria-current={k === filtro ? "true" : undefined} href={`/e/${id}/recepcion?estado=${k}`}>{v}</Link>
            ))}
          </nav>
          {lista.length === 0 ? (
            <Vacio icono="documento" titulo={filtro === "pendientes" ? "No hay documentos por procesar" : "No hay documentos"} />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Documento</th><th>Qué es</th><th>Subido</th><th>Estado</th>{procesa && <th />}</tr></thead>
                <tbody>
                  {lista.map((r) => (
                    <tr key={r.id} className={r.estado === "descartado" ? "anulado" : undefined}>
                      <td>
                        <a href={`/e/${id}/recepcion/${r.id}`} target="_blank" rel="noopener">{r.nombre}</a>
                        <div className="sub" style={{ margin: 0 }}>{TIPOS[r.tipo] ?? TIPOS_BANCO[r.tipo]} · {verTamano(r.tamano)}</div>
                        {r.nota && <div style={{ fontSize: "0.9rem" }}>«{r.nota}»</div>}
                      </td>
                      <td>{CATEGORIAS[r.categoria]}</td>
                      <td>{r.quien}<div className="sub" style={{ margin: 0 }}>{fechaHora(r.subido_en)}</div></td>
                      <td>
                        <Chip tono={r.estado === "procesado" ? "ok" : r.estado === "descartado" ? "neutro" : "aviso"}>{ESTADOS[r.estado]}</Chip>
                        {r.compra_id && <div><Link href={`/e/${id}/compras/${r.compra_id}`}>Compra {r.compra_ncf ?? "en borrador"}</Link></div>}
                        {r.respuesta && <div style={{ fontSize: "0.9rem" }}>{r.respuesta}</div>}
                        {r.procesador && r.procesado_en && <div className="sub" style={{ margin: 0 }}>{r.procesador} · {fechaHora(r.procesado_en)}</div>}
                      </td>
                      {procesa && (
                        <td style={{ minWidth: 260 }}>
                          {(r.estado === "nuevo" || r.estado === "en_proceso") && (
                            <div className="fila" style={{ gap: 6, flexDirection: "column", alignItems: "stretch" }}>
                              {haceCompras && ["gasto", "factura_recibida"].includes(r.categoria) && (
                                <Link className="ui-boton chico primario" href={`/e/${id}/compras/nueva?recepcion=${r.id}`}>Registrar compra con este documento</Link>
                              )}
                              {haceBancos && r.categoria === "estado_bancario" && TIPOS_BANCO[r.tipo] && (
                                <Link className="ui-boton chico primario" href={`/e/${id}/bancos/importar?recepcion=${r.id}`}>Importar a Bancos</Link>
                              )}
                              {r.estado === "nuevo" && (
                                <Formulario accion={cambiarEstadoRecepcion.bind(null, id, r.id, "en_proceso")} boton="Marcar en proceso" className="fila"><span /></Formulario>
                              )}
                              <Formulario accion={cambiarEstadoRecepcion.bind(null, id, r.id, "procesado")} boton="Marcar procesado" className="fila">
                                <input name="respuesta" placeholder="Respuesta para el cliente (opcional)" aria-label="Respuesta para el cliente" />
                              </Formulario>
                              <Formulario accion={cambiarEstadoRecepcion.bind(null, id, r.id, "descartado")} boton="Descartar" className="fila">
                                <input name="respuesta" placeholder="Motivo (lo verá el cliente)" aria-label="Motivo del descarte" />
                              </Formulario>
                            </div>
                          )}
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
