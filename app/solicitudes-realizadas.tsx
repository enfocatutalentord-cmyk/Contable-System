import Link from "next/link";
import { Formulario } from "@/app/formulario";
import { SaltoDeDia } from "@/app/salto-de-dia";
import { Panel, Vacio } from "@/app/ui/componentes";
import { entregaRealizadaAccion } from "@/app/firma/novedades-acciones";
import { hoyISO, verFecha } from "@/lib/montos";

// Solicitudes realizadas (correcciones del 12-dic, punto 1): las del mes en curso quedan a la vista; las de antes se buscan por su día.
export function periodoRealizadas(dia: string | undefined) {
  const hoy = hoyISO();
  const uno = /^\d{4}-\d{2}-\d{2}$/.test(dia ?? "") && !Number.isNaN(Date.parse(`${dia}T00:00:00Z`)) ? dia! : null;
  return { dia: uno, desde: uno ?? `${hoy.slice(0, 7)}-01`, hasta: uno ?? hoy };
}

export type Realizada = { id: string; empresaId: string; cliente?: string; titulo: string; entregada: string; edita: boolean; pdf: boolean };

export function SolicitudesRealizadas({ lista, dia, base }: { lista: Realizada[]; dia: string | null; base: string }) {
  const hoy = hoyISO();
  return (
    <Panel id="realizadas" titulo={`${dia ? `Realizadas el ${verFecha(dia)}` : "Realizadas este mes"}`} total={lista.length} abierto={!!dia}>
      <div className="ui-filtros">
        <SaltoDeDia base={base} valor={dia ?? hoy} etiqueta="Ver las de otro día" />
        {dia && <Link className="ui-boton chico" href={base}>Volver a las de este mes</Link>}
      </div>
      <p className="sub">Para cambiar algo más o volver a trabajarla, ábrela y ponla otra vez «En proceso».</p>
      {lista.length === 0 ? <Vacio icono="check" titulo={dia ? "Ninguna ese día" : "Todavía ninguna este mes"} /> : (
        <div className="ui-tabla">
          <table>
            <thead><tr>{lista[0].cliente !== undefined && <th>Cliente</th>}<th>Solicitud</th><th>Entregada el</th><th /></tr></thead>
            <tbody>
              {lista.map((r) => (
                <tr key={r.id}>
                  {r.cliente !== undefined && <td><Link href={`/e/${r.empresaId}/solicitudes`}>{r.cliente}</Link></td>}
                  <td><Link href={`/e/${r.empresaId}/solicitudes/${r.id}`}>{r.titulo}</Link></td>
                  <td>{verFecha(r.entregada)}</td>
                  <td className="num">
                    {r.pdf && <a className="ui-boton chico" href={`/e/${r.empresaId}/solicitudes/${r.id}/pdf`}>PDF</a>}
                    {r.edita && (
                      <details>
                        <summary>Cambiar la fecha</summary>
                        <Formulario key={r.entregada} accion={entregaRealizadaAccion.bind(null, r.empresaId, r.id)} boton="Guardar" className="fila boton-chico">
                          <label>Se entregó el<input type="date" name="fecha" required max={hoy} defaultValue={r.entregada} /></label>
                        </Formulario>
                      </details>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}
