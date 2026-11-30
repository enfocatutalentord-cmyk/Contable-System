import Link from "next/link";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { mensajesDelEquipo, sinLeer } from "@/lib/chat";
import { clientesDeFirma } from "@/lib/firma";
import { Actualizar, Escribir } from "./piezas";

export const metadata = { title: "Chat del equipo · Empire Tax & Legal" };

const cuando = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Chat del equipo (rediseño por menú, entrega C): una sola conversación entre quienes trabajan en la plataforma. Si algo es de un cliente,
// se menciona en el mensaje. Se abre desde la barra de arriba.
export default async function Chat({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = await clientesDeFirma(fid, usuario.id, firma.administrador, true);
  const ids = clientes.map((c) => c.id);
  const nombres = new Map(clientes.map((c) => [c.id, c.nombre]));
  const [mensajes, nuevos] = await Promise.all([mensajesDelEquipo(fid, ids), sinLeer(fid, usuario.id, ids)]);

  return (
    <>
      <h1>Chat del equipo</h1>
      <p className="sub">
        Un solo chat para todo el equipo: escribe cualquier cosa y responde quien pueda primero. Si es de un cliente, nómbralo en el mensaje.
        No salen correos ni mensajes de WhatsApp, y los mensajes no se borran.
      </p>
      <section className="chat-hilo-abierto" aria-label="Chat del equipo">
        <div className="chat-mensajes" role="log" aria-live="polite">
          {mensajes.length === 0 && <p className="sub">Todavía no hay mensajes. Escribe el primero.</p>}
          {mensajes.map((m) => (
            <div key={m.id} className={`chat-burbuja${m.autor_id === usuario.id ? " mia" : ""}`}>
              <div className="chat-quien">
                {m.autor_id === usuario.id ? "Tú" : m.autor} · {cuando(m.creado)}
                {m.empresa_id && <> · sobre <Link href={`/e/${m.empresa_id}`}>{nombres.get(m.empresa_id) ?? "un cliente"}</Link></>}
              </div>
              <div className="chat-texto">{m.texto}</div>
            </div>
          ))}
          <div id="chat-fin" />
        </div>
        <Escribir firmaId={fid} />
        <Actualizar firmaId={fid} sinLeer={nuevos} cantidad={mensajes.length} />
      </section>
    </>
  );
}
