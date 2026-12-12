import Link from "next/link";
import { Adjuntos } from "@/app/adjuntos";
import { Formulario } from "@/app/formulario";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { adjuntosDe } from "@/lib/adjuntos-agenda";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conUsuario } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { ALCANCES, DIAS_SEMANA, generarTareas, listarPlantillas, listarTareas, SECCIONES_TAREA, TIPOS_TAREA, veTarea, type SeccionTarea } from "@/lib/tareas";
import { verHora } from "@/lib/agenda";
import { misPasosDeTramite } from "./mis-tramites";
import { enProcesoAccion, guardarPlantilla, marcarTareaAccion } from "../../tareas-acciones";

// Tareas del mes (bloque 3b): el cronograma del manual hecho tareas, con estado. Se generan solas al abrir la pantalla para el mes en curso y
// los siguientes; las de un cliente, al hacerse, quedan en su bitácora. Entrega D: cada tarea le cae a su responsable («Responsable de»); la
// administradora ve todas y las demás personas, las suyas, las que no tienen responsable y las que anotaron.
// Rediseño R2: la misma pantalla en dos lugares. En la Firma, el trabajo a los clientes; en Contabilidad Empire, las de igualas y cobros.
export async function VistaTareas({ fid, sp, seccion }: { fid: string; sp: { mes?: string; mias?: string; editar?: string; persona?: string; hechas?: string }; seccion: SeccionTarea }) {
  const { firma, usuario } = await accesoFirma(fid, false);
  const ruta = seccion === "firma" ? `/firma/${fid}/tareas` : `/firma/${fid}/empire/tareas`;
  const hoy = hoyISO();
  const actual = hoy.slice(0, 7);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : actual;
  const { tareas, plantillas, equipo } = await conUsuario(usuario.id, async (tx) => {
    if (mes >= actual) await generarTareas(tx, fid, mes);
    // «Solo las mías» en la Firma junta lo de las dos secciones: a cada quien le sale todo lo que le toca en un solo lugar.
    const cuales = seccion === "firma" && sp.mias === "1" ? null : seccion;
    return { tareas: await listarTareas(tx, fid, mes, cuales, mes === actual), plantillas: await listarPlantillas(tx, fid, seccion), equipo: await equipoDe(fid) };
  });
  const mias = sp.mias === "1";
  const persona = firma.administrador && equipo.some((p) => p.id === sp.persona) ? sp.persona! : "";
  const visibles = tareas.filter((t) => veTarea(t, usuario.id, firma.administrador)
    && (!mias || t.responsable_id === usuario.id) && (!persona || t.responsable_id === persona));
  const pasos = seccion === "firma" ? await misPasosDeTramite(fid, usuario.id, firma.administrador, hoy) : [];
  // Lo hecho sale de la lista; se ve aparte con «Ver las hechas».
  const verHechas = sp.hechas === "1";
  const enLista = visibles.filter((t) => (t.estado === "hecha") === verHechas);
  const nHechas = visibles.filter((t) => t.estado === "hecha").length;
  const archivos = await adjuntosDe(fid, enLista.map((t) => t.id));
  const atrasadas = visibles.filter((t) => t.estado !== "hecha" && t.hasta < hoy);
  const sinNadie = visibles.filter((t) => t.estado !== "hecha" && !t.responsable_id).length;
  const deHoy = visibles.filter((t) => t.estado !== "hecha" && t.desde <= hoy && t.hasta >= hoy);
  const enlace = (m: string, extra: Record<string, string> = {}) => `${ruta}?${new URLSearchParams({ mes: m, ...(mias ? { mias: "1" } : {}), ...(verHechas ? { hechas: "1" } : {}), ...extra })}`;
  const enEdicion = plantillas.find((p) => p.id === sp.editar);
  const cuando = (p: (typeof plantillas)[number]) => p.dia_semana ? `Cada ${DIAS_SEMANA[p.dia_semana]}` : p.dia_desde === p.dia_hasta ? `Día ${p.dia_desde}` : `Día ${p.dia_desde} al ${p.dia_hasta}`;

  const pendientes = visibles.filter((t) => t.estado !== "hecha").length;
  const titulo = seccion === "firma" ? "Tareas del mes" : "Tareas de cobro";

  return (
    <Pagina
      migas={[{ texto: seccion === "firma" ? "Firma" : "Contabilidad" }, { texto: titulo }]}
      titulo={titulo}
      descripcion={seccion === "firma"
        ? "El cronograma, lo asignado y los recordatorios. Cada tarea le cae sola a su responsable. Las de un cliente, al marcarlas hechas, quedan en su bitácora. Las de igualas y cobros están en Contabilidad › Tareas de cobro."
        : "Las tareas del cronograma de igualas y cobros de Empire: revisar las igualas, emitir sus facturas y cobrarlas. Cada una le cae a su responsable."}
      acciones={<>
        <Link className="ui-boton" href={`${ruta}?${new URLSearchParams({ mes, ...(mias ? {} : { mias: "1" }) })}`}>{mias ? "Ver todas" : "Solo las mías"}</Link>
        {firma.administrador && <Link className="ui-boton primario" href={`/firma/${fid}/chat?asignar=1`}>Asignar algo</Link>}
      </>}
    >
      {sinNadie > 0 && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          {sinNadie === 1 ? "1 tarea pendiente no tiene" : `${sinNadie} tareas pendientes no tienen`} responsable.{" "}
          {firma.administrador ? <>Elígelo en <Link href={`/firma/${fid}/equipo`}>Personas y accesos › Responsable de</Link>.</> : "Pídele a una administradora que lo elija en «Responsable de»."}
        </p>
      )}
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={enlace(moverMes(mes, -1))}>← {nombreMes(moverMes(mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
        <Link className="ui-boton chico" href={enlace(moverMes(mes, 1))}>{nombreMes(moverMes(mes, 1))} →</Link>
        {firma.administrador && (
          <form method="get" className="ui-fila" style={{ marginLeft: "auto", alignItems: "flex-end" }}>
            <input type="hidden" name="mes" value={mes} />
            <label>Persona
              <select name="persona" defaultValue={persona}>
                <option value="">Todo el equipo</option>
                {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
            <button className="ui-boton" type="submit">Ver</button>
          </form>
        )}
      </nav>
      <Cifras>
        <Cifra etiqueta="Sin terminar" valor={pendientes} />
        <Cifra etiqueta="En proceso" valor={visibles.filter((t) => t.estado === "en_proceso").length} />
        <Cifra etiqueta="Atrasadas" valor={atrasadas.length} tono={atrasadas.length ? "peligro" : "neutro"} />
        <Cifra etiqueta="Para hoy" valor={deHoy.length} tono={deHoy.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Sin responsable" valor={sinNadie} tono={sinNadie ? "aviso" : "neutro"} />
      </Cifras>

      <div className="ui-pila">
        <Panel titulo={verHechas ? "Tareas hechas" : mias ? "Mis tareas" : "Tareas por hacer"}
          acciones={(verHechas || nHechas > 0) && (
            <Link className="ui-boton chico" href={`${ruta}?${new URLSearchParams({ mes, ...(mias ? { mias: "1" } : {}), ...(persona ? { persona } : {}), ...(verHechas ? {} : { hechas: "1" }) })}`}>
              {verHechas ? "Volver a las pendientes" : `Ver las hechas (${nHechas})`}
            </Link>
          )}>
          {enLista.length === 0 ? (
            <Vacio icono="check" titulo={verHechas ? "No hay tareas hechas" : nHechas ? "Todo está hecho" : mes < actual ? "No hubo tareas en ese mes" : "No hay tareas"} />
          ) : (
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cuándo</th><th>Tarea</th><th>Cliente</th><th>Responsable</th><th>Estado</th></tr></thead>
                <tbody>
                  {enLista.map((t) => {
                    const atrasada = t.estado !== "hecha" && t.hasta < hoy;
                    return (
                      <tr key={t.id} style={t.estado === "hecha" ? { opacity: 0.6 } : undefined}>
                        <td>
                          {t.desde === t.hasta ? verFecha(t.desde) : `${verFecha(t.desde)} al ${verFecha(t.hasta)}`}{t.hora && ` · ${verHora(t.hora)}`}
                          {atrasada && <> <Chip tono="peligro">Atrasada</Chip></>}
                          {t.estado === "en_proceso" && <> <Chip tono="info">En proceso</Chip></>}
                          {t.estado === "en_espera" && <> <Chip tono="aviso">En espera</Chip></>}
                        </td>
                        <td>
                          {t.tramite_id && t.empresa_id ? <Link href={`/firma/${fid}/tramites/${t.empresa_id}/${t.tramite_id}`}>{t.titulo}</Link>
                            : t.solicitud_id && t.empresa_id ? <Link href={`/e/${t.empresa_id}/solicitudes/${t.solicitud_id}`}>{t.titulo}</Link> : t.titulo}
                          {t.tipo !== "cronograma" && <div className="sub" style={{ margin: 0 }}>{TIPOS_TAREA[t.tipo]}</div>}
                          <Adjuntos firmaId={fid} destino={{ tipo: "tarea", id: t.id }} lista={archivos.get(t.id)} usuarioId={usuario.id} administrador={firma.administrador} />
                        </td>
                        <td>{t.empresa_id ? <Link href={`/e/${t.empresa_id}/bitacora`}>{t.cliente}</Link> : seccion === "empire" ? "Empire" : "—"}</td>
                        <td>{t.responsable_id === usuario.id ? <strong>Tú</strong> : t.responsable ?? <span className="sub">Sin responsable</span>}</td>
                        <td style={{ whiteSpace: "nowrap" }}>
                          {t.estado === "hecha"
                            ? <><Chip tono="ok">Hecha{t.hecha_por && ` por ${t.hecha_por}`}</Chip><Formulario accion={marcarTareaAccion.bind(null, fid, t.id, false)} boton="Reabrir" className="fila boton-chico"><span /></Formulario></>
                            : <>
                                <Formulario accion={enProcesoAccion.bind(null, fid, t.id, t.estado !== "en_proceso")} boton={t.estado === "en_proceso" ? "Volver a pendiente" : "En proceso"} className="fila boton-chico"><span /></Formulario>
                                <Formulario accion={marcarTareaAccion.bind(null, fid, t.id, true)} boton="Hecha" className="fila boton-chico"><span /></Formulario>
                              </>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        {pasos.length > 0 && (
          <Panel titulo="Pasos de trámites que te tocan">
            <p className="sub">De los trámites donde eres responsable: lo atrasado y lo de los próximos 5 días.</p>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {pasos.map((x) => (
                <li key={`${x.tramite}:${x.paso}`}>
                  <Link href={`/firma/${fid}/tramites/${x.empresa}/${x.tramite}`}>{x.paso}</Link> · {x.cliente} · «{x.nombre}» · {verFecha(x.vence)}{x.espera && " · esperando al cliente"}
                  {x.vence < hoy && <> <Chip tono="peligro">Atrasado</Chip></>}
                </li>
              ))}
            </ul>
          </Panel>
        )}

        <Panel titulo="Cronograma">
          <p className="sub">Las tareas que se generan cada mes. {firma.administrador ? "Los cambios valen desde las tareas que se generen después." : "Lo ajusta un administrador de la firma."}</p>
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cuándo</th><th>Tarea</th><th>Para</th><th>Responsable</th><th>Activa</th>{firma.administrador && <th />}</tr></thead>
              <tbody>
                {plantillas.map((p) => (
                  <tr key={p.id} style={p.activa ? undefined : { opacity: 0.55 }}>
                    <td>{cuando(p)}</td><td>{p.titulo}</td><td>{ALCANCES[p.alcance]}</td><td>{p.responsable ?? "—"}</td><td><Chip tono={p.activa ? "ok" : "neutro"}>{p.activa ? "Sí" : "No"}</Chip></td>
                    {firma.administrador && <td className="num"><Link href={`${enlace(mes, { editar: p.id })}#cronograma-form`}>Editar</Link></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
        {firma.administrador && (
          <Panel id="cronograma-form" titulo={enEdicion ? "Editar tarea del cronograma" : "Agregar tarea al cronograma"}
            acciones={enEdicion && <Link className="ui-boton chico" href={enlace(mes)}>Cancelar</Link>}>
            <Formulario key={enEdicion?.id ?? "nueva"} accion={guardarPlantilla.bind(null, fid, enEdicion?.id ?? null)} boton="Guardar" className="fila">
              <label style={{ flex: "3 1 320px" }}>Tarea<input name="titulo" defaultValue={enEdicion?.titulo} required maxLength={200} /></label>
              <label style={{ width: 110 }}>Del día<input name="dia_desde" type="number" min={1} max={31} defaultValue={enEdicion?.dia_desde ?? ""} /></label>
              <label style={{ width: 110 }}>Al día<input name="dia_hasta" type="number" min={1} max={31} defaultValue={enEdicion?.dia_hasta ?? ""} /></label>
              <label>O cada semana el
                <select name="dia_semana" defaultValue={enEdicion?.dia_semana ?? ""}>
                  <option value="">— (por días del mes)</option>
                  {DIAS_SEMANA.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
                </select>
              </label>
              <label>Se ve en
                <select name="seccion" defaultValue={enEdicion?.seccion ?? seccion}>
                  {Object.entries(SECCIONES_TAREA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              <label>Para
                <select name="alcance" defaultValue={enEdicion?.alcance ?? "firma"}>
                  {Object.entries(ALCANCES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </select>
              </label>
              {enEdicion && (
                <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <input type="checkbox" name="activa" defaultChecked={enEdicion.activa} style={{ minHeight: 0 }} /> Activa
                </label>
              )}
            </Formulario>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
