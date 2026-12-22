import Link from "next/link";
import { SaltoDeDia } from "@/app/salto-de-dia";
import { Cifra, Cifras, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { fechaLarga } from "@/lib/agenda";
import { delCronograma } from "@/lib/agenda-auxiliar";
import { ESTADOS_AGENDA, estadoDe, seVeEl, type EstadoAgenda } from "@/lib/agenda-estado";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conUsuario, db } from "@/lib/db";
import { esLaborable } from "@/lib/dias-laborables";
import { entradasDeAgenda, loQueAsigne, reprogramados } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { feriadosDe } from "@/lib/tramites";
import { Calendario, celdasDelMes, lunesDe, sumarDias } from "./calendario";
import { ListaAgenda, NuevoPendiente, Pestanas, TONO_ESTADO, type Contexto } from "./comun";
import { base, cobrosDe, esDia, fichas } from "./datos";

export const metadata = { title: "Mi agenda · Empire Tax & Legal" };

// Mi agenda (rediseño del 21-dic-2026): solo la propia, por día, semana o mes.
export default async function MiAgenda({ params, searchParams }: {
  params: Promise<{ fid: string }>; searchParams: Promise<{ vista?: string; dia?: string; ver?: string; de?: string }>;
}) {
  const { fid } = await params;
  const sp = await searchParams;
  const b = await base(fid);
  const { hoy, usuario, firma } = b;
  const vista = sp.vista === "semana" || sp.vista === "mes" ? sp.vista : "dia";
  const dia = esDia(sp.dia) ? sp.dia! : hoy;
  const mes = dia.slice(0, 7);
  const ver = sp.ver && sp.ver in ESTADOS_AGENDA ? (sp.ver as EstadoAgenda) : null;
  const ruta = `/firma/${fid}/mi-agenda`;
  const enlace = (v: string, d: string, extra: Record<string, string> = {}) => `${ruta}?${new URLSearchParams({ vista: v, dia: d, ...extra })}`;

  const celdas = vista === "mes" ? celdasDelMes(mes) : Array.from({ length: 7 }, (_, i) => sumarDias(lunesDe(dia), i));
  const desde = vista === "dia" ? dia : celdas.find(Boolean)!, hasta = vista === "dia" ? dia : celdas.findLast(Boolean)!;
  const [entradas, cobros, movidos] = await Promise.all([
    entradasDeAgenda({ firmaId: fid, persona: usuario.id, empresas: b.empresas, desde, hasta }),
    cobrosDe(fid, b.propia, usuario.id, hoy, desde, hasta),
    reprogramados(fid, usuario.id, desde, hasta),
  ]);
  const todo = [...entradas, ...cobros];

  // Un mensaje del chat que se quiere pasar a la agenda llega aquí ya escrito.
  let mensaje: { texto: string; empresa_id: string | null } | undefined;
  if (sp.de && /^[0-9a-f-]{36}$/i.test(sp.de)) {
    [mensaje] = await db()<{ texto: string; empresa_id: string | null }[]>`SELECT texto, empresa_id FROM chat_mensajes WHERE id = ${sp.de} AND firma_id = ${fid}`;
    if (mensaje?.empresa_id && !b.empresas.includes(mensaje.empresa_id)) mensaje = undefined;
  }

  const delDia = vista === "dia" ? todo.filter((x) => seVeEl(x, dia, hoy)) : [];
  const cuantos = (e: EstadoAgenda) => delDia.filter((x) => estadoDe(x, hoy) === e).length;
  // Sin filtro se ve lo que falta por hacer; lo realizado, al tocar su cuadrito.
  const lista = delDia.filter((x) => (ver ? estadoDe(x, hoy) === ver : !x.hecha));
  const ctx: Contexto = {
    fid, hoy, usuarioId: usuario.id, administrador: firma.administrador, personas: b.personas, clientes: b.clientes, propia: b.propia,
    ...(await fichas(fid, vista === "dia" ? delDia : [])),
  };
  const [cronograma, asignado, feriados] = vista === "dia"
    ? await Promise.all([conUsuario(usuario.id, (tx) => delCronograma(tx, fid, usuario.id, hoy)), loQueAsigne(fid, usuario.id), feriadosDe(fid)])
    : [0, [], new Set<string>()];
  const movidosDelDia = movidos.filter((r) => r.de === dia);

  const paso = (n: number) => vista === "mes" ? `${moverMes(mes, n)}-01` : sumarDias(dia, vista === "semana" ? 7 * n : n);
  const titulo = vista === "mes" ? nombreMes(mes).replace(/^./, (c) => c.toUpperCase())
    : vista === "semana" ? `Del ${verFecha(desde)} al ${verFecha(hasta)}`
      : `${fechaLarga(dia).replace(/^./, (c) => c.toUpperCase())}${dia === hoy ? " · hoy" : ""}`;

  return (
    <Pagina
      migas={[{ texto: "Mi agenda" }]}
      titulo="Mi agenda"
      descripcion="Tus pendientes, tus citas y los pasos y entregas de tus trámites y solicitudes. Lo que no se hace queda como atrasado; lo que está en espera vuelve en la fecha que se le puso."
      acciones={vista === "dia" && dia <= hoy ? <Link className="ui-boton" href={`${ruta}/reporte?dia=${dia}`}>Ver reporte del día</Link> : undefined}
    >
      <Pestanas fid={fid} actual="mia" administrador={firma.administrador} />
      <nav className="ui-filtros" aria-label="Fecha">
        <span className="ui-pastillas">
          {([["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"]] as const).map(([v, n]) => <Link key={v} className="ui-pastilla" aria-current={vista === v} href={enlace(v, dia)}>{n}</Link>)}
        </span>
        <Link className="ui-boton chico" href={enlace(vista, paso(-1))} aria-label="Anterior">←</Link>
        <strong>{titulo}</strong>
        <Link className="ui-boton chico" href={enlace(vista, paso(1))} aria-label="Siguiente">→</Link>
        {dia !== hoy && <Link className="ui-boton chico" href={enlace(vista, hoy)}>Hoy</Link>}
        <SaltoDeDia base={ruta} valor={dia} />
      </nav>

      {vista !== "dia" ? (
        <Calendario celdas={celdas} entradas={todo} reprogramados={movidos} hoy={hoy} maximo={vista === "mes" ? 3 : 20} enlaceDia={(d) => enlace("dia", d)} />
      ) : (
        <div className="ui-pila">
          <details className="ui-panel" open>
            <summary><strong>Anotar pendiente</strong></summary>
            <div className="cuerpo"><NuevoPendiente ctx={ctx} fecha={dia < hoy ? hoy : dia} texto={mensaje?.texto.replace(/\s+/g, " ").slice(0, 200)} empresa={mensaje?.empresa_id ?? undefined} /></div>
          </details>

          <Cifras>
            {(Object.keys(ESTADOS_AGENDA) as EstadoAgenda[]).map((e) => (
              <Cifra key={e} etiqueta={ESTADOS_AGENDA[e]} valor={cuantos(e)} tono={cuantos(e) ? TONO_ESTADO[e] : "neutro"} activa={ver === e}
                href={enlace("dia", dia, ver === e ? {} : { ver: e })} />
            ))}
          </Cifras>

          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {!esLaborable(dia, feriados) && <span className="ui-chip">Día no laborable</span>}
            {cronograma > 0 && dia === hoy && <Link className="ui-chip t-info" href={`/firma/${fid}/tareas?mias=1`}>{cronograma} del cronograma en Tareas del mes</Link>}
          </div>

          {lista.length ? <ListaAgenda entradas={lista} ctx={ctx} conFecha={ver !== null} />
            : <div className="ui-panel"><Vacio icono="check" titulo={ver ? `Nada en «${ESTADOS_AGENDA[ver]}»` : "No hay pendientes"} texto="Lo que se anote para este día sale aquí." /></div>}

          {movidosDelDia.length > 0 && (
            <ul className="sub" style={{ margin: 0, paddingLeft: 18 }}>
              {movidosDelDia.map((r) => <li key={r.id}>{r.titulo}{r.cliente && ` · ${r.cliente}`} · <Link href={enlace("dia", r.a)}>Reprogramado para el {verFecha(r.a)}</Link></li>)}
            </ul>
          )}
          {asignado.length > 0 && (
            <p style={{ margin: 0 }}><Link href={`${ruta}/asignar`}>Lo que asigné y sigue sin hacer: {asignado.length}</Link></p>
          )}
        </div>
      )}
    </Pagina>
  );
}
