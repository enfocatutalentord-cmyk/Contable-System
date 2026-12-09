import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa, accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { CARPETAS, listarExpediente } from "@/lib/expediente";
import { clientesDeFirma } from "@/lib/firma";
import { verFecha } from "@/lib/montos";
import { puedeVer } from "@/lib/pestanas";

export const metadata = { title: "Ver documentos del cliente · Empire Tax & Legal" };

// Reconstrucción 6b: para consultar y escoger con cuál documento trabajar. Desde aquí no se carga ni se cambia nada: los documentos del cliente
// se cargan en Clientes › Documentos del cliente.
export default async function VerDocumentosDelCliente({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ cliente?: string }> }) {
  const { fid } = await params;
  const { cliente } = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const elegido = esUuid(cliente ?? "") ? clientes.find((c) => c.id === cliente) ?? null : null;
  let lista: Awaited<ReturnType<typeof listarExpediente>> = [];
  let puede = false;
  if (elegido) {
    const acceso = await accesoEmpresa(elegido.id);
    puede = puedeVer(acceso.pestanas, "/expediente");
    if (puede) lista = await conEmpresa(elegido.id, (tx) => listarExpediente(tx, elegido.id, false));
  }
  const carpetas = Object.entries(CARPETAS).map(([k, c]) => [k, c.nombre, lista.filter((x) => x.carpeta === k)] as const).filter(([, , x]) => x.length);

  return (
    <Pagina
      migas={[{ texto: "Documentos y trámites" }, { texto: "Ver documentos del cliente" }]}
      titulo="Ver documentos del cliente"
      descripcion="Solo para consultar y escoger con cuál trabajar. Desde aquí no se carga nada."
      acciones={<Link className="ui-boton" href={`/firma/${fid}/documentos-tramites`}>Documentos de los trámites</Link>}
    >
      <div className="ui-pila">
        <Panel titulo="Cliente">
          <form method="get" className="fila" style={{ alignItems: "end" }}>
            <label style={{ flex: "2 1 260px" }}>¿De qué cliente?
              <select name="cliente" defaultValue={elegido?.id ?? ""}>
                <option value="">Elige un cliente</option>
                {clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>
            <button className="ui-boton primario" type="submit">Ver</button>
          </form>
        </Panel>
        {!elegido ? null : !puede ? (
          <div className="ui-panel"><Vacio icono="carpeta" titulo="No tienes acceso a su expediente" /></div>
        ) : carpetas.length === 0 ? (
          <div className="ui-panel"><Vacio icono="carpeta" titulo="Este cliente no tiene documentos todavía" /></div>
        ) : carpetas.map(([k, nombre, docs]) => (
          <Panel key={k} titulo={`${k} · ${nombre}`}>
            <div className="ui-tabla"><table>
              <thead><tr><th>Documento</th><th>Fecha</th></tr></thead>
              <tbody>{docs.map((x) => (
                <tr key={x.id}>
                  <td>{x.documentoId ? <a href={x.enlace} target="_blank" rel="noreferrer">{x.titulo}</a> : <Link href={x.enlace}>{x.titulo}</Link>}
                    {x.detalle && <div className="sub" style={{ margin: 0 }}>{x.detalle}</div>}
                    {x.origen === "sistema" && <Chip tono="neutro">Del sistema</Chip>}</td>
                  <td>{verFecha(x.fecha)}</td>
                </tr>))}</tbody>
            </table></div>
          </Panel>
        ))}
      </div>
    </Pagina>
  );
}
