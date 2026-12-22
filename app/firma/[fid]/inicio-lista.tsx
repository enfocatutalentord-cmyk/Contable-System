import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { AbrirEnPanel } from "@/app/panel-formulario";
import { Chip, ListaEstado, type Tono } from "@/app/ui/componentes";
import { FichaLateral } from "@/app/ui/ficha-lateral";
import { diasDeAtraso, estadoItem, type Item } from "@/lib/inicio-tarjetas";
import type { Entrada } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { terminarPendiente } from "../pendientes-hechos-acciones";
import { enProcesoAccion, marcarTareaAccion } from "../tareas-acciones";
import { FichaCita, FichaTarea, type Contexto } from "./mi-agenda/comun";

const TONOS: Record<ReturnType<typeof estadoItem>, Tono> = { vencido: "peligro", hoy: "aviso", espera: "espera", proximo: "neutro" };

// Cada pendiente en una línea: cliente, qué hay que hacer, responsable, fecha y días de atraso. Al tocarla se abre su ficha, y desde ahí
// se trabaja sin ir al módulo.
export function ListaPendientes({ items, abiertas, ctx }: { items: Item[]; abiertas: Map<string, Entrada>; ctx: Contexto }) {
  const { fid, hoy } = ctx;
  return (
    <ListaEstado>
      {items.map((x) => {
        const estado = estadoItem(x, hoy), dias = diasDeAtraso(x.fecha, hoy), tono = TONOS[estado];
        const linea = (
          <>
            <span className="nombre">{x.cliente}</span>
            <span className="que">{x.texto}{x.responsable ? ` · ${x.responsable}` : ""}</span>
            {estado === "vencido" && <Chip tono="peligro">{dias === 1 ? "1 día de atraso" : `${dias} días de atraso`}</Chip>}
            {estado === "hoy" && <Chip tono="aviso">Para hoy</Chip>}
            {estado === "espera" && <Chip tono="espera">En espera</Chip>}
            <span className="fin">{x.fecha ? verFecha(x.fecha) : "Sin fecha"}</span>
          </>
        );
        const entrada = x.fuente === "agenda" ? abiertas.get(x.ref) : undefined;
        if (entrada && entrada.clase !== "trabajo") {
          return (
            <FichaLateral key={x.id} tono={tono} titulo={entrada.titulo} linea={linea}>
              {entrada.clase === "cita" ? <FichaCita x={entrada} ctx={ctx} /> : <FichaTarea x={entrada} ctx={ctx} />}
            </FichaLateral>
          );
        }
        if (x.fuente === "cronograma") {
          return (
            <FichaLateral key={x.id} tono={tono} titulo={x.texto} linea={linea}>
              <p className="sub" style={{ margin: 0 }}>Tarea del mes · {x.cliente}{x.responsable ? ` · ${x.responsable}` : " · sin responsable"}</p>
              <Formulario accion={marcarTareaAccion.bind(null, fid, x.ref, true)} boton="Marcar hecha" className="fila"><span /></Formulario>
              <Formulario accion={enProcesoAccion.bind(null, fid, x.ref, true)} boton="Marcar en proceso" className="fila boton-chico"><span /></Formulario>
              <p style={{ margin: 0 }}><Link href={`/firma/${fid}/tareas`}>Abrir Tareas del mes</Link></p>
            </FichaLateral>
          );
        }
        return (
          <li key={x.id} className={`t-${tono}`}>
            <AbrirEnPanel className="ui-linea" href={x.enlace!} titulo={x.cliente}
              extra={x.fuente === "aviso" ? (
                <details>
                  <summary>Marcar terminado (se hizo fuera del sistema)</summary>
                  <Formulario accion={terminarPendiente.bind(null, fid, x.ref)} boton="Terminar" className="fila">
                    <label>Qué se hizo<input name="comentario" required maxLength={500} /></label>
                    <label>Foto o PDF (opcional)<input type="file" name="foto" accept="image/*,application/pdf" /></label>
                  </Formulario>
                </details>
              ) : undefined}>
              {linea}
            </AbrirEnPanel>
          </li>
        );
      })}
    </ListaEstado>
  );
}
