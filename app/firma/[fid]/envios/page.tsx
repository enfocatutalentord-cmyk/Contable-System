import Link from "next/link";
import { notFound } from "next/navigation";
import { Cifra, Cifras, ListaEstado, Pagina, Vacio } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { GRUPOS_ENVIO, type GrupoEnvio, type PorEnviar, porEnviarDe } from "@/lib/bandeja";
import { programar } from "@/lib/mensajes-programados";
import { Enviados } from "./enviados";
import { conEmpresa, db } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";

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
  await programar(fid, hoy); // los mensajes programados que tocan hoy

  const items: (PorEnviar & { empresaId: string; cliente: string })[] = [];
  for (const c of await clientesDeFirma(fid, usuario.id, firma.administrador)) {
    if (!c.activa || !puede((await accesoEmpresa(c.id)).permisos, "exportar")) continue;
    const suyos = await conEmpresa(c.id, (tx) => porEnviarDe(tx, { empresaId: c.id, firmaId: fid, hoy, propia: c.id === f?.propia }));
    items.push(...suyos.map((i) => ({ ...i, empresaId: c.id, cliente: i.cliente ?? c.nombre })));
  }
  const cuantos = (g: GrupoEnvio) => items.filter((i) => i.grupo === g).length;
  const grupos = (Object.keys(GRUPOS_ENVIO) as GrupoEnvio[]).filter((g) => g !== "programado" || cuantos(g) > 0);
  const elegido = grupos.find((g) => g === ver);
  const visibles = items.filter((i) => !elegido || i.grupo === elegido).sort((a, b) => a.desde.localeCompare(b.desde));

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Bandeja de envíos" }]}
      titulo="Bandeja de envíos"
      descripcion="Todo lo que está listo para mandarle a un cliente. Toca una línea para ver el detalle y enviarlo por su chat, el grupo o el correo."
    >
      <nav className="ui-pastillas" aria-label="Bandeja" style={{ marginBottom: 12 }}>
        <Link className="ui-pastilla" href={`/firma/${fid}/envios`} aria-current="true">Pendientes de envío ({items.length})</Link>
        <Link className="ui-pastilla" href={`/firma/${fid}/envios?vista=enviados`}>Enviados</Link>
      </nav>

      <Cifras>
        {grupos.map((g) => (
          <Cifra key={g} etiqueta={GRUPOS_ENVIO[g]} valor={cuantos(g)} tono={cuantos(g) ? "aviso" : "neutro"}
            href={elegido === g ? `/firma/${fid}/envios` : `/firma/${fid}/envios?ver=${g}`} activa={elegido === g} />
        ))}
      </Cifras>

      {visibles.length === 0 ? (
        <Vacio icono="check" titulo="No hay nada por enviar" texto="Lo que se termine aparecerá aquí solo." />
      ) : (
        <ListaEstado>
          {visibles.map((i) => (
            <FichaLateral key={`${i.ref.tipo}-${i.ref.id}`} tono="aviso" titulo={i.texto}
              linea={<><span className="nombre">{i.cliente}</span><span className="que">{i.texto}</span><span className="fin">{verFecha(i.desde)}</span></>}>
              <dl className="ui-datos">
                <dt>Cliente</dt><dd>{i.cliente}</dd>
                <dt>Tipo</dt><dd>{GRUPOS_ENVIO[i.grupo]}</dd>
                <dt>Detalle</dt><dd>{i.detalle}</dd>
                <dt>Desde</dt><dd>{verFecha(i.desde)}</dd>
              </dl>
              <div className="ui-fila">
                <EnviarWhatsApp empresaId={i.empresaId} clave={i.clave} docRef={i.ref} etiqueta="Enviar" conCorreo />
                <Link className="ui-boton" href={i.enlace}>Abrir de dónde sale</Link>
              </div>
            </FichaLateral>
          ))}
        </ListaEstado>
      )}
    </Pagina>
  );
}
