import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { horarioDe } from "@/lib/mi-agenda";
import { verFecha } from "@/lib/montos";
import { agregarNoDisponibleAccion, guardarHorarioAccion, quitarNoDisponibleAccion } from "../../../horario-citas-acciones";
import { Pestanas } from "../comun";
import { base } from "../datos";

export const metadata = { title: "Horario de citas · Empire Tax & Legal" };

const DIAS = [[1, "Lunes"], [2, "Martes"], [3, "Miércoles"], [4, "Jueves"], [5, "Viernes"], [6, "Sábado"], [0, "Domingo"]] as const;

export default async function HorarioCitas({ params }: { params: Promise<{ fid: string }> }) {
  const { fid } = await params;
  const b = await base(fid, true);
  const h = await horarioDe(fid);
  return (
    <Pagina
      migas={[{ texto: "Mi agenda", href: `/firma/${fid}/mi-agenda` }, { texto: "Horario de citas" }]}
      titulo="Horario de citas"
      descripcion="Solo se pueden agendar citas dentro de este horario y sin chocar con otra. Los pendientes normales no ocupan el horario."
    >
      <Pestanas fid={fid} actual="horario" administrador />
      <div className="ui-pila">
        <Panel titulo="Horario por día">
          <Formulario key={JSON.stringify(h.dias) + h.persona?.id} accion={guardarHorarioAccion.bind(null, fid)} boton="Guardar el horario">
            <label>De quién es el horario
              <select name="persona" defaultValue={h.persona?.id ?? b.usuario.id}>{b.personas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
            </label>
            {DIAS.map(([n, nombre]) => (
              <div key={n} className="ui-horario">
                <strong>{nombre}</strong>
                <label>Desde<input type="time" name={`desde${n}`} defaultValue={h.dias[n]?.desde} /></label>
                <label>Hasta<input type="time" name={`hasta${n}`} defaultValue={h.dias[n]?.hasta} /></label>
              </div>
            ))}
            <p className="sub" style={{ margin: 0 }}>Un día sin horas no admite citas.</p>
          </Formulario>
        </Panel>
        <Panel titulo="Días no disponibles">
          {h.bloqueos.map((x) => (
            <div key={x.id} className="fila" style={{ alignItems: "center" }}>
              <span>{verFecha(x.desde)}{x.hasta !== x.desde && ` al ${verFecha(x.hasta)}`}{x.motivo && ` · ${x.motivo}`}</span>
              <Formulario accion={quitarNoDisponibleAccion.bind(null, fid, x.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario>
            </div>
          ))}
          <Formulario accion={agregarNoDisponibleAccion.bind(null, fid)} boton="Agregar" className="fila">
            <label>Desde<input type="date" name="desde" required /></label>
            <label>Hasta<input type="date" name="hasta" /></label>
            <label style={{ flex: "1 1 220px" }}>Motivo<input name="motivo" maxLength={200} placeholder="Vacaciones, feriado…" /></label>
          </Formulario>
        </Panel>
      </div>
    </Pagina>
  );
}
