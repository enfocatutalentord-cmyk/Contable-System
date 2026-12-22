import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Chip, Cifra, Cifras, ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { EnviarWhatsApp } from "@/app/whatsapp";
import { accesoEmpresa, accesoFirma, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { ESTADOS_SOLICITUD, listarSolicitudes, ORIGENES_SOLICITUD, TIPOS_FORMULARIO } from "@/lib/formularios";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { avance, TONO_SOLICITUD } from "@/lib/solicitudes";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { PestanasSolicitudes } from "./pestanas";

export const metadata = { title: "Solicitudes · Empire Tax & Legal" };

const CUADROS = [["atrasadas", "Atrasadas"], ["recibida", "Recibidas"], ["en_proceso", "En proceso"], ["esperando", "Esperando al cliente"], ["cotizada", "Cotizadas"], ["completada", "Listas por enviar"]] as const;

// Las solicitudes sin completar, una por línea; los cuadritos filtran (rediseño, entrega 4).
export default async function SolicitudesAbiertas({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string; cliente?: string; de?: string; buscar?: string; nueva?: string }> }) {
  const { fid } = await params;
  const { ver = "", cliente = "", de = "", buscar = "", nueva } = await searchParams;
  if (nueva) redirect(`/firma/${fid}/solicitudes/nueva`);
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const datos = await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => ({
    c,
    solicitudes: await listarSolicitudes(tx, true),
    requisitos: await tx<{ solicitud_id: string; estado: string }[]>`
      SELECT r.solicitud_id, r.estado FROM requisitos_solicitud r JOIN solicitudes s ON s.id = r.solicitud_id WHERE s.estado NOT IN ('entregada', 'descartada', 'cancelada')`,
    formularios: await tx<{ id: string; tipo: string; recibido_en: Date }[]>`SELECT id, tipo, recibido_en FROM formularios WHERE estado = 'recibido' AND tipo <> 'levantamiento' ORDER BY recibido_en`,
  }))));
  const [equipo, suspendidos] = await Promise.all([equipoDe(fid), empresasSuspendidas(fid)]);
  const todas = datos.flatMap((d) => d.solicitudes.map((s) => ({ c: d.c, s, av: avance(d.requisitos.filter((r) => r.solicitud_id === s.id)) })));
  const formularios = datos.flatMap((d) => d.formularios.map((f) => ({ c: d.c, f })));

  const palabra = buscar.trim().toLowerCase();
  const filtradas = todas.filter(({ c, s }) => (!cliente || c.id === cliente) && (!de || s.responsable_id === (de === "yo" ? usuario.id : de))
    && (!palabra || `${s.servicio ?? ""} ${s.descripcion} ${c.nombre}`.toLowerCase().includes(palabra)));
  const atrasada = (s: (typeof todas)[number]["s"]) => s.estado !== "completada" && !!s.fecha_requerida && s.fecha_requerida < hoy;
  const enCuadro = (k: string, s: (typeof todas)[number]["s"]) => (k === "atrasadas" ? atrasada(s) : s.estado === k);
  const visibles = ver ? filtradas.filter(({ s }) => enCuadro(ver, s)) : filtradas;

  // El envío con un clic lo ve quien puede compartir documentos de ese cliente.
  const puedeEnviar = new Set<string>();
  if (ver === "completada") {
    for (const id of new Set(visibles.map(({ c }) => c.id))) if (puede((await accesoEmpresa(id)).permisos, "exportar")) puedeEnviar.add(id);
  }
  const direccion = (k: string) => {
    const q = new URLSearchParams(Object.entries({ ver: k, cliente, de, buscar }).filter(([, v]) => v));
    return `/firma/${fid}/solicitudes${q.size ? `?${q}` : ""}`;
  };

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Solicitudes" }]} titulo="Solicitudes"
      acciones={<Link className="ui-boton primario" href={`/firma/${fid}/solicitudes/nueva`}>Nueva solicitud</Link>}>
      <PestanasSolicitudes fid={fid} actual="abiertas" administrador={firma.administrador} />
      <Cifras>
        {CUADROS.map(([k, nombre]) => {
          const n = filtradas.filter(({ s }) => enCuadro(k, s)).length;
          return <Cifra key={k} etiqueta={nombre} valor={n} href={direccion(ver === k ? "" : k)} activa={ver === k} tono={!n ? "neutro" : k === "atrasadas" ? "peligro" : TONO_SOLICITUD[k]} />;
        })}
      </Cifras>
      <form className="ui-filtros" method="get">
        {ver && <input type="hidden" name="ver" value={ver} />}
        <label>Cliente<select name="cliente" defaultValue={cliente}><option value="">Todos</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label>Responsable<select name="de" defaultValue={de}><option value="">Todos</option><option value="yo">Me tocan a mí</option>{equipo.filter((p) => p.id !== usuario.id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <label>Buscar<input name="buscar" defaultValue={buscar} /></label>
        <button type="submit" className="ui-boton">Filtrar</button>
        {(cliente || de || buscar || ver) && <Link className="ui-boton" href={`/firma/${fid}/solicitudes`}>Quitar filtros</Link>}
      </form>
      <div className="ui-pila">
        {formularios.length > 0 && (
          <Panel titulo="Formularios por revisar" total={formularios.length}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>{formularios.map(({ c, f }) => (
              <li key={f.id}><Link href={`/e/${c.id}/solicitudes`}>{c.nombre}: {TIPOS_FORMULARIO[f.tipo].nombre}</Link> · recibido el {f.recibido_en.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}</li>
            ))}</ul>
          </Panel>
        )}
        {visibles.length === 0 ? (
          <div className="ui-panel"><Vacio icono="check" titulo="No hay solicitudes aquí" texto={todas.length ? "Cambia el filtro para ver las demás." : "Aquí aparece lo que piden los clientes."} /></div>
        ) : (
          <div className="ui-panel">
            <ListaEstado>
              {visibles.map(({ c, s, av }) => (
                <li key={s.id} className={`t-${atrasada(s) ? "peligro" : TONO_SOLICITUD[s.estado]}`}>
                  <Link className="ui-linea" href={`/e/${c.id}/solicitudes/${s.id}`}>
                    <span className="nombre">{s.servicio ?? s.descripcion}</span>
                    <span className="que">{[c.nombre, s.responsable, ORIGENES_SOLICITUD[s.origen]].filter(Boolean).join(" · ")}</span>
                    {suspendidos.has(c.id) && <Chip tono="peligro">Suspendido</Chip>}
                    {av.total > 0 && <Chip>{av.recibidos} de {av.total} recibidos</Chip>}
                    <Chip tono={TONO_SOLICITUD[s.estado]}>{ESTADOS_SOLICITUD[s.estado]}</Chip>
                    {atrasada(s) && <Chip tono="peligro">Atrasada</Chip>}
                    <span className="fin">{s.fecha_requerida ? verFecha(s.fecha_requerida) : "Sin fecha"}</span>
                  </Link>
                  {ver === "completada" && puedeEnviar.has(c.id) && (
                    <div style={{ padding: "0 0 8px 12px" }}><EnviarWhatsApp empresaId={c.id} clave="entrega_solicitud" docRef={{ tipo: "entrega_solicitud", id: s.id }} etiqueta="Enviársela por WhatsApp" /></div>
                  )}
                </li>
              ))}
            </ListaEstado>
          </div>
        )}
      </div>
    </Pagina>
  );
}
