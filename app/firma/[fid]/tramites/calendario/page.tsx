import Link from "next/link";
import { notFound } from "next/navigation";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { equipoDe, clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { calendarioDeTrabajo } from "@/lib/calendario-trabajo";
import { PestanasTramites } from "../pestanas";

export const metadata = { title: "Calendario de trabajo · Empire Tax & Legal" };

const SEMANA = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"];
const DIA_LARGO = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"];
const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const mas = (mes: string, n: number) => { const d = new Date(`${mes}-01T00:00:00Z`); d.setUTCMonth(d.getUTCMonth() + n); return d.toISOString().slice(0, 7); };

// Calendario de trabajo (ajustes del 11-dic, entrega 3): pasos, esperas y entregas de trámites y solicitudes. Cada quien ve lo que tiene
// asignado; quien administra, lo de todo el equipo.
export default async function Calendario({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ mes?: string; persona?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) notFound();
  const hoy = hoyISO();
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : hoy.slice(0, 7);
  const equipo = firma.administrador ? await equipoDe(fid) : [];
  const persona = firma.administrador ? (equipo.find((p) => p.id === sp.persona)?.id ?? null) : usuario.id;
  const ids = (await clientesDeFirma(fid, usuario.id, firma.administrador)).map((c) => c.id);
  const eventos = await calendarioDeTrabajo(fid, ids, persona);
  const atrasados = eventos.filter((e) => e.fecha < hoy);
  const delMes = eventos.filter((e) => e.fecha.startsWith(mes));

  const primero = new Date(`${mes}-01T00:00:00Z`);
  const total = new Date(Date.UTC(primero.getUTCFullYear(), primero.getUTCMonth() + 1, 0)).getUTCDate();
  const huecos = (primero.getUTCDay() + 6) % 7;
  const celdas = [...Array<null>(huecos).fill(null), ...Array.from({ length: total }, (_, i) => `${mes}-${String(i + 1).padStart(2, "0")}`)];
  while (celdas.length % 7) celdas.push(null);
  const enlace = (m: string) => `/firma/${fid}/tramites/calendario?${new URLSearchParams({ mes: m, ...(firma.administrador && persona ? { persona } : {}) })}`;

  return (
    <Pagina
      migas={[{ texto: "Trámites y solicitudes" }, { texto: "Calendario de trabajo" }]}
      titulo="Calendario de trabajo"
      descripcion={firma.administrador ? "Pasos, esperas y entregas de los trámites y solicitudes del equipo." : "Pasos, esperas y entregas de lo que tienes asignado."}
    >
      <PestanasTramites fid={fid} actual="calendario" administrador={firma.administrador} />
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={enlace(mas(mes, -1))}>← Mes anterior</Link>
        <strong>{MESES[primero.getUTCMonth()]} {primero.getUTCFullYear()}</strong>
        <Link className="ui-boton chico" href={enlace(mas(mes, 1))}>Mes siguiente →</Link>
        {mes !== hoy.slice(0, 7) && <Link className="ui-boton chico" href={enlace(hoy.slice(0, 7))}>Este mes</Link>}
        {firma.administrador && (
          <form method="get" className="ui-fila" style={{ marginLeft: "auto", alignItems: "flex-end" }}>
            <input type="hidden" name="mes" value={mes} />
            <label>De quién
              <select name="persona" defaultValue={persona ?? ""}>
                <option value="">Todo el equipo</option>
                {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
              </select>
            </label>
            <button className="ui-boton" type="submit">Ver</button>
          </form>
        )}
      </nav>

      <div className="ui-pila">
        {atrasados.length > 0 && (
          <Panel titulo={`Atrasado`} total={atrasados.length}>
            <ul style={{ margin: 0, paddingLeft: 18 }}>
              {atrasados.map((e) => <li key={e.clave}>{verFecha(e.fecha)} · <Link href={e.enlace}>{e.que}: {e.titulo}</Link> · {e.cliente}{!persona && e.responsable && ` · ${e.responsable}`}</li>)}
            </ul>
          </Panel>
        )}
        <div className="cal-rejilla">
          {SEMANA.map((d) => <div key={d} className="cal-semana">{d}</div>)}
          {celdas.map((f, i) => {
            if (!f) return <div key={i} className="cal-dia fuera vacio" />;
            const ev = delMes.filter((e) => e.fecha === f);
            return (
              <div key={f} className={`cal-dia${f === hoy ? " hoy" : ""}${ev.length ? "" : " vacio"}`}>
                <span className="cal-numero" data-nombre={DIA_LARGO[new Date(`${f}T00:00:00Z`).getUTCDay()]}>{Number(f.slice(8))}</span>
                {ev.map((e) => <Link key={e.clave} href={e.enlace} className="cal-chip cal-recordatorio" title={`${e.que}: ${e.titulo} · ${e.cliente}${e.responsable ? ` · ${e.responsable}` : ""}`}>{e.que}: {e.titulo}<small>{e.cliente}</small></Link>)}
              </div>
            );
          })}
        </div>
        {delMes.length === 0 && <Vacio icono="calendario" titulo="Nada con fecha este mes" texto="Aquí salen los pasos, las esperas y las entregas con fecha." />}
      </div>
    </Pagina>
  );
}
