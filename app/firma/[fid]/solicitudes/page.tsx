import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Cajas, Chip, Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import { CamposTipoSolicitud } from "@/app/campos-tipo-solicitud";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { puede } from "@/lib/permisos";
import { tiposDe } from "@/lib/tipos-solicitud";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { ESTADOS_SOLICITUD, listarRealizadas, listarSolicitudes, ORIGENES_SOLICITUD, PRIORIDADES, TIPOS_FORMULARIO } from "@/lib/formularios";
import { hoyISO, verFecha } from "@/lib/montos";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { CamposCobro } from "@/app/campos-cobro";
import { datosParaCobrar } from "@/lib/cobro-al-crear";
import { periodoRealizadas, SolicitudesRealizadas } from "@/app/solicitudes-realizadas";
import { crearSolicitudAccion, iniciarLevantamientoAccion } from "../../cliente-rapido-acciones";

export const metadata = { title: "Solicitudes · Empire Tax & Legal" };

// Solicitudes abiertas y formularios por revisar de todos los clientes (bloque 6a): lo más urgente arriba.
export default async function SolicitudesDeLaFirma({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string; nueva?: string; dia?: string }> }) {
  const { fid } = await params;
  const { ver, nueva, dia } = await searchParams;
  const periodo = periodoRealizadas(dia);
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const datos = await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => ({
    c,
    solicitudes: await listarSolicitudes(tx, true),
    realizadas: await listarRealizadas(tx, periodo.desde, periodo.hasta),
    // Lo enviado hoy se queda en «Listas para enviar», marcado: ahí se ve que salió y se puede deshacer.
    enviadas: await tx<{ id: string; servicio: string | null; descripcion: string }[]>`
      SELECT id, servicio, descripcion FROM solicitudes
       WHERE estado = 'entregada' AND tipo_solicitud_id IS NOT NULL AND (entregada_en AT TIME ZONE 'America/Santo_Domingo')::date = ${hoy}::date
       ORDER BY entregada_en DESC`,
    formularios: await tx<{ id: string; tipo: string; recibido_en: Date }[]>`SELECT id, tipo, recibido_en FROM formularios WHERE estado = 'recibido' ORDER BY recibido_en`,
  }))));
  const equipo = await equipoDe(fid);
  const cobrar = await datosParaCobrar(fid, usuario.id, firma.administrador);
  const suspendidos = await empresasSuspendidas(fid);
  const listaClientes = clientes.map((c) => ({ id: c.id, nombre: c.nombre }));
  const solicitudes = datos.flatMap((d) => d.solicitudes.map((s) => ({ c: d.c, s })));
  const formularios = datos.flatMap((d) => d.formularios.map((f) => ({ c: d.c, f })));

  const atrasadas = solicitudes.filter(({ s }) => s.estado !== "completada" && s.fecha_requerida && s.fecha_requerida < hoy).length;
  const mias = solicitudes.filter(({ s }) => s.responsable_id === usuario.id);
  const listas = solicitudes.filter(({ s }) => s.estado === "completada");
  const visibles = ver === "mias" ? mias : ver === "enviar" ? listas : solicitudes;
  const entrega = [
    ...listas.map(({ c, s }) => ({ c, s, enviada: false })),
    ...datos.flatMap((d) => d.enviadas.map((s) => ({ c: d.c, s, enviada: true }))),
  ];
  const tipos = (await tiposDe(fid)).map((t) => ({ id: t.id, nombre: t.nombre, responsable: t.responsable, requisitos: t.requisitos.length }));
  // El envío con un clic lo ve quien puede compartir documentos de ese cliente.
  const puedeEnviar = new Set<string>();
  for (const id of new Set(entrega.map(({ c }) => c.id))) {
    if (puede((await accesoEmpresa(id)).permisos, "exportar")) puedeEnviar.add(id);
  }

  const permisosDe = new Map<string, string[]>();
  for (const d of datos) if (d.realizadas.length) permisosDe.set(d.c.id, (await accesoEmpresa(d.c.id)).permisos);
  const realizadas = datos.flatMap((d) => d.realizadas.map((s) => ({
    id: s.id, empresaId: d.c.id, cliente: d.c.nombre, titulo: s.servicio ? `${s.servicio}: ${s.descripcion}` : s.descripcion, entregada: s.entregada,
    edita: puede(permisosDe.get(d.c.id)!, "registrar"), pdf: puede(permisosDe.get(d.c.id)!, "exportar"),
  }))).sort((a, b) => b.entregada.localeCompare(a.entregada));

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Solicitudes" }]}
      titulo="Solicitudes"
      descripcion="Lo que piden los clientes y los formularios que mandaron y esperan revisión. Al aceptarlos, sus datos entran a la ficha."
      acciones={<>
        {firma.administrador && <Link className="ui-boton" href={`/firma/${fid}/tipos-solicitud`}>Tipos de solicitud</Link>}
        <a className="ui-boton primario" href="?nueva=1#nueva-solicitud">Nueva solicitud</a>
      </>}
    >
      <Cifras>
        <Cifra etiqueta="Solicitudes abiertas" valor={solicitudes.length} />
        <Cifra etiqueta="Listas por enviar" valor={listas.length} tono={listas.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Pasadas de fecha" valor={atrasadas} tono={atrasadas ? "peligro" : "neutro"} />
        <Cifra etiqueta="Formularios por revisar" valor={formularios.length} tono={formularios.length ? "aviso" : "neutro"} />
      </Cifras>
      <div className="ui-pila">
        <details className="ui-panel" id="nueva-solicitud" open={nueva === "1" || undefined}>
          <summary><strong>Nueva solicitud</strong> (llegó por WhatsApp, por escrito o en una llamada)</summary>
          <div className="cuerpo">
        <Formulario accion={crearSolicitudAccion.bind(null, fid)} boton="Anotar la solicitud" className="fila">
          <SelectorClienteRapido clientes={listaClientes} crearClientes={firma.crear_clientes} />
          <label>Llegó por<select name="origen" defaultValue="whatsapp">{Object.entries(ORIGENES_SOLICITUD).filter(([k]) => !["formulario", "app", "tramite"].includes(k)).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <CamposTipoSolicitud tipos={tipos} />
          <label style={{ flex: "1 1 220px" }}>Para qué<input name="para_que" maxLength={1000} /></label>
          <label>Para cuándo<input type="date" name="fecha_requerida" /></label>
          <label>Prioridad<select name="prioridad" defaultValue="media">{Object.entries(PRIORIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <label>Responsable<select name="responsable" defaultValue={tipos.length ? "auto" : usuario.id}>{tipos.length > 0 && <option value="auto">Según el tipo (o yo)</option>}<option value="">—</option>{equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
          {cobrar && <CamposCobro {...cobrar} />}
        </Formulario>
          </div>
        </details>
        <details className="ui-panel">
          <summary><strong>Nuevo levantamiento contable</strong> (para una propuesta o para empezar a trabajar con el cliente)</summary>
          <div className="cuerpo">
        <p className="sub">Elige el cliente o créalo aquí. Sigues a su pantalla para mandarle el enlace del formulario por WhatsApp.</p>
        <Formulario accion={iniciarLevantamientoAccion.bind(null, fid)} boton="Crear el levantamiento" className="fila">
          <SelectorClienteRapido clientes={listaClientes} crearClientes={firma.crear_clientes} />
          <label>Levantamiento<select name="modo" defaultValue="completo"><option value="completo">Completo (con anexos y estado inicial)</option><option value="simple">Simple (datos, ingresos, nómina y necesidades)</option></select></label>
        </Formulario>
        <p className="sub">Si el cliente es nuevo queda como prospecto hasta que lo pases a cliente.</p>
          </div>
        </details>
        {formularios.length > 0 && (
          <Panel titulo={`Formularios por revisar`} total={formularios.length}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{formularios.map(({ c, f }) => (
              <li key={f.id}><Link href={`/e/${c.id}/solicitudes`}>{c.nombre}: {TIPOS_FORMULARIO[f.tipo].nombre}</Link> · recibido el {f.recibido_en.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}</li>
            ))}</ul>
          </Panel>
        )}
        {entrega.length > 0 && (
          <Panel titulo={`Listas para enviar`} total={listas.length}>
            {entrega.map(({ c, s, enviada }) => (
              <div key={s.id} className="fila" style={{ justifyContent: "space-between", alignItems: "center" }}>
                <span><Link href={`/e/${c.id}/solicitudes/${s.id}`}>{s.servicio ?? s.descripcion}</Link> · {c.nombre}{enviada && <> <Chip tono="ok">Entregada hoy</Chip></>}</span>
                {puedeEnviar.has(c.id) && <EnviarWhatsApp empresaId={c.id} clave="entrega_solicitud" docRef={{ tipo: "entrega_solicitud", id: s.id }} etiqueta={enviada ? "Enviarla otra vez" : "Enviársela por WhatsApp"} />}
              </div>
            ))}
          </Panel>
        )}
        {solicitudes.length > 0 && (
          <nav className="fila" aria-label="Qué solicitudes ver">
            {([["", `Todas (${solicitudes.length})`], ["mias", `Me tocan a mí (${mias.length})`], ["enviar", `Por enviar (${listas.length})`]] as const).map(([k, texto]) => (
              <Link key={k} className={`ui-boton${(ver ?? "") === k ? " primario" : ""}`} href={`/firma/${fid}/solicitudes${k ? `?ver=${k}` : ""}`}>{texto}</Link>
            ))}
          </nav>
        )}
        {visibles.length === 0 ? (
          <div className="ui-panel"><Vacio icono="check" titulo="No hay solicitudes abiertas" texto="Aquí aparece lo que piden los clientes." /></div>
        ) : (
          <Cajas filas={visibles} grupo={({ s }) => ESTADOS_SOLICITUD[s.estado]} abierto={!!ver}>{(parte) => (
<div className="ui-tabla">
            <table>
              <thead><tr><th>Cliente</th><th>Solicitud</th><th>Para cuándo</th><th>Prioridad</th><th>Estado</th><th>Responsable</th></tr></thead>
              <tbody>
                {parte.map(({ c, s }) => (
                  <tr key={s.id}>
                    <td><Link href={`/e/${c.id}/solicitudes`}>{c.nombre}</Link>{suspendidos.has(c.id) && <div><Chip tono="peligro">Suspendido</Chip></div>}</td>
                    <td><Link href={`/e/${c.id}/solicitudes/${s.id}`}>{s.servicio && <strong>{s.servicio}: </strong>}{s.descripcion}</Link><div className="sub" style={{ margin: 0 }}>{ORIGENES_SOLICITUD[s.origen]}</div></td>
                    <td>{s.fecha_requerida ? verFecha(s.fecha_requerida) : "—"}{s.estado !== "completada" && s.fecha_requerida && s.fecha_requerida < hoy && <> <Chip tono="peligro">Pasada</Chip></>}</td>
                    <td>{PRIORIDADES[s.prioridad]}</td>
                    <td><Chip tono={s.estado === "completada" ? "aviso" : "info"}>{ESTADOS_SOLICITUD[s.estado]}</Chip></td>
                    <td>{s.responsable ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
)}</Cajas>
        )}
        <SolicitudesRealizadas lista={realizadas} dia={periodo.dia} base={`/firma/${fid}/solicitudes`} />
      </div>
    </Pagina>
  );
}
