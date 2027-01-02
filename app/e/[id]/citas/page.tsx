import { redirect } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel, Vacio } from "@/app/ui/componentes";
import { accesoEmpresa } from "@/lib/acceso";
import { fechaLarga, verHora } from "@/lib/agenda";
import { conEmpresa } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { DURACION_CITA, espaciosLibres, misCitas, MODALIDADES_CLIENTE } from "@/lib/portal-cliente";
import { cancelarMiCitaAccion, pedirCitaAccion } from "../portal-acciones";

export const metadata = { title: "Pedir una cita · Empire Tax & Legal" };

const MODALIDAD: Record<string, string> = { ...MODALIDADES_CLIENTE, visita: "Visita" };
const conMayuscula = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

// Fase 3, entrega 18b: el cliente pide una cita en los espacios libres de la agenda.
export default async function Citas({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { empresa, paraClientes, supervision } = await accesoEmpresa(id);
  if (!paraClientes || supervision) redirect(`/e/${id}`);
  const hoy = hoyISO();
  const [dias, mias] = await Promise.all([espaciosLibres(empresa.firma_id, hoy), conEmpresa(id, (tx) => misCitas(tx, hoy))]);

  return (
    <Pagina migas={[{ texto: "Pedir una cita" }]} titulo="Pedir una cita">
      <div className="ui-pila" style={{ maxWidth: 640 }}>
        {mias.length > 0 && (
          <Panel titulo="Mis citas">
            {mias.map((c) => (
              <div key={c.id} className="taller-web">
                <p><strong>{conMayuscula(fechaLarga(c.fecha))} a las {verHora(c.hora)}</strong><br />
                  <span className="sub">{[MODALIDAD[c.modalidad], c.lugar, c.motivo].filter(Boolean).join(" · ")}</span></p>
                {c.pedida && <Formulario accion={cancelarMiCitaAccion.bind(null, id, c.id)} boton="Cancelar esta cita" className="fila"><span /></Formulario>}
              </div>
            ))}
          </Panel>
        )}

        <Panel titulo="Elegir fecha y hora">
          {dias.length === 0 ? (
            <Vacio icono="documento" titulo="No hay horarios libres por ahora" texto="Escríbele a la firma para coordinar tu cita." />
          ) : (
            <Formulario accion={pedirCitaAccion.bind(null, id)} boton="Pedir la cita">
              <label>Día y hora (cada cita dura {DURACION_CITA} minutos)
                <select name="turno" required defaultValue="">
                  <option value="" disabled>Elige…</option>
                  {dias.map((d) => (
                    <optgroup key={d.fecha} label={conMayuscula(fechaLarga(d.fecha))}>
                      {d.horas.map((h) => <option key={h} value={`${d.fecha}|${h}`}>{conMayuscula(fechaLarga(d.fecha))}, {verHora(h)}</option>)}
                    </optgroup>
                  ))}
                </select>
              </label>
              <label>¿Cómo la quieres?
                <select name="modalidad" defaultValue="presencial">{Object.entries(MODALIDADES_CLIENTE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
              </label>
              <label>¿Para qué es?<textarea name="motivo" required maxLength={300} rows={3} /></label>
              <label>Teléfono de contacto (opcional)<input name="telefono" inputMode="tel" maxLength={40} /></label>
            </Formulario>
          )}
        </Panel>
      </div>
    </Pagina>
  );
}
