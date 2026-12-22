import Link from "next/link";
import { notFound } from "next/navigation";
import { Chip, Pagina, Vacio } from "@/app/ui/componentes";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { accesoEmpresa, soloCliente } from "@/lib/acceso";
import { actividadDelCliente, FILTROS_ACTIVIDAD } from "@/lib/actividad-cliente";
import { conEmpresa } from "@/lib/db";
import { hoyISO, verFecha } from "@/lib/montos";
import { puedeVer } from "@/lib/pestanas";

export const metadata = { title: "Actividad del cliente · Empire Tax & Legal" };

const esDia = (s: string | undefined) => !!s && /^\d{4}-\d{2}-\d{2}$/.test(s);

// El expediente y la bitácora unidos en una línea de tiempo (rediseño, entrega 9).
export default async function Actividad({ params, searchParams }: {
  params: Promise<{ id: string }>; searchParams: Promise<{ desde?: string; hasta?: string; ver?: string }>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const { usuario, empresa, pestanas } = await accesoEmpresa(id);
  if (await soloCliente(empresa.firma_id, usuario.id)) notFound();
  const hoy = hoyISO();
  const desde = esDia(sp.desde) ? sp.desde! : `${hoy.slice(0, 4)}-01-01`;
  const hasta = esDia(sp.hasta) ? sp.hasta! : hoy;
  const ver = FILTROS_ACTIVIDAD.find(([k]) => k === sp.ver)?.[0] ?? "";
  const todo = await conEmpresa(id, (tx) => actividadDelCliente(tx, { desde, hasta, conDocumentos: puedeVer(pestanas, "/expediente") }));
  const lista = todo.filter((a) => !ver || a.grupo === ver);
  const ruta = `/e/${id}/bitacora/actividad`;
  const enlace = (k: string) => `${ruta}?${new URLSearchParams({ desde, hasta, ...(k ? { ver: k } : {}) })}`;

  return (
    <Pagina migas={[{ texto: "Clientes" }, { texto: "Actividad" }]} titulo="Actividad del cliente"
      acciones={<Link className="ui-boton primario" href={`/e/${id}/bitacora`}>Anotar en la bitácora</Link>}>
      <nav className="ui-pastillas" aria-label="Clase de actividad" style={{ marginBottom: 12 }}>
        <Link className="ui-pastilla" href={enlace("")} aria-current={!ver ? "true" : undefined}>Todo ({todo.length})</Link>
        {FILTROS_ACTIVIDAD.map(([k, t]) => {
          const n = todo.filter((a) => a.grupo === k).length;
          return n > 0 || ver === k ? <Link key={k} className="ui-pastilla" href={enlace(k)} aria-current={ver === k ? "true" : undefined}>{t} ({n})</Link> : null;
        })}
      </nav>
      <form className="ui-filtros" aria-label="Fechas">
        {ver && <input type="hidden" name="ver" value={ver} />}
        <RangoFechas desde={desde} hasta={hasta} />
        <button className="ui-boton">Ver</button>
      </form>
      {lista.length === 0 ? <div className="ui-panel"><Vacio icono="documento" titulo="Nada en esas fechas" /></div> : (
        <ul className="ui-panel" style={{ listStyle: "none", margin: 0, padding: "4px 16px" }}>
          {lista.map((a) => (
            <li key={a.clave} style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "baseline", padding: "8px 0", borderBottom: "1px solid var(--borde)" }}>
              <span className="sub" style={{ margin: 0, minWidth: 80 }}>{verFecha(a.fecha)}</span>
              <Chip>{FILTROS_ACTIVIDAD.find(([k]) => k === a.grupo)?.[1] ?? "Otras"}</Chip>
              <span style={{ flex: "1 1 240px" }}>{a.enlace ? <a href={a.enlace} target="_blank" rel="noreferrer">{a.que}</a> : a.que}</span>
              {a.quien && <span className="sub" style={{ margin: 0 }}>{a.quien}</span>}
            </li>
          ))}
        </ul>
      )}
    </Pagina>
  );
}
