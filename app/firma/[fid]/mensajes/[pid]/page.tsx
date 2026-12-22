import Link from "next/link";
import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { nombreMes } from "@/lib/bitacora";
import { esDeCobro, faltantes, llenar, sinNombre } from "@/lib/mensajes";
import { contactoDeEmpresa } from "@/lib/mensajes-db";
import { clientesDelMensaje, cuandoSale, GRUPOS, programacionesDe } from "@/lib/mensajes-programados";
import { hoyISO } from "@/lib/montos";
import { clienteDelMensajeAccion } from "../../../mensajes-acciones";
import { FormularioMensaje } from "../formulario";

export const metadata = { title: "Mensaje · Empire Tax & Legal" };

export default async function Mensaje({ params, searchParams }: { params: Promise<{ fid: string; pid: string }>; searchParams: Promise<{ cliente?: string }> }) {
  const { fid, pid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const p = esUuid(pid) ? (await programacionesDe(fid)).find((x) => x.id === pid) : undefined;
  if (!p) notFound();
  const clientes = await clientesDelMensaje(p);
  const grupo = clientes.filter((c) => c.enGrupo);
  const fuera = clientes.filter((c) => !c.enGrupo);
  const elegido = clientes.find((c) => c.id === sp.cliente) ?? grupo[0];
  const contacto = elegido ? await contactoDeEmpresa(elegido.id) : null;
  const hoy = hoyISO();
  const anios = elegido?.inicio ? Number(hoy.slice(0, 4)) - Number(elegido.inicio.slice(0, 4)) : 0;
  const vista = elegido ? llenar(contacto?.nombre ? p.texto : sinNombre(p.texto), {
    nombre: contacto?.nombre ?? undefined, empresa: elegido.nombre, mes: nombreMes(hoy.slice(0, 7)), ...(anios > 0 ? { "años": String(anios) } : {}),
  }) : null;
  const volver = esDeCobro(p.clave) ? `/firma/${fid}/empire/mensajes` : `/firma/${fid}/mensajes`;

  return (
    <Pagina
      migas={[{ texto: "Mensajes", href: volver }, { texto: p.nombre }]}
      titulo={p.nombre}
      descripcion={`${cuandoSale(p)} · ${p.modo === "automatico" ? "automático" : "manual"} · ${GRUPOS[p.grupo]}`}
      aLaVista
    >
      <div className="ui-pila" style={{ maxWidth: 860 }}>
        {p.cuando === "al_emitir" && p.modo === "automatico" && (
          <p className="ui-nota">En automático, cada factura recién emitida sale por correo con su PDF y el texto de «Correo: envío de factura». Las igualas salen después de verificarlas.</p>
        )}
        <Panel titulo="Vista previa">
          {clientes.length > 0 && (
            <form method="get" className="ui-filtros">
              <label>Cliente<select name="cliente" defaultValue={elegido?.id}>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
              <button className="ui-boton" type="submit">Ver</button>
            </form>
          )}
          {vista ? <>
            <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{vista}</p>
            {faltantes(vista).length > 0 && <p className="sub" style={{ marginBottom: 0 }}>Se llena al enviarlo: {faltantes(vista).map((f) => `[${f}]`).join(", ")}.</p>}
          </> : <p className="sub" style={{ margin: 0 }}>Agrega un cliente para ver cómo le llega.</p>}
        </Panel>

        <Panel titulo={`A quiénes va (${grupo.length})`}>
          {p.grupo !== "ninguno" && <p className="sub" style={{ marginTop: 0 }}>{GRUPOS[p.grupo]}: los nuevos entran solos y los que se van salen solos.</p>}
          {grupo.length === 0 && <p className="sub">Nadie todavía.</p>}
          <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
            {grupo.map((c) => (
              <li key={c.id} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center", padding: "6px 0", borderBottom: "1px solid var(--borde)" }}>
                <Link href={`/e/${c.id}`} style={{ flex: "1 1 200px" }}>{c.nombre}</Link>{c.aMano && <> <Chip>Agregado a mano</Chip></>}
                {firma.administrador && <Formulario accion={clienteDelMensajeAccion.bind(null, fid, p.id, c.id, false)} boton="Quitar" className="boton-chico"><></></Formulario>}
              </li>
            ))}
          </ul>
          {firma.administrador && fuera.length > 0 && (
            <Formulario accion={clienteDelMensajeAccion.bind(null, fid, p.id, "", true)} boton="Agregar" className="fila">
              <label>Agregar un cliente<select name="empresa" required defaultValue=""><option value="" disabled>Elige</option>{fuera.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
            </Formulario>
          )}
        </Panel>

        {firma.administrador && <Panel titulo="Cambiar el mensaje"><FormularioMensaje key={`${p.texto}${p.cuando}${p.modo}${p.grupo}${p.activo}`} fid={fid} p={p} /></Panel>}
      </div>
    </Pagina>
  );
}
