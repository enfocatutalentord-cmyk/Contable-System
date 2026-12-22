import Link from "next/link";
import { Adjuntos } from "@/app/adjuntos";
import { Formulario } from "@/app/formulario";
import { Chip, ListaEstado, type Tono } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { pedirRevisionAccion } from "@/app/e/[id]/aprobaciones-acciones";
import { anotarCobroAccion } from "@/app/e/[id]/cobranza-acciones";
import type { Adjunto } from "@/lib/adjuntos-agenda";
import { verHora } from "@/lib/agenda";
import { estadoDe, ESTADOS_AGENDA, type EstadoAgenda } from "@/lib/agenda-estado";
import type { Entrada, Suceso } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { eliminarPendienteAccion } from "../../adjuntos-acciones";
import { cancelarCitaAccion, moverCitaAccion, realizarCitaAccion } from "../../agenda-acciones";
import { anotarPendienteAccion, cargarPendienteAccion } from "../../auxiliar-acciones";

// Las piezas que comparten las pantallas de la agenda (rediseño del 21-dic-2026).

export const TONO_ESTADO: Record<EstadoAgenda, Tono> = { atrasado: "peligro", pendiente: "aviso", espera: "espera", realizado: "ok" };
export const tonoDe = (x: Entrada, hoy: string): Tono => {
  const estado = estadoDe(x, hoy);
  return x.clase === "cita" && estado === "pendiente" ? "dorado" : TONO_ESTADO[estado];
};

export function Pestanas({ fid, actual, administrador }: { fid: string; actual: "mia" | "asignar" | "general" | "horario"; administrador: boolean }) {
  const base = `/firma/${fid}/mi-agenda`;
  const lista = [["mia", "Mi agenda", base], ["asignar", "Asignar agenda", `${base}/asignar`],
    ...(administrador ? [["general", "Calendario general", `${base}/general`], ["horario", "Horario de citas", `${base}/horario`]] : [])];
  return (
    <nav className="ui-pestanas" aria-label="Agenda">
      {lista.map(([clave, nombre, href]) => <Link key={clave} href={href} aria-current={clave === actual ? "page" : undefined}>{nombre}</Link>)}
    </nav>
  );
}

type Opcion = { id: string; nombre: string };
export type Contexto = {
  fid: string; hoy: string; usuarioId: string; administrador: boolean; personas: Opcion[]; clientes: Opcion[]; propia: string | null;
  historial: Map<string, Suceso[]>; archivos: Map<string, Adjunto[]>;
};

const QUE: Record<string, string> = {
  creada: "Se anotó", hecha: "Se dio por realizado", en_proceso: "Quedó en proceso", en_espera: "Quedó en espera", movida: "Cambió de fecha",
  pendiente: "Volvió a pendiente", comentario: "Comentario", archivo: "Archivo",
};
const cuando = (d: Date) => new Intl.DateTimeFormat("es-DO", { timeZone: "America/Santo_Domingo", day: "2-digit", month: "2-digit", hour: "numeric", minute: "2-digit" }).format(d);
const corto = (t: string, n = 120) => (t.length > n ? `${t.slice(0, n)}…` : t);

// Lista de una línea por cosa; al tocarla sale su ficha a la derecha. Lo de trámites y solicitudes abre su propia pantalla.
export function ListaAgenda({ entradas, ctx, conFecha, conPersona }: { entradas: Entrada[]; ctx: Contexto; conFecha?: boolean; conPersona?: boolean }) {
  return (
    <ListaEstado>
      {entradas.map((x) => {
        const estado = estadoDe(x, ctx.hoy);
        const linea = (
          <>
            {x.hora && <span className="hora">{verHora(x.hora)}</span>}
            <span className="nombre">{x.clase === "cita" ? `Cita · ${x.titulo}` : x.titulo}</span>
            <span className="que">{[x.cliente, conPersona && x.persona].filter(Boolean).join(" · ")}</span>
            {x.tipo === "cronograma" && <Chip tono="dorado">Tarea del mes</Chip>}
            {estado === "espera" && <Chip tono="espera">Vuelve el {verFecha(x.desde)}</Chip>}
            {estado === "atrasado" && <Chip tono="peligro">Atrasado</Chip>}
            {x.estadoBase === "en_proceso" && <Chip tono="info">En proceso</Chip>}
            {conFecha && <span className="fin">{verFecha(x.hecha ?? x.hasta)}</span>}
          </>
        );
        if (x.clase === "trabajo") {
          return <li key={x.id} className={`t-${tonoDe(x, ctx.hoy)}`}><Link className="ui-linea" href={x.enlace!}>{linea}</Link></li>;
        }
        return (
          <FichaLateral key={x.id} tono={tonoDe(x, ctx.hoy)} titulo={x.titulo} linea={linea}>
            {x.clase === "cobro" ? <FichaCobro x={x} ctx={ctx} /> : x.clase === "cita" ? <FichaCita x={x} ctx={ctx} /> : <FichaTarea x={x} ctx={ctx} />}
          </FichaLateral>
        );
      })}
    </ListaEstado>
  );
}

function Datos({ x, hoy }: { x: Entrada; hoy: string }) {
  const estado = estadoDe(x, hoy);
  return (
    <>
      <dl className="ui-datos">
        <dt>Estado</dt><dd><Chip tono={tonoDe(x, hoy)}>{x.descartada ? "Descartado por el cliente" : ESTADOS_AGENDA[estado]}</Chip></dd>
        {x.cliente && <><dt>Cliente</dt><dd>{x.empresaId ? <Link href={`/e/${x.empresaId}`}>{x.cliente}</Link> : x.cliente}</dd></>}
        <dt>Fecha</dt><dd>{verFecha(x.hasta)}{x.hora && ` · ${verHora(x.hora)}`}{x.fin && ` a ${verHora(x.fin)}`}</dd>
        {x.persona && <><dt>{x.clase === "cita" ? "Con" : "Asignado a"}</dt><dd>{x.persona}</dd></>}
        {x.creador && <><dt>Lo anotó</dt><dd>{x.creador}</dd></>}
        {x.lugar && <><dt>Lugar</dt><dd>{x.lugar}</dd></>}
        {(x.contacto || x.telefono) && <><dt>Contacto</dt><dd>{x.contacto}{x.contacto && x.telefono && " · "}{x.telefono && <a href={`tel:${x.telefono.replace(/[^\d+]/g, "")}`}>{x.telefono}</a>}</dd></>}
      </dl>
      {x.detalle && <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{x.detalle}</p>}
      {x.enlace && <p style={{ margin: 0 }}><Link href={x.enlace}>Abrir de dónde salió</Link></p>}
    </>
  );
}

export function FichaTarea({ x, ctx }: { x: Entrada; ctx: Contexto }) {
  const { fid, hoy, usuarioId, administrador } = ctx;
  const accion = (a: Parameters<typeof anotarPendienteAccion>[2]) => anotarPendienteAccion.bind(null, fid, x.id, a);
  const manana = new Date(`${hoy}T00:00:00Z`);
  manana.setUTCDate(manana.getUTCDate() + 1);
  const sucesos = ctx.historial.get(x.id) ?? [];
  const cerrado = Boolean(x.hecha);
  return (
    <>
      <Datos x={x} hoy={hoy} />
      {!cerrado && !x.enlace && x.tipo !== "cronograma" && <p style={{ margin: 0 }}><Link className="ui-boton chico" href={`/firma/${fid}/solicitudes/nueva?tarea=${x.id}`}>Crear solicitud con esto</Link></p>}
      <Adjuntos firmaId={fid} destino={{ tipo: "tarea", id: x.id }} lista={ctx.archivos.get(x.id)} usuarioId={usuarioId} administrador={administrador} />
      {cerrado ? (
        <Formulario accion={accion("pendiente")} boton="Reabrir" className="fila"><span /></Formulario>
      ) : (
        <>
          <Formulario accion={accion("comentar")} boton="Guardar" className="fila">
            <label style={{ flex: "1 1 100%" }}>Comentario (qué se habló)<input name="comentario" required maxLength={500} /></label>
            <label>Nueva fecha, si cambia<input type="date" name="fecha" min={hoy} /></label>
          </Formulario>
          <Formulario accion={accion("hecha")} boton="Marcar realizado" className="fila">
            <label style={{ flex: "1 1 100%" }}>Cómo quedó (opcional)<input name="comentario" maxLength={500} /></label>
          </Formulario>
          {x.tipo !== "cronograma" && (
            <details>
              <summary>En espera de respuesta</summary>
              <Formulario accion={accion("en_espera")} boton="Dejar en espera" className="fila">
                <label style={{ flex: "1 1 100%" }}>Qué se espera<input name="comentario" required maxLength={500} /></label>
                <label>Volver a verlo el<input type="date" name="fecha" min={manana.toISOString().slice(0, 10)} defaultValue={manana.toISOString().slice(0, 10)} required /></label>
              </Formulario>
            </details>
          )}
          {x.tipo === "cronograma" && <p style={{ margin: 0 }}><Link href={`/firma/${fid}/tareas?mes=${x.desde.slice(0, 7)}&ver=${x.hasta < hoy ? "atrasadas" : "semana"}`}>Abrir en Tareas del mes</Link></p>}
          {x.estadoBase !== "en_proceso" && <Formulario accion={accion("en_proceso")} boton="Marcar en proceso" className="fila boton-chico"><span /></Formulario>}
          {(x.estadoBase === "en_espera" || x.estadoBase === "en_proceso") && <Formulario accion={accion("pendiente")} boton="Volver a pendiente" className="fila boton-chico"><span /></Formulario>}
          {x.tipo !== "cronograma" && (
            <>
            <details>
              <summary>Modificar</summary>
              <Formulario key={`${x.titulo}${x.hasta}${x.hora}${x.personaId}${x.empresaId}`} accion={accion("modificar")} boton="Guardar los cambios" className="fila">
                <CamposPendiente ctx={ctx} valores={x} />
              </Formulario>
            </details>
            <details>
              <summary>Descartado por el cliente</summary>
              <Formulario accion={accion("descartar")} boton="Descartar" className="fila">
                <label style={{ flex: "1 1 100%" }}>Motivo (queda en su expediente)<input name="comentario" required maxLength={460} /></label>
              </Formulario>
            </details>
            {administrador && (
              <details>
                <summary>Cancelado por la firma (error o duplicado)</summary>
                <Formulario accion={accion("cancelar")} boton="Cancelar este pendiente" className="fila">
                  <label style={{ flex: "1 1 100%" }}>Motivo<input name="comentario" required maxLength={480} /></label>
                </Formulario>
              </details>
            )}
            </>
          )}
          {x.empresaId && <Formulario accion={pedirRevisionAccion.bind(null, x.empresaId, "tarea", x.id)} boton="Enviar a aprobación" className="fila boton-chico"><span /></Formulario>}
          {x.creadoPor === usuarioId && ["asignada", "recordatorio", "nota"].includes(x.tipo) && (
            <details>
              <summary>Eliminar</summary>
              <p className="sub">Se borra del todo, con sus fotos y comentarios. Es para lo que anotaste por error.</p>
              <Formulario accion={eliminarPendienteAccion.bind(null, fid, x.id)} boton="Sí, eliminar" className="fila boton-chico"><span /></Formulario>
            </details>
          )}
        </>
      )}
      <h3 style={{ margin: "8px 0 0" }}>Historial</h3>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        {sucesos.map((s, i) => (
          <li key={i}>
            <span className="sub">{cuando(s.creado)}{s.quien && ` · ${s.quien}`} · </span>{QUE[s.que] ?? s.que}
            {s.que === "movida" && s.de && s.a && ` del ${verFecha(s.de)} al ${verFecha(s.a)}`}{s.comentario && `: ${s.comentario}`}
          </li>
        ))}
      </ul>
    </>
  );
}

export function FichaCita({ x, ctx }: { x: Entrada; ctx: Contexto }) {
  const { fid, hoy, usuarioId, administrador } = ctx;
  const programada = x.estadoBase === "programada";
  return (
    <>
      <Datos x={x} hoy={hoy} />
      {programada && (
        <>
          <div className="ui-fila">
            <EnviarWhatsApp empresaId={x.empresaId!} clave="cita" docRef={{ tipo: "cita", id: x.id }} etiqueta="Recordatorio por WhatsApp" />
            <span className="sub" style={{ margin: 0 }}>{x.recordatorio ? `Enviado el ${x.recordatorio}` : "Sin recordatorio todavía"}</span>
          </div>
          <Formulario accion={realizarCitaAccion.bind(null, x.empresaId!, x.id)} boton="Marcar realizada" className="fila">
            <label style={{ flex: "1 1 100%" }}>Qué se habló o acordó<input name="resultado" maxLength={1500} /></label>
          </Formulario>
          <details>
            <summary>Cambiar fecha u hora</summary>
            <Formulario accion={moverCitaAccion.bind(null, x.empresaId!, x.id)} boton="Mover la cita" className="fila">
              <label>Fecha<input type="date" name="fecha" min={hoy} defaultValue={x.hasta} required /></label>
              <label>Hora<input type="time" name="hora" defaultValue={x.hora ?? ""} required /></label>
            </Formulario>
          </details>
          <details>
            <summary>Cancelar la cita</summary>
            <Formulario accion={cancelarCitaAccion.bind(null, x.empresaId!, x.id)} boton="Cancelar la cita" className="fila">
              <label style={{ flex: "1 1 100%" }}>Motivo (opcional)<input name="motivo" maxLength={300} /></label>
            </Formulario>
          </details>
        </>
      )}
      <Adjuntos firmaId={fid} destino={{ tipo: "cita", id: x.id }} lista={ctx.archivos.get(x.id)} usuarioId={usuarioId} administrador={administrador} />
      <p style={{ margin: 0 }}><Link href={`/firma/${fid}/tramites/nuevo?${new URLSearchParams({ cliente: x.empresaId!, nombre: x.titulo.slice(0, 120) })}`}>Crear un trámite de esta cita</Link></p>
    </>
  );
}

function FichaCobro({ x, ctx }: { x: Entrada; ctx: Contexto }) {
  return (
    <>
      <dl className="ui-datos">
        <dt>Cliente</dt><dd><Link href={x.enlace!}>{x.cliente}</Link></dd>
        <dt>Fecha</dt><dd>{verFecha(x.hasta)}</dd>
      </dl>
      <p style={{ margin: 0 }}>{corto(x.detalle ?? "", 600)}</p>
      <Formulario accion={anotarCobroAccion.bind(null, ctx.propia!, x.empresaId!)} boton="Guardar" className="fila">
        <label style={{ flex: "1 1 100%" }}>Qué dijo<input name="nota" required maxLength={2000} /></label>
        <label>Volver a verlo el (vacío = quitar de la agenda)<input type="date" name="seguimiento" min={ctx.hoy} /></label>
      </Formulario>
    </>
  );
}

// Los campos de un pendiente: los mismos al anotarlo y al modificarlo.
export function CamposPendiente({ ctx, valores, fecha, texto, empresa, persona }: {
  ctx: Contexto; valores?: Entrada; fecha?: string; texto?: string; empresa?: string; persona?: string;
}) {
  return (
    <>
      <label style={{ flex: "3 1 260px" }}>Título corto *<input name={valores ? "titulo" : "que"} required maxLength={200} defaultValue={valores?.titulo ?? texto} /></label>
      <label style={{ flex: "2 1 200px" }}>Cliente
        <select name="empresa" defaultValue={valores?.empresaId ?? empresa ?? ""}>
          <option value="">Ninguno</option>
          {ctx.clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
        </select>
      </label>
      <label>Asignar a
        <select name="persona" defaultValue={valores?.personaId ?? persona ?? ctx.usuarioId}>{ctx.personas.map((p) => <option key={p.id} value={p.id}>{p.id === ctx.usuarioId ? "Para mí" : p.nombre}</option>)}</select>
      </label>
      <label>Fecha *<input type="date" name="fecha" min={valores ? undefined : ctx.hoy} defaultValue={valores?.hasta ?? fecha ?? ctx.hoy} required /></label>
      <label>Hora<input type="time" name="hora" defaultValue={valores?.hora ?? ""} /></label>
      <label>Contacto<input name="contacto" maxLength={120} defaultValue={valores?.contacto ?? ""} placeholder="Con quién hay que comunicarse" /></label>
      <label>Teléfono<input type="tel" name="telefono" maxLength={40} defaultValue={valores?.telefono ?? ""} /></label>
      <label style={{ flex: "1 1 100%" }}>Detalle o instrucciones<textarea name="detalle" rows={2} maxLength={2000} defaultValue={valores?.detalle ?? ""} /></label>
    </>
  );
}

export function NuevoPendiente({ ctx, fecha, texto, empresa }: { ctx: Contexto; fecha?: string; texto?: string; empresa?: string }) {
  return (
    <Formulario key={`${fecha}${texto ?? ""}`} accion={cargarPendienteAccion.bind(null, ctx.fid)} boton="Anotar" className="fila">
      <CamposPendiente ctx={ctx} fecha={fecha} texto={texto} empresa={empresa} />
      <label style={{ flex: "1 1 100%" }}>Fotos y archivos<input type="file" name="archivo" multiple data-grande accept="image/jpeg,image/png,application/pdf,.docx,.xlsx" /></label>
    </Formulario>
  );
}
