import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { SaltoDeDia } from "@/app/salto-de-dia";
import { SelectorClienteRapido } from "@/app/selector-cliente-rapido";
import { Pagina, Panel } from "@/app/ui/componentes";
import { fechaLarga, MODALIDADES, verHora } from "@/lib/agenda";
import { huecos } from "@/lib/horario-citas";
import { entradasDeAgenda, horarioDe, loQueAsigne, ocupadas } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { crearCitaAccion } from "../../../agenda-acciones";
import { ListaAgenda, NuevoPendiente, Pestanas, type Contexto } from "../comun";
import { base, esDia, fichas } from "../datos";

export const metadata = { title: "Asignar agenda · Empire Tax & Legal" };

// Asignar agenda: cualquiera del equipo crea un pendiente para quien sea, o agenda una cita viendo solo los espacios libres.
export default async function Asignar({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ tipo?: string; dia?: string; cliente?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const b = await base(fid);
  const { hoy, usuario, firma } = b;
  const cita = sp.tipo === "cita";
  const dia = esDia(sp.dia) && sp.dia! >= hoy ? sp.dia! : hoy;
  const cliente = b.clientes.find((c) => c.id === sp.cliente)?.id ?? "";
  const ruta = `/firma/${fid}/mi-agenda/asignar`;
  const horario = cita ? await horarioDe(fid) : null;
  const libres = horario?.persona ? huecos(horario.dias, dia, await ocupadas(fid, horario.persona.id, dia), horario.bloqueos) : [];

  // Lo que asigné: pendientes de otros y las citas que agendé donde no voy.
  const [asignado, todas] = await Promise.all([
    loQueAsigne(fid, usuario.id),
    entradasDeAgenda({ firmaId: fid, persona: null, empresas: b.empresas, desde: hoy, hasta: hoy }),
  ]);
  const ids = new Set(asignado.map((a) => a.id));
  const mias = todas.filter((x) => (x.clase === "tarea" && ids.has(x.id))
    || (x.clase === "cita" && x.creadoPor === usuario.id && x.estadoBase === "programada"));
  const ctx: Contexto = {
    fid, hoy, usuarioId: usuario.id, administrador: firma.administrador, personas: b.personas, clientes: b.clientes, propia: b.propia, ...(await fichas(fid, mias)),
  };

  return (
    <Pagina
      migas={[{ texto: "Mi agenda", href: `/firma/${fid}/mi-agenda` }, { texto: "Asignar agenda" }]}
      titulo="Asignar agenda"
      descripcion="Crea un pendiente para cualquiera del equipo, o agenda una cita con un cliente. Le cae en su agenda con aviso."
    >
      <Pestanas fid={fid} actual="asignar" administrador={firma.administrador} />
      <div className="ui-pila">
        <span className="ui-pastillas">
          <Link className="ui-pastilla" aria-current={!cita} href={ruta}>Pendiente</Link>
          <Link className="ui-pastilla" aria-current={cita} href={`${ruta}?tipo=cita`}>Cita con cliente</Link>
        </span>

        {!cita ? (
          <Panel titulo="Nuevo pendiente"><NuevoPendiente ctx={ctx} fecha={dia} empresa={cliente} /></Panel>
        ) : (
          <Panel titulo="Nueva cita">
            {horario?.persona && (
              <div style={{ marginBottom: 14 }}>
                <div className="ui-filtros" style={{ marginBottom: 6 }}><SaltoDeDia base={ruta} otros={{ tipo: "cita", ...(cliente ? { cliente } : {}) }} valor={dia} etiqueta="Ver espacios libres del" /></div>
                <p style={{ margin: 0 }}>
                  <strong>{horario.persona.nombre}, {fechaLarga(dia)}:</strong>{" "}
                  {libres.length ? libres.map((l) => `${verHora(l.desde)} a ${verHora(l.hasta)}`).join(" · ") : "no hay espacios libres para citas."}
                </p>
              </div>
            )}
            <Formulario key={dia} accion={crearCitaAccion.bind(null, fid)} boton="Agendar la cita" className="fila">
              <SelectorClienteRapido clientes={b.clientes} crearClientes={firma.crear_clientes} etiqueta="Cliente o prospecto *" inicial={cliente} />
              <label>Con quién
                <select name="con" defaultValue={horario?.persona?.id ?? usuario.id}>{b.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
              </label>
              <label style={{ flex: "2 1 240px" }}>Motivo *<input name="titulo" required maxLength={200} /></label>
              <label>Fecha *<input type="date" name="fecha" min={hoy} defaultValue={dia} required /></label>
              <label>Hora de inicio *<input type="time" name="hora" defaultValue={libres[0]?.desde} required /></label>
              <label>Hora de fin *<input type="time" name="fin" required /></label>
              <label>Dónde<select name="modalidad" defaultValue="presencial">{Object.entries(MODALIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
              <label style={{ flex: "2 1 220px" }}>Dirección o enlace<input name="lugar" maxLength={300} /></label>
              <label>Contacto<input name="contacto" maxLength={120} /></label>
              <label>Teléfono<input type="tel" name="telefono" maxLength={40} /></label>
              <label style={{ flex: "1 1 100%" }}>Notas<input name="notas" maxLength={2000} /></label>
            </Formulario>
          </Panel>
        )}

        {mias.length > 0 && <Panel titulo="Lo que asigné y sigue pendiente"><ListaAgenda entradas={mias} ctx={ctx} conFecha conPersona /></Panel>}
        {asignado.length === 0 && mias.length === 0 && <p className="sub" style={{ margin: 0 }}>No tienes nada asignado a otra persona sin hacer. Hoy es {verFecha(hoy)}.</p>}
      </div>
    </Pagina>
  );
}
