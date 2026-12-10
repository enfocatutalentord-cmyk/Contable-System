import { Formulario } from "@/app/formulario";
import { Pagina, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { marcarLeidoCliente, mensajesCliente } from "@/lib/chat-cliente";
import { conEmpresa } from "@/lib/db";
import { escribirEnChatCliente } from "./acciones";
import { Refrescar } from "./refrescar";

export const metadata = { title: "Chat · Empire Tax & Legal" };

const cuando = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Reconstrucción 10c: la conversación entre un cliente y la firma. La misma pantalla la ven los dos lados.
export default async function ChatCliente({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { usuario, empresa } = await accesoEmpresa(id);
  const cliente = await soloCliente(empresa.firma_id, usuario.id);
  const mensajes = await conEmpresa(id, async (tx) => {
    const l = await mensajesCliente(tx, id);
    await marcarLeidoCliente(tx, id, usuario.id);
    return l;
  });

  return (
    <Pagina
      migas={cliente ? [{ texto: "Inicio", href: `/e/${id}` }, { texto: "Chat con Empire" }]
        : [{ texto: "Chat con clientes", href: `/firma/${empresa.firma_id}/chat-clientes` }, { texto: empresa.nombre }]}
      titulo={cliente ? "Chat con Empire" : `Chat con ${empresa.nombre}`}
      descripcion={cliente ? "Escríbenos lo que necesites. Solo tu empresa y Empire ven esta conversación." : "Lo que escribas aquí lo ve el cliente en su aplicación. Los mensajes no se borran."}
    >
      <section className="chat-hilo-abierto" aria-label="Conversación">
        <div className="chat-mensajes" role="log" aria-live="polite">
          {mensajes.length === 0 && <Vacio icono="chat" titulo="Todavía no hay mensajes" texto="Escribe el primero." />}
          {mensajes.map((m) => (
            <div key={m.id} className={`chat-burbuja${m.autor_id === usuario.id ? " mia" : ""}`}>
              <div className="chat-quien">{m.autor_id === usuario.id ? "Tú" : cliente && m.de_equipo ? `${m.autor} · Empire` : m.autor} · {cuando(m.creado)}</div>
              <div className="chat-texto">{m.texto}</div>
            </div>
          ))}
          <div id="chat-fin" />
        </div>
        <Formulario accion={escribirEnChatCliente.bind(null, id)} boton="Enviar" className="fila">
          <label style={{ flex: "1 1 260px" }}>Mensaje<textarea name="texto" rows={2} required maxLength={2000} /></label>
        </Formulario>
        <Refrescar cantidad={mensajes.length} />
      </section>
    </Pagina>
  );
}
