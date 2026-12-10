import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { sinLeerCliente, ultimoDelChat } from "@/lib/chat-cliente";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";

export const metadata = { title: "Chat con clientes · Empire Tax & Legal" };

const cuando = (d: Date) => d.toLocaleString("es-DO", { timeZone: "America/Santo_Domingo", dateStyle: "short", timeStyle: "short" });

// Reconstrucción 10c: las conversaciones con los clientes que la persona ve; primero las que esperan respuesta.
export default async function ChatClientes({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const con = [];
  const sin = [];
  for (const c of clientes) {
    const d = await conEmpresa(c.id, async (tx) => ({ ultimo: await ultimoDelChat(tx, c.id), nuevos: await sinLeerCliente(tx, c.id, usuario.id, true) }));
    if (d.ultimo) con.push({ c, ultimo: d.ultimo, nuevos: d.nuevos });
    else if (c.activa) sin.push(c);
  }
  con.sort((a, b) => Number(a.ultimo.de_equipo) - Number(b.ultimo.de_equipo) || b.ultimo.creado.getTime() - a.ultimo.creado.getTime());

  return (
    <Pagina
      migas={[{ texto: "Clientes" }, { texto: "Chat con clientes" }]}
      titulo="Chat con clientes"
      descripcion="Cada cliente tiene su conversación aparte; nunca ve la de otro. El chat del equipo sigue arriba."
    >
      <div className="ui-pila">
        {con.length === 0 ? <Vacio icono="chat" titulo="Todavía no hay conversaciones" texto="Empieza una con cualquiera de tus clientes." /> : (
          <Panel titulo="Conversaciones">
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th>Último mensaje</th><th>Cuándo</th><th></th></tr></thead>
                <tbody>
                  {con.map(({ c, ultimo, nuevos }) => (
                    <tr key={c.id}>
                      <td><Link href={`/e/${c.id}/chat`}>{c.nombre}</Link></td>
                      <td>{ultimo.de_equipo ? "Empire: " : ""}{ultimo.texto.slice(0, 90)}</td>
                      <td>{cuando(ultimo.creado)}</td>
                      <td>{!ultimo.de_equipo && <Chip tono="aviso">Sin responder{nuevos ? ` · ${nuevos} sin leer` : ""}</Chip>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
        {sin.length > 0 && (
          <Panel titulo="Escribirle a un cliente">
            <ul style={{ margin: 0, paddingLeft: 18, columns: "240px" }}>{sin.map((c) => <li key={c.id}><Link href={`/e/${c.id}/chat`}>{c.nombre}</Link></li>)}</ul>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
