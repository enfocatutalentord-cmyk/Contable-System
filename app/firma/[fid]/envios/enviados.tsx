import Link from "next/link";
import { Cifra, Cifras, Chip, ListaEstado, Pagina, Vacio } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { RangoFechas } from "@/app/ui/rango-fechas";
import { accesoEmpresa } from "@/lib/acceso";
import { enviadosDe, LIMITE_ENVIADOS, type Enviado, type FiltrosEnviados } from "@/lib/bandeja";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";
import { hoyISO, verFecha } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { Deshacer } from "./deshacer";

const fecha = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

// La pestaña «Enviados»: el comprobante de cada envío (día, hora, quién, medio, destino y lo que dijo). Los inactivos también salen.
export async function Enviados({ fid, usuarioId, administrador, sp }: {
  fid: string; usuarioId: string; administrador: boolean; sp: { cliente?: string; medio?: string; desde?: string; hasta?: string; solo?: string; quien?: string };
}) {
  const filtros: FiltrosEnviados = { desde: fecha(sp.desde), hasta: fecha(sp.hasta), medio: "" };
  // Los cuadritos filtran sobre lo ya traído: por medio o solo lo que no salió.
  const medio = sp.medio === "correo" || sp.medio === "whatsapp" ? sp.medio : "";
  const fallidos = sp.solo === "no_salio";
  const buscar = (sp.cliente ?? "").trim().slice(0, 80);
  const todos: Enviado[] = [];
  for (const c of await clientesDeFirma(fid, usuarioId, administrador)) {
    if (!puede((await accesoEmpresa(c.id)).permisos, "exportar")) continue;
    todos.push(...await conEmpresa(c.id, (tx) => enviadosDe(tx, c.id, filtros)));
  }
  const quien = (sp.quien ?? "").slice(0, 120);
  const personas = [...new Set(todos.map((e) => e.quien))].sort((a, b) => a.localeCompare(b));
  const delCliente = todos.filter((e) => (!buscar || plano(e.cliente).includes(plano(buscar))) && (!quien || e.quien === quien)).sort((a, b) => b.orden.localeCompare(a.orden));
  const lista = delCliente.filter((e) => (!medio || e.medio === medio) && (!fallidos || !e.salio));
  const visibles = lista.slice(0, LIMITE_ENVIADOS);
  const base = `/firma/${fid}/envios`;
  const filtrando = buscar || quien || filtros.desde || filtros.hasta || medio || fallidos;
  const hoy = hoyISO();
  const enlace = (extra: Record<string, string>) => `${base}?${new URLSearchParams({ vista: "enviados", ...(buscar ? { cliente: buscar } : {}), ...(quien ? { quien } : {}),
    ...(filtros.desde ? { desde: filtros.desde } : {}), ...(filtros.hasta ? { hasta: filtros.hasta } : {}), ...extra })}`;
  const cuantos = (m: "correo" | "whatsapp") => delCliente.filter((e) => e.medio === m).length;
  const sinSalir = delCliente.filter((e) => !e.salio).length;

  return (
    <Pagina
      migas={[{ texto: "Firma", href: `/firma/${fid}` }, { texto: "Bandeja de envíos" }]}
      titulo="Bandeja de envíos"
      descripcion="Todo lo que se le ha mandado a un cliente por WhatsApp o correo. Toca una línea para ver el comprobante: día, hora, quién lo envió, a dónde y qué decía."
    >
      <nav className="ui-pastillas" aria-label="Bandeja" style={{ marginBottom: 12 }}>
        <Link className="ui-pastilla" href={base}>Pendientes de envío</Link>
        <Link className="ui-pastilla" href={`${base}?vista=enviados`} aria-current="true">Enviados</Link>
      </nav>

      <Cifras>
        <Cifra etiqueta="Todos" valor={delCliente.length} href={enlace({})} activa={!medio && !fallidos} />
        <Cifra etiqueta="WhatsApp" valor={cuantos("whatsapp")} tono="ok" href={enlace({ medio: "whatsapp" })} activa={medio === "whatsapp"} />
        <Cifra etiqueta="Correo" valor={cuantos("correo")} tono="ok" href={enlace({ medio: "correo" })} activa={medio === "correo"} />
        <Cifra etiqueta="No salieron" valor={sinSalir} tono={sinSalir ? "peligro" : "neutro"} href={enlace({ solo: "no_salio" })} activa={fallidos} />
      </Cifras>

      <form className="ui-filtros" style={{ alignItems: "flex-end" }}>
        <input type="hidden" name="vista" value="enviados" />
        {medio && <input type="hidden" name="medio" value={medio} />}
        <label>Cliente<input name="cliente" defaultValue={buscar} placeholder="Nombre" /></label>
        <label>Quién envió<select name="quien" defaultValue={quien}><option value="">Todos</option>{personas.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
        <RangoFechas desde={filtros.desde} hasta={filtros.hasta} />
        <button className="ui-boton">Ver</button>
        {filtrando && <Link href={`${base}?vista=enviados`}>Quitar filtros</Link>}
      </form>

      {visibles.length === 0 ? (
        <Vacio icono="check" titulo="No hay envíos" texto={filtrando ? "Con esos filtros no aparece ninguno." : "Lo que se mande a un cliente quedará aquí."} />
      ) : (
        <ListaEstado>
          {visibles.map((e) => (
            <FichaLateral key={`${e.medio}-${e.id}`} tono={e.deshecho ? "neutro" : e.salio ? "ok" : "peligro"} titulo={e.que}
              linea={<>
                <span className="nombre">{e.cliente}</span><span className="que">{e.que}</span>
                {!e.salio && <Chip tono="peligro">No salió</Chip>}
                {e.deshecho && <Chip>Deshecho</Chip>}
                <span className="fin">{e.medio === "correo" ? "Correo" : "WhatsApp"} · {verFecha(e.fecha)}</span>
              </>}>
              <dl className="ui-datos">
                <dt>Cliente</dt><dd>{e.cliente}</dd>
                <dt>Estado</dt><dd>{e.deshecho ? `Deshecho por ${e.deshecho}` : e.salio ? "Enviado" : `No salió${e.error ? `: ${e.error}` : ""}`}</dd>
                <dt>Medio</dt><dd>{e.medio === "correo" ? "Correo" : "WhatsApp"}</dd>
                <dt>Para</dt><dd>{e.destino || "sin dato"}</dd>
                <dt>Día y hora</dt><dd>{verFecha(e.fecha)} · {e.hora}</dd>
                <dt>Quién</dt><dd>{e.quien}</dd>
              </dl>
              <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{e.texto}</p>
              {/* Solo lo de hoy por WhatsApp se puede deshacer: un correo ya salió. */}
              {!e.deshecho && e.medio === "whatsapp" && e.fecha === hoy && (e.por === usuarioId || administrador) && <div className="ui-fila"><Deshacer empresaId={e.empresa_id} mensajeId={e.id} /></div>}
            </FichaLateral>
          ))}
        </ListaEstado>
      )}
      {lista.length > visibles.length && <p className="sub">Se muestran los {visibles.length} más recientes. Usa las fechas para ver los anteriores.</p>}
    </Pagina>
  );
}
