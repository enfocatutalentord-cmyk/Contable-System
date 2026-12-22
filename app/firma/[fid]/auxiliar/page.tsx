import Link from "next/link";
import { notFound } from "next/navigation";
import { Adjuntos } from "@/app/adjuntos";
import { Formulario } from "@/app/formulario";
import { SaltoDeDia } from "@/app/salto-de-dia";
import { Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { adjuntosDe } from "@/lib/adjuntos-agenda";
import { fechaLarga, verHora } from "@/lib/agenda";
import { cobrosHechos, delCronograma, pendientesDe, repartirAgenda, reporteDelDia, type FilaReporte, type Pendiente } from "@/lib/agenda-auxiliar";
import { seguimientos } from "@/lib/cobranza";
import { paraQuienes } from "@/lib/mi-agenda";
import { propiaConCobros } from "@/lib/cobranza-acceso";
import { conEmpresa, conUsuario, db } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { auxiliarDe } from "@/lib/responsables";
import { TIPOS_TAREA } from "@/lib/tareas";
import { feriadosDe } from "@/lib/tramites";
import { anotarCobroAccion } from "@/app/e/[id]/cobranza-acciones";
import { eliminarPendienteAccion } from "../../adjuntos-acciones";
import { anotarPendienteAccion, cargarPendienteAccion } from "../../auxiliar-acciones";

export const metadata = { title: "Pendientes del día · Empire Tax & Legal" };

const sumar = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const mayuscula = (t: string) => t.replace(/^./, (c) => c.toUpperCase());

// Pendientes del día (reconstrucción 5a): los pendientes de cada persona y el reporte de lo que pasó. Cada quien abre la suya; una
// administradora puede elegir la de otra persona, pero nunca le sale sola (rediseño del 21-dic-2026).
export default async function AgendaAuxiliar({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ persona?: string; dia?: string; de?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(sp.dia ?? "") && !Number.isNaN(Date.parse(`${sp.dia}T00:00:00Z`)) ? sp.dia! : hoy;
  const [equipo, auxiliar, feriados, todos] = await Promise.all([equipoDe(fid), auxiliarDe(fid), feriadosDe(fid), clientesDeFirma(fid, usuario.id, firma.administrador)]);
  const clientes = todos.filter((c) => !c.propia && c.estado_cliente !== "retirado");
  const persona = firma.administrador ? (equipo.find((p) => p.id === sp.persona)?.id ?? usuario.id) : usuario.id;
  const nombre = equipo.find((p) => p.id === persona)?.nombre ?? "";
  const mia = persona === usuario.id;

  const { items, reporte, cronograma } = await conUsuario(usuario.id, async (tx) => ({
    items: await pendientesDe(tx, fid, persona),
    reporte: dia <= hoy ? await reporteDelDia(tx, fid, persona, dia) : null,
    cronograma: await delCronograma(tx, fid, persona, hoy),
  }));
  const agenda = dia >= hoy ? repartirAgenda(items, dia, hoy, feriados) : null;

  // Los seguimientos de cobro salen en la agenda de quien anotó la nota y en la de la auxiliar (si quien mira puede ver los cobros).
  const propia = await propiaConCobros(fid, usuario.id, firma.administrador);
  const { porSeguir, hechos } = propia
    ? await conEmpresa(propia, async (tx) => ({
        porSeguir: (await seguimientos(tx, hoy, dia, dia)).filter((s) => (persona === auxiliar?.id || s.creadoPor === persona)
          && (dia === hoy ? s.abierto : s.fecha === dia && s.abierto)),
        hechos: dia <= hoy ? [...await cobrosHechos(tx, persona, dia)] : [],
      }))
    : { porSeguir: [], hechos: [] as FilaReporte[] };

  // Un mensaje del chat que se quiere pasar a la agenda llega aquí ya escrito.
  let mensaje: { texto: string; empresa_id: string | null } | undefined;
  if (sp.de && /^[0-9a-f-]{36}$/i.test(sp.de)) {
    [mensaje] = await db()<{ texto: string; empresa_id: string | null }[]>`SELECT texto, empresa_id FROM chat_mensajes WHERE id = ${sp.de} AND firma_id = ${fid}`;
    if (mensaje?.empresa_id && !todos.some((c) => c.id === mensaje!.empresa_id)) mensaje = undefined;
  }

  // Los cobros por seguir cuentan arriba como «Para hoy», así que también van en lo pendiente del reporte.
  const pendientesReporte = reporte ? [...reporte.pendiente, ...(dia === hoy ? porSeguir.map((s) => ({ id: s.id, titulo: "Seguimiento de cobro", cliente: s.cliente, comentario: s.nota })) : [])] : [];

  const archivos = await adjuntosDe(fid, items.map((i) => i.id));
  const rotulo = mia ? "Mis pendientes del día" : `Agenda de ${nombre}`;
  const paraElegir = firma.administrador ? equipo : await paraQuienes(fid, usuario.id, false);
  const enlace = (d: string) => `/firma/${fid}/auxiliar?${new URLSearchParams({ ...(firma.administrador ? { persona } : {}), dia: d })}`;

  const tarjeta = (p: Pendiente) => {
    const atrasado = p.hasta < hoy && dia === hoy;
    const accion = (a: "hecha" | "en_proceso" | "en_espera" | "mover" | "pendiente" | "comentar" | "cancelar" | "modificar") => anotarPendienteAccion.bind(null, fid, p.id, a);
    return (
      <div key={p.id} className="tarjeta" style={{ marginBottom: 10 }}>
        <div className="entre">
          <div>
            <strong>{p.hora && `${verHora(p.hora)} · `}{p.titulo}</strong>
            <div className="sub" style={{ margin: 0 }}>
              {p.empresa_id && <><Link href={`/e/${p.empresa_id}`}>{p.cliente}</Link> · </>}
              {TIPOS_TAREA[p.tipo]}{p.creador && p.creado_por !== persona && ` · lo cargó ${p.creador}`}
              {p.enlace && <> · <Link href={p.enlace}>Abrir de dónde salió</Link></>}
            </div>
            {p.comentario && <div style={{ marginTop: 4, whiteSpace: "pre-wrap" }}>{p.comentario}</div>}
          </div>
          <div className="fila" style={{ gap: 6, alignItems: "center" }}>
            {atrasado && <Chip tono="peligro">Viene del {verFecha(p.hasta)}</Chip>}
            {p.estado === "en_proceso" && <Chip tono="info">En proceso</Chip>}
            {p.estado === "en_espera" && <Chip tono="aviso">{p.desde > hoy ? `En espera hasta el ${verFecha(p.desde)}` : "En espera: toca volver a verlo"}</Chip>}
          </div>
        </div>
        <div className="fila" style={{ marginTop: 8, alignItems: "start" }}>
          <details>
            <summary>Realizado</summary>
            <Formulario accion={accion("hecha")} boton="Marcar realizado" className="fila">
              <label style={{ flex: "1 1 240px" }}>Comentario (opcional)<input name="comentario" maxLength={500} /></label>
            </Formulario>
          </details>
          <details>
            <summary>En espera</summary>
            <Formulario accion={accion("en_espera")} boton="Dejar en espera" className="fila">
              <label style={{ flex: "2 1 220px" }}>Qué se espera<input name="comentario" required maxLength={500} /></label>
              <label>Volver a verlo el<input type="date" name="fecha" min={sumar(hoy, 1)} defaultValue={sumar(hoy, 1)} required /></label>
            </Formulario>
          </details>
          <details>
            <summary>Pasar a otra fecha</summary>
            <Formulario accion={accion("mover")} boton="Pasar" className="fila">
              <label>Nueva fecha<input type="date" name="fecha" min={hoy} defaultValue={sumar(hoy, 1)} required /></label>
              <label style={{ flex: "2 1 220px" }}>Nota<input name="comentario" required maxLength={500} placeholder="Ej.: dijo que responde el viernes" /></label>
            </Formulario>
          </details>
          <details>
            <summary>Comentario</summary>
            <Formulario accion={accion("comentar")} boton="Guardar" className="fila">
              <label style={{ flex: "1 1 240px" }}>Comentario<input name="comentario" required maxLength={500} /></label>
            </Formulario>
          </details>
          <details>
            <summary>Modificar</summary>
            <Formulario key={`${p.titulo}${p.hasta}${p.hora}`} accion={accion("modificar")} boton="Guardar los cambios" className="fila">
              <label style={{ flex: "2 1 220px" }}>Qué hay que hacer<input name="titulo" required maxLength={200} defaultValue={p.titulo} /></label>
              <label>Fecha<input type="date" name="fecha" defaultValue={p.hasta} required /></label>
              <label>Hora<input type="time" name="hora" defaultValue={p.hora ?? ""} /></label>
            </Formulario>
          </details>
          <details>
            <summary>Anular</summary>
            <Formulario accion={accion("cancelar")} boton="Anular este pendiente" className="fila">
              <label style={{ flex: "1 1 240px" }}>Por qué (queda constancia)<input name="comentario" required maxLength={480} /></label>
            </Formulario>
          </details>
          {p.creado_por === usuario.id && ["asignada", "recordatorio", "nota"].includes(p.tipo) && (
            <details>
              <summary>Eliminar</summary>
              <p className="sub">Se borra del todo, con sus fotos y comentarios. Es para lo que anotaste por error.</p>
              <Formulario accion={eliminarPendienteAccion.bind(null, fid, p.id)} boton="Sí, eliminar" className="fila boton-chico"><span /></Formulario>
            </details>
          )}
          <Adjuntos firmaId={fid} destino={{ tipo: "tarea", id: p.id }} lista={archivos.get(p.id)} usuarioId={usuario.id} administrador={firma.administrador} />
          {p.estado !== "en_proceso" && (
            <Formulario accion={accion("en_proceso")} boton="En proceso" className="fila boton-chico"><span /></Formulario>
          )}
          {(p.estado === "en_espera" || p.estado === "en_proceso") && (
            <Formulario accion={accion("pendiente")} boton={p.estado === "en_espera" ? "Quitar la espera" : "Volver a pendiente"} className="fila boton-chico"><span /></Formulario>
          )}
        </div>
      </div>
    );
  };

  const filas = (titulo: string, lista: (FilaReporte & { extra?: string; reabrir?: boolean })[]) => (
    <div style={{ marginBottom: 12 }}>
      <h3 style={{ margin: "0 0 6px" }}>{titulo} ({lista.length})</h3>
      {lista.length === 0 ? <p className="sub" style={{ margin: 0 }}>Nada.</p> : (
        <ul style={{ margin: 0, paddingLeft: 18 }}>
          {lista.map((f) => (
            <li key={f.id}>
              {f.titulo}{f.cliente && ` · ${f.cliente}`}{f.extra && ` · ${f.extra}`}
              {f.comentario && <span className="sub"> · {f.comentario.length > 160 ? `${f.comentario.slice(0, 160)}…` : f.comentario}</span>}
              {f.reabrir && <Formulario accion={anotarPendienteAccion.bind(null, fid, f.id, "pendiente")} boton="Reabrir" className="fila boton-chico"><span /></Formulario>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const titulo = `${mayuscula(fechaLarga(dia))}${dia === hoy ? " · hoy" : ""}`;
  const realizados = reporte ? [...reporte.realizado.map((f) => ({ ...f, reabrir: true })), ...hechos] : [];

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: rotulo }]}
      titulo={rotulo}
      descripcion={`${mia ? "Tus pendientes" : `Los pendientes de ${nombre}`}. Lo que no se hace pasa solo al siguiente día laborable; lo que está en espera vuelve en la fecha que se le puso. Lo realizado de un cliente queda en su bitácora y en su reporte del mes.`}
    >
      {firma.administrador && !auxiliar && (
        <p className="ui-nota aviso" style={{ marginBottom: 14 }}>
          Todavía no está elegido quién recibe la agenda. Márcalo en <Link href={`/firma/${fid}/equipo`}>Personas y accesos › Responsable de</Link>.
        </p>
      )}
      <nav className="ui-filtros" aria-label="Día">
        <Link className="ui-boton chico" href={enlace(sumar(dia, -1))}>← Día anterior</Link>
        <strong>{titulo}</strong>
        <Link className="ui-boton chico" href={enlace(sumar(dia, 1))}>Día siguiente →</Link>
        {dia !== hoy && <Link className="ui-boton chico" href={enlace(hoy)}>Hoy</Link>}
        <SaltoDeDia base={`/firma/${fid}/auxiliar`} otros={firma.administrador ? { persona } : {}} valor={dia} />
        {firma.administrador && (
          <form method="get" className="ui-fila" style={{ marginLeft: "auto", alignItems: "flex-end" }}>
            <input type="hidden" name="dia" value={dia} />
            <label>Agenda de
              <select name="persona" defaultValue={persona}>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
            </label>
            <button className="ui-boton" type="submit">Ver</button>
          </form>
        )}
      </nav>

      {agenda && dia === hoy && (
        <Cifras>
          <Cifra etiqueta="Para hoy" valor={agenda.deHoy.length + porSeguir.length} tono={agenda.deHoy.length + porSeguir.length ? "aviso" : "neutro"} />
          <Cifra etiqueta="Vienen de antes" valor={agenda.deAntes.length} tono={agenda.deAntes.length ? "peligro" : "neutro"} />
          <Cifra etiqueta="En espera" valor={agenda.espera.length} />
          <Cifra etiqueta="Realizado hoy" valor={realizados.length} tono={realizados.length ? "ok" : "neutro"} />
        </Cifras>
      )}

      <div className="ui-pila">
        {reporte && (
          <details className="ui-panel">
            <summary><strong>Realizado{dia === hoy ? " hoy" : ""}: {realizados.length}</strong></summary>
            <div className="cuerpo">{filas("Realizado", realizados)}<p className="sub" style={{ margin: 0 }}>Al reabrir vuelve a pendiente y ahí se puede modificar.</p></div>
          </details>
        )}

        <details className="ui-panel" open={Boolean(mensaje) || undefined}>
          <summary><strong>Cargar un pendiente</strong></summary>
          <div className="cuerpo">
            <Formulario key={sp.de ?? "nuevo"} accion={cargarPendienteAccion.bind(null, fid)} boton="Cargar en la agenda" className="fila">
              <label style={{ flex: "3 1 280px" }}>Qué hay que hacer<input name="que" required maxLength={200} defaultValue={mensaje?.texto.replace(/\s+/g, " ").slice(0, 200)} placeholder="Ej.: hacerle una carta al cliente" /></label>
              <label style={{ flex: "2 1 220px" }}>Cliente (si aplica)
                <select name="empresa" defaultValue={mensaje?.empresa_id ?? ""}>
                  <option value="">Ninguno</option>
                  {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </select>
              </label>
              {paraElegir.length > 1 && (
                <label>Para quién
                  <select name="persona" defaultValue={persona}>{paraElegir.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
                </label>
              )}
              <label>Fecha<input type="date" name="fecha" min={hoy} defaultValue={dia < hoy ? hoy : dia} required /></label>
              <label>Hora (opcional)<input type="time" name="hora" /></label>
            </Formulario>
          </div>
        </details>

        {cronograma > 0 && dia === hoy && (
          <p className="ui-nota" style={{ margin: 0 }}>
            Además, {mia ? "tienes" : "tiene"} {cronograma} {cronograma === 1 ? "tarea" : "tareas"} del cronograma sin hacer. Se marcan en{" "}
            <Link href={`/firma/${fid}/tareas?${mia ? "mias=1" : `persona=${persona}`}`}>Tareas del mes</Link>.
          </p>
        )}
        {agenda?.pasan && (
          <p className="ui-nota" style={{ margin: 0 }}>Hoy no es día laborable: {agenda.pasan.cuantos} {agenda.pasan.cuantos === 1 ? "pendiente pasa" : "pendientes pasan"} al {fechaLarga(agenda.pasan.dia)}.</p>
        )}

        {agenda && agenda.deAntes.length > 0 && <Panel titulo="Vienen de antes">{agenda.deAntes.map(tarjeta)}</Panel>}
        {agenda && (agenda.deHoy.length > 0 || porSeguir.length === 0) && (
          <Panel titulo={dia === hoy ? "Para hoy" : "Para ese día"}>
            {agenda.deHoy.length === 0
              ? <Vacio icono="check" titulo="No hay pendientes" texto={dia === hoy ? "Lo que se cargue para hoy sale aquí." : "Todavía no hay nada para ese día."} />
              : agenda.deHoy.map(tarjeta)}
          </Panel>
        )}

        {porSeguir.length > 0 && (
          <Panel titulo="Cobros por seguir">
            <ul style={{ margin: "0 0 6px", paddingLeft: 18 }}>
              {porSeguir.map((s) => (
                <li key={s.id}>
                  <Link href={`/e/${propia}/cxc/lista?cliente=${s.clienteId}`}><strong>{s.cliente}</strong></Link>
                  {s.promesa ? " · prometió pagar" : ""}{s.fecha < dia ? ` · era el ${verFecha(s.fecha)}` : ""} · {s.nota.length > 120 ? `${s.nota.slice(0, 120)}…` : s.nota}
                  <details>
                    <summary>Cambiar fecha, comentar o quitar</summary>
                    <Formulario accion={anotarCobroAccion.bind(null, propia!, s.clienteId)} boton="Guardar" className="fila">
                      <label style={{ flex: "2 1 220px" }}>Comentario<input name="nota" required maxLength={2000} /></label>
                      <label>Volver a verlo el (vacío = quitar de la agenda)<input type="date" name="seguimiento" min={hoy} defaultValue={s.fecha < hoy ? hoy : s.fecha} /></label>
                    </Formulario>
                  </details>
                </li>
              ))}
            </ul>
            <p className="sub" style={{ margin: 0 }}>Se dan por hechos al anotar en el cliente lo que dijo.</p>
          </Panel>
        )}

        {agenda && dia === hoy && agenda.espera.length > 0 && (
          <details className="ui-panel">
            <summary><strong>En espera ({agenda.espera.length})</strong></summary>
            <div className="cuerpo">{agenda.espera.map(tarjeta)}</div>
          </details>
        )}
        {agenda && dia === hoy && agenda.proximos.length > 0 && (
          <details className="ui-panel">
            <summary><strong>Para otros días ({agenda.proximos.length})</strong></summary>
            <div className="cuerpo">
              <ul style={{ margin: 0, paddingLeft: 18 }}>
                {agenda.proximos.map((p) => <li key={p.id}><Link href={enlace(p.desde)}>{verFecha(p.desde)}</Link> · {p.titulo}{p.cliente && ` · ${p.cliente}`}</li>)}
              </ul>
            </div>
          </details>
        )}

        {reporte && (
          <Panel titulo={`Reporte del día · ${verFecha(dia)}`}>
            {filas(dia === hoy ? "Pendiente" : "Quedó pendiente", pendientesReporte)}
            {filas("En espera", reporte.espera.map((f) => ({ ...f, extra: `hasta el ${verFecha(f.hasta)}` })))}
            {filas("Pasado a otro día", reporte.movido.map((f) => ({ ...f, extra: `del ${verFecha(f.de)} al ${verFecha(f.a)}` })))}
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
