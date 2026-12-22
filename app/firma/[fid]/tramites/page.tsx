import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { Chip, Cifra, Cifras, ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { conEmpresa } from "@/lib/db";
import { laborablesEntre } from "@/lib/dias-laborables";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { empresasSuspendidas } from "@/lib/suspensiones";
import { ETAPAS, feriadosDe, INSTITUCIONES, porEntregar, resumenTramites, TONO_TRAMITE } from "@/lib/tramites";
import { PestanasTramites } from "./pestanas";

export const metadata = { title: "Trámites abiertos · Empire Tax & Legal" };

const CUADROS = [["vencidos", "Vencidos"], ["pendiente", "Recibidos"], ["en_proceso", "En proceso"], ["esperando", "Esperando al cliente"], ["en_espera", "En espera de respuesta"], ["listos", "Listos por entregar"]] as const;

// Los trámites sin terminar (y los terminados que falta entregar), uno por línea; los cuadritos filtran (rediseño, entrega 5).
export default async function TramitesAbiertos({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ ver?: string; cliente?: string; de?: string; ante?: string; buscar?: string; nuevo?: string; nombre?: string; solicitud?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const { ver = "", cliente = "", de = "", ante = "", buscar = "" } = sp;
  // Los enlaces de antes abrían el formulario aquí mismo.
  if (sp.nuevo) {
    const q = new URLSearchParams(Object.entries({ cliente, nombre: sp.nombre ?? "", solicitud: sp.solicitud ?? "" }).filter(([, v]) => v));
    redirect(`/firma/${fid}/tramites/nuevo${q.size ? `?${q}` : ""}`);
  }
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const clientes = (await clientesDeFirma(fid, usuario.id, firma.administrador)).filter((c) => !c.propia);
  const [filas, equipo, feriados, suspendidos] = await Promise.all([
    Promise.all(clientes.map(async (c) => (await conEmpresa(c.id, (tx) => resumenTramites(tx, true))).map((t) => ({ c, t })))).then((x) => x.flat()),
    equipoDe(fid), feriadosDe(fid), empresasSuspendidas(fid),
  ]);
  filas.sort((a, b) => a.t.plazo.localeCompare(b.t.plazo));

  const palabra = buscar.trim().toLowerCase();
  const filtradas = filas.filter(({ c, t }) => (!cliente || c.id === cliente) && (!de || t.responsable_id === (de === "yo" ? usuario.id : de))
    && (!ante || t.institucion === ante) && (!palabra || `${t.tipo} ${t.numero ?? ""} ${c.nombre}`.toLowerCase().includes(palabra)));
  const vencido = (t: (typeof filas)[number]["t"]) => t.estado === "abierto" && t.plazo < hoy;
  const enCuadro = (k: string, t: (typeof filas)[number]["t"]) => (k === "vencidos" ? vencido(t) : k === "listos" ? porEntregar(t) : t.estado === "abierto" && t.etapa === k);
  const visibles = ver ? filtradas.filter(({ t }) => enCuadro(ver, t)) : filtradas;
  const direccion = (k: string) => {
    const q = new URLSearchParams(Object.entries({ ver: k, cliente, de, ante, buscar }).filter(([, v]) => v));
    return `/firma/${fid}/tramites${q.size ? `?${q}` : ""}`;
  };
  const faltan = (hasta: string) => {
    const n = laborablesEntre(hoy, hasta, feriados);
    return n < 0 ? `venció hace ${-n} día${n === -1 ? "" : "s"}` : n === 0 ? "vence hoy" : `faltan ${n} día${n === 1 ? "" : "s"}`;
  };

  return (
    <Pagina migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Trámites" }]} titulo="Trámites abiertos"
      acciones={<Link className="ui-boton primario" href={`/firma/${fid}/tramites/nuevo`}>Nuevo trámite</Link>}>
      <PestanasTramites fid={fid} actual="abiertos" administrador={firma.administrador} />
      <Cifras>
        {CUADROS.map(([k, nombre]) => {
          const n = filtradas.filter(({ t }) => enCuadro(k, t)).length;
          return <Cifra key={k} etiqueta={nombre} valor={n} href={direccion(ver === k ? "" : k)} activa={ver === k} tono={!n ? "neutro" : k === "vencidos" ? "peligro" : k === "listos" ? "dorado" : TONO_TRAMITE[k]} />;
        })}
      </Cifras>
      <form className="ui-filtros" method="get">
        {ver && <input type="hidden" name="ver" value={ver} />}
        <label>Cliente<select name="cliente" defaultValue={cliente}><option value="">Todos</option>{clientes.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
        <label>Responsable<select name="de" defaultValue={de}><option value="">Todos</option><option value="yo">Me tocan a mí</option>{equipo.filter((p) => p.id !== usuario.id).map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select></label>
        <label>Institución<select name="ante" defaultValue={ante}><option value="">Todas</option>{Object.entries(INSTITUCIONES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
        <label>Buscar<input name="buscar" defaultValue={buscar} /></label>
        <button type="submit" className="ui-boton">Filtrar</button>
        {(cliente || de || ante || buscar || ver) && <Link className="ui-boton" href={`/firma/${fid}/tramites`}>Quitar filtros</Link>}
      </form>
      {visibles.length === 0 ? (
        <div className="ui-panel"><Vacio icono="check" titulo="No hay trámites aquí" texto={filas.length ? "Cambia el filtro para ver los demás." : "Crea uno con «Nuevo trámite»."} /></div>
      ) : (
        <Panel titulo="Trámites" total={visibles.length} abierto>
          <ListaEstado>
            {visibles.map(({ c, t }) => (
              <li key={t.id} className={`t-${vencido(t) ? "peligro" : porEntregar(t) ? "dorado" : TONO_TRAMITE[t.etapa]}`}>
                <Link className="ui-linea" href={`/firma/${fid}/tramites/${c.id}/${t.id}`}>
                  <span className="nombre">{t.tipo}</span>
                  <span className="que">{[c.nombre, t.responsable, t.institucion !== "otra" ? INSTITUCIONES[t.institucion] : null, t.proximo && `sigue: ${t.proximo}`].filter(Boolean).join(" · ")}</span>
                  {suspendidos.has(c.id) && <Chip tono="peligro">Suspendido</Chip>}
                  {t.pendientes > 0 && <Chip>{t.hechos} de {t.pendientes} pasos</Chip>}
                  <Chip tono={porEntregar(t) ? "dorado" : TONO_TRAMITE[t.etapa]}>{porEntregar(t) ? "Listo por entregar" : ETAPAS[t.etapa]}</Chip>
                  {vencido(t) && <Chip tono="peligro">Vencido</Chip>}
                  <span className="fin">{verFecha(t.plazo)}{t.estado === "abierto" && ` · ${faltan(t.plazo)}`}</span>
                </Link>
              </li>
            ))}
          </ListaEstado>
        </Panel>
      )}
    </Pagina>
  );
}
