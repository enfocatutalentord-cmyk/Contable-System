import { Formulario } from "@/app/formulario";
import { Panel, Vacio } from "@/app/ui/componentes";
import { conEmpresa, db } from "@/lib/db";
import { equipoDe } from "@/lib/firma";
import { verMonto } from "@/lib/montos";
import { horasEnCampo } from "@/lib/rentabilidad";
import { guardarAjustesRentabilidad, guardarSueldos, guardarTiempos } from "../../rentabilidad-acciones";

// «Tiempos y costos»: lo que la administradora fija una vez para que Rentabilidad se calcule sola.
export async function Configurar({ fid, propiaId }: { fid: string; propiaId: string | null }) {
  const [[firma], tareas, equipo, servicios] = await Promise.all([
    db()<{ costo_hora: string | null; margen_minimo: number }[]>`SELECT costo_hora::text, margen_minimo FROM firmas WHERE id = ${fid}`,
    db()<{ id: string; titulo: string; minutos: number | null }[]>`
      SELECT id, titulo, minutos_estandar AS minutos FROM plantillas_tarea WHERE firma_id = ${fid} AND activa AND alcance <> 'firma' ORDER BY orden, titulo`,
    equipoDe(fid).then(async (personas) => {
      const sueldos = new Map((await db()<{ usuario_id: string; sueldo: string | null }[]>`
        SELECT usuario_id, sueldo_mensual::text AS sueldo FROM miembros_firma WHERE firma_id = ${fid}`).map((x) => [x.usuario_id, x.sueldo]));
      return personas.map((x) => ({ ...x, sueldo: sueldos.get(x.id) ?? null }));
    }),
    propiaId ? conEmpresa(propiaId, (tx) => tx<{ id: string; nombre: string; minutos: number | null }[]>`
      SELECT id, nombre, minutos_estandar AS minutos FROM servicios WHERE activo AND NOT pago_sistema AND NOT cargo_activacion ORDER BY grupo NULLS LAST, codigo NULLS LAST, nombre`) : Promise.resolve([]),
  ]);
  const campos = (prefijo: string, lista: { id: string; nombre: string; minutos: number | null }[]) => (
    <div className="ui-tabla completo">
      <table>
        <tbody>
          {lista.map((x) => (
            <tr key={x.id}>
              <td>{x.nombre}</td>
              <td className="num"><input name={`${prefijo}_${x.id}`} aria-label={`Horas de ${x.nombre}`} inputMode="decimal" defaultValue={horasEnCampo(x.minutos)} placeholder="horas" style={{ width: 90, textAlign: "right" }} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
  return (
    <div className="ui-pila">
      <p className="ui-nota">Escribe el tiempo en horas: 2, 1.5 o 1:30. Si en una solicitud o trámite se anota el tiempo real, se usa ese en vez del estándar.</p>
      <Panel titulo="Tiempo estándar de las tareas fijas" total={`${tareas.filter((t) => t.minutos).length} de ${tareas.length}`}>
        {tareas.length === 0 ? <Vacio icono="documento" titulo="No hay tareas fijas de clientes" /> : (
          <Formulario accion={guardarTiempos.bind(null, fid)} boton="Guardar los tiempos" className="ui-form-grilla">
            {campos("t", tareas.map((t) => ({ id: t.id, nombre: t.titulo, minutos: t.minutos })))}
          </Formulario>
        )}
      </Panel>
      <Panel titulo="Tiempo estándar de los servicios" total={`${servicios.filter((s) => s.minutos).length} de ${servicios.length}`}>
        {servicios.length === 0 ? <Vacio icono="documento" titulo="El catálogo de servicios está vacío" /> : (
          <Formulario accion={guardarTiempos.bind(null, fid)} boton="Guardar los tiempos" className="ui-form-grilla">
            {campos("s", servicios)}
          </Formulario>
        )}
      </Panel>
      <Panel titulo="Sueldo asignado a cada persona">
        <p className="sub">Sirve para que la hora de cada quien cueste distinto. No cambia el total de gastos, que sale del Presupuesto. Sin sueldos, todas las horas cuestan igual.</p>
        <Formulario accion={guardarSueldos.bind(null, fid)} boton="Guardar los sueldos" className="ui-form-grilla">
          {equipo.map((x) => <label key={x.id}>{x.nombre}<input name={`p_${x.id}`} inputMode="decimal" defaultValue={x.sueldo ? verMonto(x.sueldo) : ""} placeholder="RD$ al mes" /></label>)}
        </Formulario>
      </Panel>
      <Panel titulo="Ajustes">
        <Formulario accion={guardarAjustesRentabilidad.bind(null, fid)} boton="Guardar" className="ui-form-grilla">
          <label>Marcar en rojo si el margen es menor de (%)<input name="margen" inputMode="numeric" defaultValue={firma.margen_minimo} required /></label>
          <label>Costo fijo por hora (opcional)<input name="costo_hora" inputMode="decimal" defaultValue={firma.costo_hora ? verMonto(firma.costo_hora) : ""} placeholder="Vacío: sale de los gastos" /></label>
        </Formulario>
      </Panel>
    </div>
  );
}
