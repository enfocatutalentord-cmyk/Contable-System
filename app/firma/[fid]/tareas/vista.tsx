import Link from "next/link";
import { Cifra, Cifras, ListaEstado, Pagina, Vacio, type Tono } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { accesoFirma } from "@/lib/acceso";
import { adjuntosDe } from "@/lib/adjuntos-agenda";
import { moverMes, nombreMes } from "@/lib/bitacora";
import { conUsuario } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { historialDe } from "@/lib/mi-agenda";
import { hoyISO } from "@/lib/montos";
import { generarTareasDeImpuestos } from "@/lib/impuestos-por-iguala";
import { CATEGORIAS_TAREA, CUADROS_TAREA, enCuadro, generarTareas, tareasDelMes, veTarea, type CuadroTarea, type SeccionTarea, type TareaFija } from "@/lib/tareas";
import { PestanasTareas } from "./comun";
import { FichaTareaFija, vence } from "./ficha";

export type FiltrosTareas = { mes?: string; ver?: string; persona?: string; cliente?: string; tipo?: string; estado?: string };

const TONO_CUADRO: Record<CuadroTarea, Tono> = { atrasadas: "peligro", hoy: "aviso", semana: "aviso", proceso: "info", hechas: "ok", nadie: "aviso" };
const ESTADOS: Record<string, string> = { pendiente: "Pendiente", en_proceso: "En proceso", en_espera: "En espera", hecha: "Hecha" };
const tonoDe = (t: TareaFija, hoy: string): Tono => (t.estado === "hecha" ? "ok" : t.estado === "en_proceso" ? "info" : t.hasta < hoy ? "peligro" : t.desde <= hoy ? "aviso" : "neutro");

// Tareas del mes (rediseño, entrega 8): solo las fijas de cada mes. Al entrar, los cuadros, el avance y los filtros; la lista sale al tocar
// un cuadro o al filtrar, y cada tarea se trabaja en su ficha. En la Firma, el trabajo a los clientes; en Contabilidad, las de cobro.
export async function VistaTareas({ fid, sp, seccion }: { fid: string; sp: FiltrosTareas; seccion: SeccionTarea }) {
  const { firma, usuario } = await accesoFirma(fid, false);
  const ruta = seccion === "firma" ? `/firma/${fid}/tareas` : `/firma/${fid}/empire/tareas`;
  const hoy = hoyISO();
  const actual = hoy.slice(0, 7);
  const mes = /^\d{4}-(0[1-9]|1[0-2])$/.test(sp.mes ?? "") ? sp.mes! : actual;
  const equipo = await equipoDe(fid);
  if (seccion === "firma" && mes === actual) await generarTareasDeImpuestos(fid, hoy);
  const tareas = await conUsuario(usuario.id, async (tx) => {
    if (mes >= actual) await generarTareas(tx, fid, mes);
    return tareasDelMes(tx, fid, mes, seccion, mes === actual);
  });

  const persona = firma.administrador && equipo.some((p) => p.id === sp.persona) ? sp.persona! : "";
  const clientes = [...new Map(tareas.filter((t) => t.empresa_id).map((t) => [t.empresa_id!, t.cliente!]))].sort((a, b) => a[1].localeCompare(b[1]));
  const cliente = clientes.some(([id]) => id === sp.cliente) ? sp.cliente! : "";
  const tipo = sp.tipo && sp.tipo in CATEGORIAS_TAREA ? sp.tipo : "";
  const estado = sp.estado && sp.estado in ESTADOS ? sp.estado : "";
  const ver = sp.ver && sp.ver in CUADROS_TAREA ? (sp.ver as CuadroTarea) : null;
  const visibles = tareas.filter((t) => veTarea(t, usuario.id, firma.administrador) && (!persona || t.responsable_id === persona)
    && (!cliente || t.empresa_id === cliente) && (!tipo || t.categoria === tipo) && (!estado || t.estado === estado));
  const delMes = visibles.filter((t) => t.desde.startsWith(mes));
  const hechas = delMes.filter((t) => t.estado === "hecha").length;
  const hayLista = !!(ver || persona || cliente || tipo || estado);
  const lista = hayLista ? visibles.filter((t) => (ver ? enCuadro(t, ver, hoy) : true)) : [];

  const ids = lista.map((t) => t.id);
  const [archivos, historial, deLaFija] = await Promise.all([
    adjuntosDe(fid, ids), historialDe(fid, ids), adjuntosDe(fid, [...new Set(lista.flatMap((t) => t.plantilla_id ?? []))]),
  ]);

  const filtros = { ...(persona ? { persona } : {}), ...(cliente ? { cliente } : {}), ...(tipo ? { tipo } : {}), ...(estado ? { estado } : {}) };
  const enlace = (m: string, extra: Record<string, string> = {}) => `${ruta}?${new URLSearchParams({ mes: m, ...filtros, ...extra })}`;
  const titulo = seccion === "firma" ? "Tareas del mes" : "Tareas de cobro";

  return (
    <Pagina
      migas={[{ texto: seccion === "firma" ? "Firma" : "Contabilidad" }, { texto: titulo }]}
      titulo={titulo}
      descripcion={seccion === "firma"
        ? "Las tareas fijas que se repiten cada mes: igualas, facturas del mes e impuestos. Lo del día a día va en la agenda. Las de un cliente, al marcarlas hechas, quedan en su bitácora y en su reporte."
        : "Las tareas fijas de igualas y cobros de Empire. Cada una le cae a su responsable."}
      acciones={firma.administrador ? <Link className="ui-boton primario" href={`/firma/${fid}/tareas/nueva`}>Nueva tarea fija</Link> : undefined}
    >
      {seccion === "firma" && <PestanasTareas fid={fid} actual="mes" administrador={firma.administrador} />}
      <nav className="ui-filtros" aria-label="Mes">
        <Link className="ui-boton chico" href={enlace(moverMes(mes, -1))}>← {nombreMes(moverMes(mes, -1))}</Link>
        <strong style={{ textTransform: "capitalize" }}>{nombreMes(mes)}</strong>
        <Link className="ui-boton chico" href={enlace(moverMes(mes, 1))}>{nombreMes(moverMes(mes, 1))} →</Link>
      </nav>

      <div className="ui-avance">
        <label htmlFor="avance">{hechas} de {delMes.length} tareas hechas</label>
        <progress id="avance" max={delMes.length || 1} value={hechas} />
      </div>

      <Cifras>
        {(Object.keys(CUADROS_TAREA) as CuadroTarea[]).map((c) => {
          const n = visibles.filter((t) => enCuadro(t, c, hoy)).length;
          return <Cifra key={c} etiqueta={CUADROS_TAREA[c]} valor={n} tono={n ? TONO_CUADRO[c] : "neutro"} activa={ver === c} href={enlace(mes, ver === c ? {} : { ver: c })} />;
        })}
      </Cifras>

      <form method="get" className="ui-filtros" aria-label="Filtros">
        <input type="hidden" name="mes" value={mes} />
        {ver && <input type="hidden" name="ver" value={ver} />}
        {firma.administrador && (
          <label>Persona
            <select name="persona" defaultValue={persona}>
              <option value="">Todo el equipo</option>
              {equipo.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
          </label>
        )}
        <label>Cliente
          <select name="cliente" defaultValue={cliente}>
            <option value="">Todos</option>
            {clientes.map(([id, n]) => <option key={id} value={id}>{n}</option>)}
          </select>
        </label>
        <label>Tipo de tarea
          <select name="tipo" defaultValue={tipo}>
            <option value="">Todos</option>
            {Object.entries(CATEGORIAS_TAREA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <label>Estado
          <select name="estado" defaultValue={estado}>
            <option value="">Todos</option>
            {Object.entries(ESTADOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </label>
        <button className="ui-boton" type="submit">Filtrar</button>
        {hayLista && <Link className="ui-boton chico" href={`${ruta}?mes=${mes}`}>Quitar filtros</Link>}
      </form>

      {!hayLista ? (
        <div className="ui-panel"><Vacio icono="check" titulo="Toca un cuadro para ver sus tareas" texto="O usa los filtros de arriba." /></div>
      ) : lista.length === 0 ? (
        <div className="ui-panel"><Vacio icono="check" titulo="No hay tareas aquí" /></div>
      ) : (
        <ListaEstado>
          {lista.map((t) => (
            <FichaLateral key={t.id} tono={tonoDe(t, hoy)} titulo={t.titulo}
              linea={<>
                <span className="hora">{vence(t)}</span>
                <span className="nombre">{t.titulo}</span>
                <span className="que">{t.cliente ?? "La firma"}</span>
                <span className="fin">{t.responsable_id === usuario.id ? "Tú" : t.responsable ?? "Sin responsable"}</span>
              </>}>
              <FichaTareaFija fid={fid} t={t} hoy={hoy} usuarioId={usuario.id} administrador={firma.administrador}
                archivos={archivos.get(t.id) ?? []} deLaFija={deLaFija.get(t.plantilla_id ?? "") ?? []} sucesos={historial.get(t.id) ?? []} />
            </FichaLateral>
          ))}
        </ListaEstado>
      )}
    </Pagina>
  );
}
