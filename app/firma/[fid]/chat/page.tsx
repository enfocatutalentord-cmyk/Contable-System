import Link from "next/link";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { mensajesDelEquipo, sinLeer } from "@/lib/chat";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { Formulario } from "@/app/formulario";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { hoyISO } from "@/lib/montos";
import { asignarEnElChat } from "../../chat-acciones";
import { Actualizar, Escribir } from "./piezas";

export const metadata = { title: "Chat del equipo · Empire Tax & Legal" };

const cuando = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Chat del equipo (rediseño por menú, entrega C): una sola conversación entre quienes trabajan en la plataforma. Si algo es de un cliente,
// se menciona en el mensaje. Se abre desde la barra de arriba.
export default async function Chat({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ asignar?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = await clientesDeFirma(fid, usuario.id, firma.administrador, true);
  const ids = clientes.map((c) => c.id);
  const nombres = new Map(clientes.map((c) => [c.id, c.nombre]));
  const [mensajes, nuevos, equipo] = await Promise.all([mensajesDelEquipo(fid, ids), sinLeer(fid, usuario.id, ids), equipoDe(fid)]);

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Chat del equipo" }]}
      titulo="Chat del equipo"
      descripcion="Un solo chat para todo el equipo: escribe cualquier cosa y responde quien pueda primero. Si es de un cliente, nómbralo en el mensaje. No salen correos ni mensajes de WhatsApp, y los mensajes no se borran."
    >
      {firma.administrador && (
        <details className="ui-panel" style={{ marginBottom: 14, maxWidth: 820 }} open={sp.asignar === "1" || undefined}>
          <summary><strong>Asignar algo a alguien</strong></summary>
          <div className="cuerpo">
          <p className="sub" style={{ marginTop: 0 }}>Queda en las tareas de esa persona y se avisa aquí en el chat.</p>
          <Formulario accion={asignarEnElChat.bind(null, fid)} boton="Asignar" className="fila">
            <label>Para quién
              <select name="persona" required defaultValue="">
                <option value="" disabled>Elige</option>
                {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
            <label style={{ flex: "3 1 260px" }}>Qué hay que hacer<input name="que" required maxLength={200} placeholder="Ej.: hacer la carta de trabajo del cliente" /></label>
            <label>Para cuándo<input type="date" name="fecha" defaultValue={hoyISO()} required /></label>
            <label>Hora (opcional)<input type="time" name="hora" /></label>
            <label style={{ flex: "2 1 220px" }}>Cliente (opcional)
              <select name="empresa" defaultValue="">
                <option value="">Ninguno</option>
                {clientes.filter((c) => !c.propia && c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
          </Formulario>
          </div>
        </details>
      )}
      <section className="chat-hilo-abierto" aria-label="Chat del equipo">
        <div className="chat-mensajes" role="log" aria-live="polite">
          {mensajes.length === 0 && <Vacio icono="chat" titulo="Todavía no hay mensajes" texto="Escribe el primero." />}
          {mensajes.map((m) => (
            <div key={m.id} className={`chat-burbuja${m.autor_id === usuario.id ? " mia" : ""}`}>
              <div className="chat-quien">
                {m.autor_id === usuario.id ? "Tú" : m.autor} · {cuando(m.creado)}
                {m.empresa_id && <> · sobre <Link href={`/e/${m.empresa_id}`}>{nombres.get(m.empresa_id) ?? "un cliente"}</Link></>}
              </div>
              <div className="chat-texto">{m.texto}</div>
              {m.enlace && <div><Link href={m.enlace}>Abrir →</Link></div>}
              <div><Link className="sub" href={`/firma/${fid}/mi-agenda?de=${m.id}`}>Pasar a la agenda</Link></div>
            </div>
          ))}
          <div id="chat-fin" />
        </div>
        <Escribir firmaId={fid} />
        <Actualizar firmaId={fid} sinLeer={nuevos} cantidad={mensajes.length} />
      </section>
    </Pagina>
  );
}
