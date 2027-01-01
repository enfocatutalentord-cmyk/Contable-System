import Link from "next/link";
import { Descargar } from "@/app/descargar";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { plantillasDe } from "@/lib/mensajes-db";
import { ESTADOS_GESTION, leerFiltrosBitacora, listarGestiones, moverMes, nombreMes, ORIGENES, TIPOS_GESTION, verTiempo } from "@/lib/bitacora";
import { conEmpresa } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { anotarGestion, borrarGestion, cambiarEstadoGestion } from "../bitacora-acciones";

export const metadata = { title: "Bitácora · Empire Tax & Legal" };

// Bitácora de gestiones del cliente (bloque 3a, Documento maestro, sección 8): lo que se hace por el cliente, a mano o solo.
export default async function Bitacora({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { empresa, permisos, usuario } = await accesoEmpresa(id);
  const hoy = hoyISO();
  const f = leerFiltrosBitacora(sp, hoy);
  const equipo = await equipoDe(empresa.firma_id);
  const nombres = new Map(equipo.map((p) => [p.id, p.nombre]));
  const gestiones = await conEmpresa(id, (tx) => listarGestiones(tx, f, nombres));
  const registra = puede(permisos, "registrar");
  const consulta = (m: string) => `/e/${id}/bitacora?${new URLSearchParams({ ...f, mes: m }).toString()}`;
  const abiertas = gestiones.filter((g) => g.estado !== "hecha").length;
  // Mensajes de WhatsApp (bloque 3c): cualquiera de los predeterminados, con los datos de la ficha (el de requisitos y el del trámite salen desde su trabajo o su trámite, ya con sus datos).
  const mensajes = puede(permisos, "exportar") && !(await soloCliente(empresa.firma_id, usuario.id))
    ? (await plantillasDe(empresa.firma_id)).filter((p) => !p.clave.startsWith("correo_") && !["estado_tramite", "requisitos_servicio", "entrega_tramite", "entrega_solicitud", "cronograma_tramite", "fuera_606", "info_taller", "encuesta_taller", "tarea_taller", "certificado_taller"].includes(p.clave)).map((p) => ({ clave: p.clave, nombre: p.nombre })) : [];

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Bitácora del cliente" }]}
      titulo="Bitácora"
      descripcion={`Todo lo que se hace por ${empresa.nombre}: lo que anota la coordinación y lo que el sistema registra solo (facturas emitidas, declaraciones presentadas, documentos procesados, notificaciones y mensajes de WhatsApp enviados). Sale en el reporte mensual del cliente.`}
      acciones={<>
        <Link className="ui-boton primario" href={`/e/${id}/bitacora/reporte?mes=${f.mes}`}>Reporte mensual</Link>
        {puede(permisos, "exportar") && <Descargar href={`/e/${id}/exportar/bitacora?mes=${f.mes}`} />}
      </>}
    >
      <div className="ui-pila">
        {mensajes.length > 0 && (
          <Panel titulo="Enviar un mensaje por WhatsApp" id="mensaje">
            <p className="sub" style={{ marginTop: 0 }}>Bienvenida, saludo de los lunes, requerimientos, citas… Se llena con los datos de la ficha y queda anotado aquí al enviarlo.</p>
            <EnviarWhatsApp empresaId={id} opciones={mensajes} etiqueta="Preparar mensaje" />
          </Panel>
        )}

        {registra && (
          <Panel titulo="Anotar una gestión">
          <Formulario accion={anotarGestion.bind(null, id)} boton="Anotar" className="ui-form-grilla">
            <label>Fecha<input type="date" name="fecha" defaultValue={hoy} required /></label>
            <label>Tipo
              <select name="tipo" defaultValue="tramite">
                {Object.entries(TIPOS_GESTION).filter(([k]) => k !== "factura" && k !== "documento").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label className="completo">Qué se hizo<input name="descripcion" required maxLength={1000} placeholder="Ej.: Se gestionó la certificación de la DGII" /></label>
            <label>Responsable
              <select name="responsable" defaultValue={usuario.id}>
                {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
            <label>Entrega<input type="date" name="entrega" /></label>
            <label>Tiempo dedicado<span style={{ display: "flex", gap: 6, alignItems: "center" }}><input name="horas" inputMode="numeric" maxLength={2} placeholder="h" style={{ width: 56 }} aria-label="Horas" /> h <input name="minutos" inputMode="numeric" maxLength={3} placeholder="min" style={{ width: 64 }} aria-label="Minutos" /> min</span></label>
            <label>Estado
              <select name="estado" defaultValue="hecha">
                {Object.entries(ESTADOS_GESTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Soporte (PDF, JPG o PNG)<input type="file" data-grande name="archivo" accept="application/pdf,image/jpeg,image/png" /></label>
          </Formulario>
          </Panel>
        )}

        <Panel titulo="Gestiones">
          <nav className="ui-filtros" aria-label="Mes">
            <Link className="ui-boton chico" href={consulta(moverMes(f.mes, -1))}>← {nombreMes(moverMes(f.mes, -1))}</Link>
            <strong style={{ textTransform: "capitalize" }}>{nombreMes(f.mes)}</strong>
            <Link className="ui-boton chico" href={consulta(moverMes(f.mes, 1))}>{nombreMes(moverMes(f.mes, 1))} →</Link>
          </nav>
          <form className="ui-filtros" aria-label="Filtros">
            <input type="hidden" name="mes" value={f.mes} />
            <label>Tipo<select name="tipo" defaultValue={f.tipo}><option value="">Todos</option>{Object.entries(TIPOS_GESTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Estado<select name="estado" defaultValue={f.estado}><option value="">Todos</option>{Object.entries(ESTADOS_GESTION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label>Responsable<select name="responsable" defaultValue={f.responsable}><option value="">Todos</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
            <button className="ui-boton">Filtrar</button>
          </form>
          <p className="sub">{gestiones.length} {gestiones.length === 1 ? "gestión" : "gestiones"} en el mes{abiertas ? ` · ${abiertas} sin terminar` : ""}.</p>
          {gestiones.length === 0 ? (
            <Vacio titulo="No hay gestiones en este mes" texto="Prueba con otro mes o quita los filtros." />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Fecha</th><th>Tipo</th><th>Qué se hizo</th><th>Responsable</th><th>Entrega</th><th>Tiempo</th><th>Estado</th>{registra && <th />}</tr></thead>
                <tbody>
                  {gestiones.map((g) => (
                    <tr key={g.id}>
                      <td>{verFecha(g.fecha)}</td>
                      <td>{TIPOS_GESTION[g.tipo]}<div className="sub" style={{ margin: 0 }}>{ORIGENES[g.origen]}</div></td>
                      <td>{g.descripcion}{g.documento_id && <> · <a href={`/e/${id}/documentos/${g.documento_id}`} target="_blank" rel="noreferrer">soporte</a></>}</td>
                      <td>{g.responsable ?? "—"}</td>
                      <td style={g.entrega && g.entrega < hoy && g.estado !== "hecha" ? { color: "var(--peligro)" } : undefined}>{g.entrega ? verFecha(g.entrega) : "—"}</td>
                      <td style={{ whiteSpace: "nowrap" }}>{verTiempo(g.minutos)}</td>
                      <td><Chip tono={g.estado === "hecha" ? "ok" : "aviso"}>{ESTADOS_GESTION[g.estado]}</Chip></td>
                      {registra && (
                        <td>
                          <div className="ui-fila">
                            {g.estado !== "hecha" && <Formulario accion={cambiarEstadoGestion.bind(null, id, g.id, "hecha")} boton="Hecha" className="fila"><span /></Formulario>}
                            {g.estado === "pendiente" && <Formulario accion={cambiarEstadoGestion.bind(null, id, g.id, "en_proceso")} boton="En proceso" className="fila"><span /></Formulario>}
                            {g.origen === "manual" && <Formulario accion={borrarGestion.bind(null, id, g.id)} boton="Borrar" className="fila"><span /></Formulario>}
                          </div>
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
