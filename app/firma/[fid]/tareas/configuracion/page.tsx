import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { Chip, ListaEstado, Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoFirma } from "@/lib/acceso";
import { conUsuario, db } from "@/lib/db";
import { ALCANCES, CATEGORIAS_TAREA, DIAS_SEMANA, listarPlantillas, SECCIONES_TAREA, type Plantilla } from "@/lib/tareas";
import { guardarAutomaticos } from "../../../automaticos-acciones";
import { PestanasTareas } from "../comun";

export const metadata = { title: "Tareas fijas · Empire Tax & Legal" };

const cuando = (p: Plantilla) => p.dia_semana ? `Cada ${DIAS_SEMANA[p.dia_semana]}` : p.dia_desde === p.dia_hasta ? `Cada día ${p.dia_hasta}` : `Del día ${p.dia_desde} al ${p.dia_hasta}`;

// Las tareas que se repiten cada mes (solo administradoras).
export default async function TareasFijas({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const { usuario } = await accesoFirma(fid);
  const plantillas = await conUsuario(usuario.id, (tx) => listarPlantillas(tx, fid));
  const [auto] = await db()<{ impuestos: boolean; recordar: boolean }[]>`
    SELECT impuestos_por_iguala AS impuestos, recordar_pendientes AS recordar FROM firmas WHERE id = ${fid}`;
  return (
    <Pagina
      migas={[{ texto: "Firma" }, { texto: "Tareas del mes", href: `/firma/${fid}/tareas` }, { texto: "Configuración" }]}
      titulo="Tareas fijas"
      descripcion="Cada una se repite sola todos los meses hasta que la desactives. Toca una para cambiarla."
      acciones={<Link className="ui-boton primario" href={`/firma/${fid}/tareas/nueva`}>Nueva tarea fija</Link>}
    >
      <PestanasTareas fid={fid} actual="config" administrador />
      <Panel titulo="Automático">
        <Formulario accion={guardarAutomaticos.bind(null, fid)} boton="Guardar">
          <label className="casilla">
            <input type="checkbox" style={{ width: "auto", flex: "none" }} name="impuestos" defaultChecked={auto.impuestos} />
            <span>Crear solas las tareas de impuestos de cada cliente fijo, según lo que incluye su iguala (606, 607 y 608, IT-1, IR-17, IR-3, TSS y declaración anual de sociedades). Se marcan hechas al presentar.</span>
          </label>
          <label className="casilla">
            <input type="checkbox" style={{ width: "auto", flex: "none" }} name="recordar" defaultChecked={auto.recordar} />
            <span>Enviar solos los recordatorios por correo al cliente: lo que se le pidió y no ha mandado (cada 3 días laborables, hasta 3 veces) y las facturas del mes a los fijos con 606 que no han enviado nada (una vez, entre el 10 y el 15).</span>
          </label>
        </Formulario>
      </Panel>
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
