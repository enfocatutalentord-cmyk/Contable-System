import Link from "next/link";
import { notFound } from "next/navigation";
import { SaltoDeDia } from "@/app/salto-de-dia";
import { Adjuntos } from "@/app/adjuntos";
import { Formulario } from "@/app/formulario";
import { adjuntosDe } from "@/lib/adjuntos-agenda";
import { Chip, Pagina, Panel, Vacio, type Tono } from "@/app/ui/componentes";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { DURACIONES, ESTADOS_CITA, fechaLarga, listarCitas, MODALIDADES, terminaA, verHora, type Cita } from "@/lib/agenda";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { seguimientos } from "@/lib/cobranza";
import { propiaConCobros } from "@/lib/cobranza-acceso";
import { conEmpresa, conUsuario } from "@/lib/db";
import { recordatoriosEntre, veTarea } from "@/lib/tareas";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { nombreCorto } from "@/lib/nombre-corto";
import { cancelarCitaAccion, crearCitaAccion, crearRecordatorioAccion, moverCitaAccion, realizarCitaAccion } from "../../agenda-acciones";
import { marcarTareaAccion } from "../../tareas-acciones";

export const metadata = { title: "Agenda de citas · Empire Tax & Legal" };

const SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIA_LARGO = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const finDeMes = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5, 7)), 0)).toISOString().slice(0, 10);
const sumar = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

type Fila = Cita & { cliente: string };
const TONO_CITA: Record<string, Tono> = { programada: "aviso", realizada: "ok", cancelada: "peligro" };

// Agenda de citas (Prioridad 3, P3c): las reuniones con clientes y prospectos. Cada cita queda en la ficha de su cliente; el recordatorio sale por
// WhatsApp con un clic. Sin conexión con Google Calendar.
export default async function Agenda({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; dia?: string; cliente?: string; nueva?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound(); // solo el equipo de la firma
  const hoy = hoyISO();
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(sp.dia ?? "") ? sp.dia! : null;
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : (dia ?? hoy).slice(0, 7);
  const diaElegido = dia ?? (mes === hoy.slice(0, 7) ? hoy : `${mes}-01`);
  const todos = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia && c.estado_cliente !== "retirado");
  const elegido = todos.find((c) => c.id === sp.cliente) ?? null;
  const clientes = elegido ? [elegido] : todos;
  const equipo = await equipoDe(fid);
  const nombreDe = new Map(equipo.map((p) => [p.id, p.nombre]));

  // Un solo recorrido: el mes mostrado y los próximos 30 días.
  const desde = [`${mes}-01`, hoy].sort()[0], hasta = [finDeMes(mes), sumar(hoy, 30)].sort().reverse()[0];
  const filas: Fila[] = (await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => (await listarCitas(tx, desde, hasta)).map((x) => ({ ...x, cliente: c.nombre })))))).flat()
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora));
  // Recordatorios: los de la persona y los que anotó; una administradora ve todos.
  const recordatorios = (await conUsuario(usuario.id, (tx) => recordatoriosEntre(tx, fid, desde, hasta)))
    .filter((r) => veTarea(r, usuario.id, firma.administrador) && (!elegido || r.empresa_id === elegido.id) && (!r.empresa_id || todos.some((c) => c.id === r.empresa_id)));
  const recordatoriosDelDia = recordatorios.filter((r) => r.desde === diaElegido);
  // Seguimientos de cobro: los ve quien ve las cuentas por cobrar de Empire. En el día de hoy salen también los atrasados sin hacer.
  const propia = await propiaConCobros(fid, usuario.id, firma.administrador);
  const cobros = (propia ? await conEmpresa(propia, (tx) => seguimientos(tx, hoy, desde, hasta)) : [])
    .filter((s) => !elegido || s.empresaVinculada === elegido.id);
  const cobrosDelDia = cobros.filter((s) => s.fecha === diaElegido || (diaElegido === hoy && s.abierto && s.fecha < hoy));
  const delMes = filas.filter((c) => c.fecha.slice(0, 7) === mes);
  const porDia = new Map<string, Fila[]>();
  for (const c of delMes) porDia.set(c.fecha, [...(porDia.get(c.fecha) ?? []), c]);
  const delDia = filas.filter((c) => c.fecha === diaElegido);
  const proximas = filas.filter((c) => c.estado === "programada" && c.fecha >= hoy && c.fecha !== diaElegido).slice(0, 8);

  const anio = Number(mes.slice(0, 4)), nMes = Number(mes.slice(5, 7));
  const inicio = (new Date(Date.UTC(anio, nMes - 1, 1)).getUTCDay() + 6) % 7; // la semana empieza en lunes
  const celdas: (string | null)[] = [...Array(inicio).fill(null), ...Array.from({ length: Number(finDeMes(mes).slice(8)) }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  while (celdas.length % 7) celdas.push(null);
  const enlace = (extra: Record<string, string>) => `/firma/${fid}/agenda?${new URLSearchParams({ mes, ...(elegido ? { cliente: elegido.id } : {}), ...extra })}`;

  const archivos = await adjuntosDe(fid, [...delDia.map((c) => c.id), ...recordatoriosDelDia.map((r) => r.id)]);
  const tarjeta = (c: Fila) => {
    const programada = c.estado === "programada";
    return (
      <div key={c.id} className="tarjeta cita" style={{ marginBottom: 10 }}>
        <div className="entre">
          <div>
            <strong>{verHora(c.hora)} – {verHora(terminaA(c.hora, c.duracion_min))}</strong> · {c.titulo}
            <div><Link href={`/e/${c.empresa_id}/empresa?seccion=citas`}>{c.cliente}</Link> · {MODALIDADES[c.modalidad]}{c.lugar && ` · ${c.lugar}`}</div>
            {c.asistentes.length > 0 && <div className="sub" style={{ margin: 0 }}>Asisten: {c.asistentes.map((a) => nombreDe.get(a) ?? "—").join(", ")}</div>}
            {c.notas && <div className="sub" style={{ margin: "4px 0 0", whiteSpace: "pre-wrap" }}>{c.notas}</div>}
            {c.motivo_cancelacion && <div className="sub" style={{ margin: 0 }}>Motivo: {c.motivo_cancelacion}</div>}
            {c.movida_veces > 0 && <div className="sub" style={{ margin: 0 }}>Movida {c.movida_veces} {c.movida_veces === 1 ? "vez" : "veces"}</div>}
            {/* Lo que salga de la cita se carga como trámite, para que no quede pendiente fuera del sistema. */}
            <div><Link href={`/firma/${fid}/tramites?${new URLSearchParams({ nuevo: "1", cliente: c.empresa_id, nombre: c.titulo.slice(0, 120) })}`}>Crear un trámite de esta cita</Link></div>
          </div>
          <Chip tono={TONO_CITA[c.estado]}>{ESTADOS_CITA[c.estado]}</Chip>
        </div>
        <Adjuntos firmaId={fid} destino={{ tipo: "cita", id: c.id }} lista={archivos.get(c.id)} usuarioId={usuario.id} administrador={firma.administrador} />
        {programada && (
          <div className="fila" style={{ marginTop: 8, alignItems: "center" }}>
            <EnviarWhatsApp empresaId={c.empresa_id} clave="cita" docRef={{ tipo: "cita", id: c.id }} etiqueta="Recordatorio por WhatsApp" />
            {c.recordatorio_enviado ? <span className="sub" style={{ margin: 0 }}>Recordatorio enviado el {c.recordatorio_enviado}</span> : <span className="sub" style={{ margin: 0 }}>Sin recordatorio todavía</span>}
          </div>
        )}
        {programada && (
          <div className="fila" style={{ marginTop: 8, alignItems: "start" }}>
            <details>
              <summary>Mover</summary>
              <Formulario accion={moverCitaAccion.bind(null, c.empresa_id, c.id)} boton="Mover la cita" className="fila">
                <label>Fecha<input type="date" name="fecha" min={hoy} defaultValue={c.fecha} required /></label>
                <label>Hora<input type="time" name="hora" defaultValue={c.hora} required /></label>
              </Formulario>
            </details>
            <details>
              <summary>Marcar realizada</summary>
              <Formulario accion={realizarCitaAccion.bind(null, c.empresa_id, c.id)} boton="Marcar realizada" className="fila">
                <label style={{ flex: "1 1 280px" }}>Qué se habló o acordó<input name="resultado" maxLength={1500} /></label>
              </Formulario>
            </details>
            <details>
              <summary>Cancelar</summary>
              <Formulario accion={cancelarCitaAccion.bind(null, c.empresa_id, c.id)} boton="Cancelar la cita" className="fila">
                <label style={{ flex: "1 1 280px" }}>Motivo (opcional)<input name="motivo" maxLength={300} /></label>
              </Formulario>
            </details>
          </div>
        )}
      </div>
    );
  };

  const diaTitulo = `${fechaLarga(diaElegido).replace(/^./, (c) => c.toUpperCase())}${diaElegido === hoy ? " · hoy" : ""}`;

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Agenda de citas" }]}
      titulo="Agenda de citas"
      descripcion="Las reuniones con clientes y prospectos. Cada cita queda en la ficha de su cliente (sección «Citas»). Al crear una cita con alguien que todavía no es cliente, se crea su ficha como prospecto. El recordatorio sale por WhatsApp con un clic; las alertas avisan de las citas de hoy y de mañana."
    >
      <div className="ui-pila">
        <details className="ui-panel" open={sp.nueva === "1"}>
          <summary><strong>Nueva cita</strong></summary>
          <div className="cuerpo">
        <Formulario accion={crearCitaAccion.bind(null, fid)} boton="Guardar la cita" className="fila">
          <SelectorClienteRapido clientes={todos.map((c) => ({ id: c.id, nombre: c.nombre }))} crearClientes={firma.crear_clientes} etiqueta="Cliente o prospecto" inicial={elegido?.id ?? ""} />
          <label style={{ flex: "2 1 240px" }}>Asunto<input name="titulo" maxLength={200} placeholder="Reunión" /></label>
          <label>Fecha<input type="date" name="fecha" min={hoy} defaultValue={diaElegido < hoy ? hoy : diaElegido} required /></label>
          <label>Hora<input type="time" name="hora" defaultValue="09:00" required /></label>
          <label>Duración<select name="duracion" defaultValue="60">{DURACIONES.map((m) => <option key={m} value={m}>{m >= 60 ? `${m / 60} h` : `${m} min`}</option>)}</select></label>
          <label>Modalidad<select name="modalidad" defaultValue="presencial">{Object.entries(MODALIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label style={{ flex: "2 1 260px" }}>Lugar o enlace<input name="lugar" maxLength={300} placeholder="Dirección o enlace de la reunión" /></label>
          <fieldset style={{ flex: "1 1 100%", border: 0, padding: 0, margin: 0 }}>
            <legend className="sub" style={{ margin: "0 0 4px" }}>Quiénes del equipo asisten</legend>
            <div className="fila">
              {equipo.map((p) => (
                <label key={p.id} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                  <input type="checkbox" name="asistentes" value={p.id} defaultChecked={p.id === usuario.id} style={{ minHeight: 0 }} /> {p.nombre}
                </label>
              ))}
            </div>
          </fieldset>
          <label style={{ flex: "1 1 100%" }}>Notas<input name="notas" maxLength={2000} placeholder="Qué se va a tratar" /></label>
        </Formulario>
          </div>
        </details>
        <details className="ui-panel">
          <summary><strong>Nuevo recordatorio</strong></summary>
          <div className="cuerpo">
        <Formulario accion={crearRecordatorioAccion.bind(null, fid)} boton="Guardar el recordatorio" className="fila">
          <label style={{ flex: "3 1 260px" }}>Qué recordar<input name="que" required maxLength={200} placeholder="Ej.: llamar al cliente por los documentos" /></label>
          <label>Fecha<input type="date" name="fecha" defaultValue={diaElegido < hoy ? hoy : diaElegido} min={hoy} required /></label>
          <label>Hora (opcional)<input type="time" name="hora" /></label>
          {firma.administrador && (
            <label>Para quién<select name="persona" defaultValue={usuario.id}>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
          )}
          <label style={{ flex: "2 1 220px" }}>Cliente (opcional)
            <select name="empresa" defaultValue={elegido?.id ?? ""}>
              <option value="">Ninguno</option>
              {todos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </label>
        </Formulario>
          </div>
        </details>

        <div>
          <nav className="ui-filtros" aria-label="Mes">
            <Link className="ui-boton chico" href={enlace({ mes: moverMes(mes, -1) })}>← {nombreMes(moverMes(mes, -1))}</Link>
            <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
            <Link className="ui-boton chico" href={enlace({ mes: moverMes(mes, 1) })}>{nombreMes(moverMes(mes, 1))} →</Link>
            {mes !== hoy.slice(0, 7) && <Link className="ui-boton chico" href={enlace({ mes: hoy.slice(0, 7), dia: hoy })}>Hoy</Link>}
            <SaltoDeDia base={`/firma/${fid}/agenda`} otros={elegido ? { cliente: elegido.id } : {}} valor={diaElegido} />
          </nav>
          <form method="get" action={`/firma/${fid}/agenda`} className="ui-filtros" style={{ marginBottom: 0 }}>
            <input type="hidden" name="mes" value={mes} />
            <label>Cliente
              <select name="cliente" defaultValue={elegido?.id ?? ""}>
                <option value="">Todos los clientes</option>
                {todos.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <button className="ui-boton" type="submit">Ver</button>
          </form>
        </div>

        <Panel titulo={diaTitulo}>
          {delDia.length === 0 ? <p className="sub" style={{ margin: 0 }}>No hay citas este día.</p> : delDia.map(tarjeta)}
        </Panel>
        {recordatoriosDelDia.length > 0 && (
          <Panel titulo="Recordatorios del día">
          {recordatoriosDelDia.map((r) => (
            <div key={r.id} className="fila" style={{ alignItems: "center", gap: 8 }}>
              <span style={r.estado === "hecha" ? { textDecoration: "line-through", color: "var(--suave)" } : undefined}>
                {r.hora && <strong>{verHora(r.hora)} · </strong>}{r.titulo}{r.cliente && ` · ${r.cliente}`}{r.responsable_id !== usuario.id && r.responsable && <span className="sub"> · para {r.responsable}</span>}
              </span>
              <Formulario accion={marcarTareaAccion.bind(null, fid, r.id, r.estado !== "hecha")} boton={r.estado === "hecha" ? "Reabrir" : "Hecho"} className="fila boton-chico"><span /></Formulario>
              <Adjuntos firmaId={fid} destino={{ tipo: "tarea", id: r.id }} lista={archivos.get(r.id)} usuarioId={usuario.id} administrador={firma.administrador} />
            </div>
          ))}
          </Panel>
        )}

        {cobrosDelDia.length > 0 && (
          <Panel titulo="Cobros por seguir">
            {cobrosDelDia.map((s) => (
              <p key={s.id} style={{ margin: "0 0 8px", ...(s.abierto ? {} : { textDecoration: "line-through", color: "var(--suave)" }) }}>
                <Link href={`/e/${propia}/cxc/lista?cliente=${s.clienteId}`}><strong>{s.cliente}</strong></Link>
                {s.promesa ? " · prometió pagar" : ""}{s.fecha < diaElegido ? ` · era el ${verFecha(s.fecha)}` : ""} · {s.nota.length > 120 ? `${s.nota.slice(0, 120)}…` : s.nota}
              </p>
            ))}
            <p className="sub" style={{ margin: 0 }}>Se marca hecho al anotar en el cliente lo que dijo.</p>
          </Panel>
        )}

        <div>
      <div className="cal-rejilla">
        {SEMANA.map((d) => <div key={d} className="cal-semana">{d}</div>)}
        {celdas.map((f, i) => {
          if (!f) return <div key={i} className="cal-dia fuera vacio" />;
          const ev = porDia.get(f) ?? [];
          const notas = recordatorios.filter((r) => r.desde === f);
          const porCobrar = cobros.filter((s) => s.fecha === f);
          return (
            <div key={f} className={`cal-dia${f === hoy ? " hoy" : ""}${ev.length || notas.length || porCobrar.length ? "" : " vacio"}`}>
              <Link href={enlace({ dia: f })} className="cal-numero" data-nombre={DIA_LARGO[new Date(`${f}T00:00:00Z`).getUTCDay()]}>{Number(f.slice(8))}</Link>
              {ev.map((c) => (
                <Link key={c.id} href={enlace({ dia: f })} className={`cal-chip cal-cita-${c.estado}`} title={`${verHora(c.hora)} · ${c.titulo} · ${c.cliente}`}>
                  {verHora(c.hora)}{!elegido && <small>{nombreCorto(c.cliente)}</small>}
                </Link>
              ))}
              {notas.map((r) => <Link key={r.id} href={enlace({ dia: f })} className="cal-chip cal-recordatorio" title={r.estado === "hecha" ? `${r.titulo} (hecho)` : r.titulo} style={r.estado === "hecha" ? { textDecoration: "line-through" } : undefined}>{r.titulo}</Link>)}
              {porCobrar.map((s) => <Link key={s.id} href={enlace({ dia: f })} className="cal-chip cal-recordatorio" title={`Cobro: ${s.cliente}`} style={s.abierto ? undefined : { textDecoration: "line-through" }}>Cobro<small>{nombreCorto(s.cliente)}</small></Link>)}
            </div>
          );
        })}
      </div>
          {delMes.length === 0 && <p className="sub" style={{ marginBottom: 0 }}>No hay citas en {nombreMes(mes)}.</p>}
        </div>

        {proximas.length > 0 ? (
          <Panel titulo="Próximas citas">
          <div className="ui-tabla">
            <table>
              <thead><tr><th>Cuándo</th><th>Cliente</th><th>Asunto</th><th>Recordatorio</th></tr></thead>
              <tbody>
                {proximas.map((c) => (
                  <tr key={c.id}>
                    <td style={{ whiteSpace: "nowrap" }}><Link href={enlace({ dia: c.fecha, mes: c.fecha.slice(0, 7) })}>{fechaLarga(c.fecha)} · {verHora(c.hora)}</Link></td>
                    <td>{c.cliente}</td><td>{c.titulo}</td><td>{c.recordatorio_enviado ? "Enviado" : "Pendiente"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </Panel>
        ) : (
          <div className="ui-panel"><Vacio icono="calendario" titulo="No hay más citas programadas" texto="Se muestran las de los próximos 30 días." /></div>
        )}
      </div>
    </Pagina>
  );
}
