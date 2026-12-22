import Link from "next/link";
import { Chip, ListaEstado, Pagina, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { conUsuario } from "@/lib/db";
import { ALCANCES, CATEGORIAS_TAREA, DIAS_SEMANA, listarPlantillas, SECCIONES_TAREA, type Plantilla } from "@/lib/tareas";
import { PestanasTareas } from "../comun";

export const metadata = { title: "Tareas fijas · Empire Tax & Legal" };

const cuando = (p: Plantilla) => p.dia_semana ? `Cada ${DIAS_SEMANA[p.dia_semana]}` : p.dia_desde === p.dia_hasta ? `Cada día ${p.dia_hasta}` : `Del día ${p.dia_desde} al ${p.dia_hasta}`;

// Las tareas que se repiten cada mes (solo administradoras).
export default async function TareasFijas({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid);
  const plantillas = await conUsuario(usuario.id, (tx) => listarPlantillas(tx, fid));
  return (
    <Pagina
      migas={[{ texto: "Firma" }, { texto: "Tareas del mes", href: `/firma/${fid}/tareas` }, { texto: "Configuración" }]}
      titulo="Tareas fijas"
      descripcion="Cada una se repite sola todos los meses hasta que la desactives. Toca una para cambiarla."
      acciones={<Link className="ui-boton primario" href={`/firma/${fid}/tareas/nueva`}>Nueva tarea fija</Link>}
    >
      <PestanasTareas fid={fid} actual="config" administrador />
      {plantillas.length === 0 ? <div className="ui-panel"><Vacio icono="check" titulo="Todavía no hay tareas fijas" /></div> : (
        <ListaEstado>
          {plantillas.map((p) => (
            <li key={p.id} className={p.activa ? "t-ok" : "t-neutro"}>
              <Link className="ui-linea" href={`/firma/${fid}/tareas/nueva?editar=${p.id}`}>
                <span className="hora">{cuando(p)}</span>
                <span className="nombre">{p.titulo}</span>
                <span className="que">{[p.cliente ?? ALCANCES[p.alcance], CATEGORIAS_TAREA[p.categoria], p.seccion === "empire" && SECCIONES_TAREA.empire, p.responsable].filter(Boolean).join(" · ")}</span>
                {!p.activa && <Chip>Desactivada</Chip>}
              </Link>
            </li>
          ))}
        </ListaEstado>
      )}
    </Pagina>
  );
}
