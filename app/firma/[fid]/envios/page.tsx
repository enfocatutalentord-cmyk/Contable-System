import Link from "next/link";
import { notFound } from "next/navigation";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { enviadosHoy, GRUPOS_ENVIO, type GrupoEnvio, type PorEnviar, porEnviarDe } from "@/lib/bandeja";
import { Enviados } from "./enviados";
import { conEmpresa, db } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { Deshacer } from "./deshacer";

export const metadata = { title: "Bandeja de envíos · Empire Tax & Legal" };

// Reconstrucción 10a: todo lo que está listo para mandarle al cliente, en una sola pantalla. Cada quien ve lo de los clientes a los que
// puede compartirles documentos.
export default async function Envios({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string; vista?: string; cliente?: string; medio?: string; desde?: string; hasta?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { ver } = sp;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  if (sp.vista === "enviados") return <Enviados fid={fid} usuarioId={usuario.id} administrador={firma.administrador} sp={sp} />;
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${fid}`;

  const items: (PorEnviar & { empresaId: string; cliente: string })[] = [];
  const empresas: string[] = [];
  for (const c of await clientesDeFirma(fid, usuario.id, firma.administrador)) {
    if (!c.activa || !puede((await accesoEmpresa(c.id)).permisos, "exportar")) continue;
    empresas.push(c.id);
    const suyos = await conEmpresa(c.id, (tx) => porEnviarDe(tx, { empresaId: c.id, firmaId: fid, hoy, propia: c.id === f?.propia }));
    items.push(...suyos.map((i) => ({ ...i, empresaId: c.id, cliente: i.cliente ?? c.nombre })));
  }
  const enviados = await enviadosHoy(db() as never, empresas, usuario.id, hoy);
  const grupos = Object.keys(GRUPOS_ENVIO) as GrupoEnvio[];
  const cuantos = (g: GrupoEnvio) => items.filter((i) => i.grupo === g).length;
  const elegido = grupos.find((g) => g === ver);
  const visibles = grupos.filter((g) => (!elegido || g === elegido) && cuantos(g));

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Bandeja de envíos" }]}
      titulo="Bandeja de envíos"
      descripcion="Todo lo que está listo para mandarle a un cliente. Elige por dónde: su chat, el grupo o el correo."
    >
      <nav className="ui-pastillas" aria-label="Bandeja" style={{ marginBottom: 12 }}>
        <Link className="ui-pastilla" href={`/firma/${fid}/envios`} aria-current="true">Pendientes de envío</Link>
        <Link className="ui-pastilla" href={`/firma/${fid}/envios?vista=enviados`}>Enviados</Link>
      </nav>

      <Cifras>
        <Cifra etiqueta="Por enviar" valor={items.length} tono={items.length ? "aviso" : "neutro"} />
        <Cifra etiqueta="Enviados hoy" valor={enviados.length} />
      </Cifras>

      {items.length > 0 && (
        <div className="fila">
          <Link className={`ui-boton${elegido ? "" : " primario"}`} href={`/firma/${fid}/envios`}>Todo ({items.length})</Link>
          {grupos.filter(cuantos).map((g) => (
            <Link key={g} className={`ui-boton${elegido === g ? " primario" : ""}`} href={`/firma/${fid}/envios?ver=${g}`}>{GRUPOS_ENVIO[g]} ({cuantos(g)})</Link>
          ))}
        </div>
      )}

      <div className="ui-pila">
        {items.length === 0 && <Vacio icono="check" titulo="No hay nada por enviar" texto="Lo que se termine aparecerá aquí solo." />}
        {visibles.map((g) => (
          <Panel key={g} titulo={`${GRUPOS_ENVIO[g]}`} total={cuantos(g)}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Cliente</th><th>Qué se envía</th><th>Desde</th><th></th></tr></thead>
                <tbody>
                  {items.filter((i) => i.grupo === g).sort((a, b) => a.desde.localeCompare(b.desde)).map((i) => (
                    <tr key={`${i.ref.tipo}-${i.ref.id}`}>
                      <td>{i.cliente}</td>
                      <td><Link href={i.enlace}>{i.texto}</Link><br /><span className="sub">{i.detalle}</span></td>
                      <td>{verFecha(i.desde)}</td>
                      <td><EnviarWhatsApp empresaId={i.empresaId} clave={i.clave} docRef={i.ref} etiqueta="Enviar" conCorreo /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        ))}

        {enviados.length > 0 && (
          <Panel titulo={`Enviado hoy`} total={enviados.length}>
            <div className="ui-tabla">
              <table>
                <thead><tr><th>Hora</th><th>Cliente</th><th>Qué se envió</th><th>Por</th><th></th></tr></thead>
                <tbody>
                  {enviados.map((e) => (
                    <tr key={e.id}>
                      <td>{e.hora}</td>
                      <td>{e.cliente}</td>
                      <td>{e.nombre}<br /><span className="sub">{e.quien}</span></td>
                      <td>{e.destino === "correo" ? "Correo" : "WhatsApp"}</td>
                      <td>{e.destino !== "correo" && (e.mio || firma.administrador) && <Deshacer empresaId={e.empresa_id} mensajeId={e.id} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
