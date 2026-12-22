import Link from "next/link";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { fechaLarga } from "@/lib/agenda";
import { seVeEl } from "@/lib/agenda-estado";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { entradasDeAgenda } from "@/lib/mi-agenda";
import { Calendario, celdasDelMes } from "../calendario";
import { ListaAgenda, Pestanas, type Contexto } from "../comun";
import { base, esDia, fichas } from "../datos";

export const metadata = { title: "Calendario general · Empire Tax & Legal" };

// Calendario de agenda general: todo lo de todo el equipo. Solo la administradora.
export default async function General({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ dia?: string; persona?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const b = await base(fid, true);
  const { hoy, usuario, firma } = b;
  const dia = esDia(sp.dia) ? sp.dia! : hoy;
  const mes = dia.slice(0, 7);
  const persona = b.personas.find((p) => p.id === sp.persona)?.id ?? null;
  const ruta = `/firma/${fid}/mi-agenda/general`;
  const enlace = (d: string) => `${ruta}?${new URLSearchParams({ dia: d, ...(persona ? { persona } : {}) })}`;
  const celdas = celdasDelMes(mes);
  const entradas = await entradasDeAgenda({ firmaId: fid, persona, empresas: b.empresas, desde: celdas.find(Boolean)!, hasta: celdas.findLast(Boolean)! });
  const delDia = entradas.filter((x) => seVeEl(x, dia, hoy) && !x.hecha);
  const ctx: Contexto = {
    fid, hoy, usuarioId: usuario.id, administrador: firma.administrador, personas: b.personas, clientes: b.clientes, propia: b.propia, ...(await fichas(fid, delDia)),
  };

  return (
    <Pagina
      migas={[{ texto: "Mi agenda", href: `/firma/${fid}/mi-agenda` }, { texto: "Calendario general" }]}
      titulo="Calendario general"
      descripcion="Los pendientes, citas, pasos y entregas de todo el equipo. Toca un día para ver su lista."
    >
      <Pestanas fid={fid} actual="general" administrador={firma.administrador} />
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={enlace(`${moverMes(mes, -1)}-01`)} aria-label="Mes anterior">←</Link>
        <strong>{nombreMes(mes).replace(/^./, (c) => c.toUpperCase())}</strong>
        <Link className="ui-boton chico" href={enlace(`${moverMes(mes, 1)}-01`)} aria-label="Mes siguiente">→</Link>
        {dia !== hoy && <Link className="ui-boton chico" href={enlace(hoy)}>Hoy</Link>}
        <form method="get" className="ui-fila" style={{ marginLeft: "auto", alignItems: "flex-end" }}>
          <input type="hidden" name="dia" value={dia} />
          <label>Persona
            <select name="persona" defaultValue={persona ?? ""}><option value="">Todo el equipo</option>{b.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
          </label>
          <button className="ui-boton" type="submit">Ver</button>
        </form>
      </nav>
      <div className="ui-pila">
        <Calendario celdas={celdas} entradas={entradas} hoy={hoy} maximo={3} enlaceDia={(d) => `${enlace(d)}#dia`} conPersona />
        <Panel id="dia" titulo={`${fechaLarga(dia).replace(/^./, (c) => c.toUpperCase())}${dia === hoy ? " · hoy" : ""}`}>
          {delDia.length ? <ListaAgenda entradas={delDia} ctx={ctx} conPersona /> : <Vacio icono="calendario" titulo="Nada para este día" />}
        </Panel>
      </div>
    </Pagina>
  );
}
