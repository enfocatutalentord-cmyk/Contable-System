import { Formulario } from "@/app/formulario";
import { CAMPOS } from "@/lib/mensajes";
import { CUANDO, DIAS, GRUPOS, MEDIOS, MODOS, type Programacion } from "@/lib/mensajes-programados";
import { guardarMensajeAccion } from "../../mensajes-acciones";

// Crear o cambiar un mensaje: nombre, texto con espacios que se llenan solos, medio, manual o automático, cuándo y a quiénes.
export function FormularioMensaje({ fid, p }: { fid: string; p?: Programacion }) {
  return (
    <Formulario accion={guardarMensajeAccion.bind(null, fid, p?.id ?? null)} boton="Guardar" className="fila">
      <label style={{ flex: "1 1 100%" }}>Nombre *<input name="nombre" defaultValue={p?.nombre} required maxLength={80} placeholder="Ej.: Inicio de semana" /></label>
      <label style={{ flex: "1 1 100%" }}>Texto *<textarea name="texto" defaultValue={p?.texto} required maxLength={2000} rows={6} /></label>
      <p className="sub" style={{ flex: "1 1 100%", margin: 0 }}>Estos espacios se llenan solos: {CAMPOS.map((c) => `[${c}]`).join(", ")}.</p>
      <label>Se envía por
        <select name="medio" defaultValue={p?.medio ?? "whatsapp"}>{Object.entries(MEDIOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label>Manual o automático
        <select name="modo" defaultValue={p?.modo ?? "manual"}>{Object.entries(MODOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label>Cuándo sale
        <select name="cuando" defaultValue={p?.cuando ?? "ninguno"}>{Object.entries(CUANDO).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      <label>Día de la semana (si es semanal)
        <select name="dia_semana" defaultValue={p?.cuando === "semanal" ? p.dia ?? 1 : 1}>{DIAS.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}</option>)}</select>
      </label>
      <label>Día del mes (si es mensual)<input name="dia_mes" type="number" min={1} max={31} defaultValue={p?.cuando === "mensual" ? p.dia ?? "" : ""} /></label>
      <label>A qué clientes va
        <select name="grupo" defaultValue={p?.grupo ?? "ninguno"}>{Object.entries(GRUPOS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
      </label>
      {p && (
        <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
          <input type="checkbox" name="activo" defaultChecked={p.activo} style={{ minHeight: 0 }} /> Activo (sin marcar queda pausado)
        </label>
      )}
    </Formulario>
  );
}
