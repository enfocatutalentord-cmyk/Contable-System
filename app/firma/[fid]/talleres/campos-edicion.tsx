import { MODALIDADES } from "@/lib/talleres";
import { Fechas } from "./fechas";

export function CamposEdicion({ e, sesiones }: {
  e: { nombre?: string; modalidad?: string | null; lugar?: string | null; horario?: string | null; cupo: number; reserva: string; cobro?: string; fechas?: string[] };
  sesiones: number;
}) {
  return (
    <>
      <Fechas iniciales={e.fechas ?? []} sesiones={sesiones} />
      <label>Nombre de la edición<input name="nombre" defaultValue={e.nombre} maxLength={80} placeholder="Si lo dejas vacío: el mes y el año" /></label>
      <label>Horario<input name="horario" defaultValue={e.horario ?? ""} maxLength={120} placeholder="9:00 a. m. a 12:00 m." /></label>
      <label>Modalidad
        <select name="modalidad" key={e.modalidad ?? ""} defaultValue={e.modalidad ?? ""}>
          <option value="">Sin definir</option>
          {Object.entries(MODALIDADES).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </label>
      <label>Lugar o enlace<input name="lugar" defaultValue={e.lugar ?? ""} maxLength={160} /></label>
      <label>Cupo<input name="cupo" type="number" min={0} max={10000} defaultValue={e.cupo} /></label>
      <label>Reserva<input name="reserva" inputMode="decimal" defaultValue={e.reserva} /></label>
      <label>Cobro
        <select name="cobro" key={e.cobro} defaultValue={e.cobro ?? "persona"}>
          <option value="persona">Por persona</option>
          <option value="grupo">Por grupo</option>
        </select>
      </label>
    </>
  );
}
