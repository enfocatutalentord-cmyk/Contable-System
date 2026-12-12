import { Formulario } from "@/app/formulario";
import type { Adjunto, Destino } from "@/lib/adjuntos-agenda";
import { adjuntarAccion, quitarAdjuntoAccion } from "./firma/adjuntos-acciones";

// Las fotos y documentos de un pendiente, una tarea o una cita, y el formulario para agregar otro.
export function Adjuntos({ firmaId, destino, lista = [], usuarioId, administrador }: {
  firmaId: string; destino: Destino; lista?: Adjunto[]; usuarioId: string; administrador: boolean;
}) {
  return (
    <details>
      <summary>Foto o documento{lista.length > 0 && ` (${lista.length})`}</summary>
      {lista.length > 0 && (
        <ul style={{ margin: "6px 0", paddingLeft: 18 }}>
          {lista.map((a) => (
            <li key={a.id}>
              <a href={`/firma/${firmaId}/adjuntos/${a.id}`} target="_blank" rel="noreferrer">{a.nombre}</a>
              {(administrador || a.usuario_id === usuarioId) && <Formulario accion={quitarAdjuntoAccion.bind(null, firmaId, a.id)} boton="Quitar" className="fila boton-chico"><span /></Formulario>}
            </li>
          ))}
        </ul>
      )}
      <Formulario accion={adjuntarAccion.bind(null, firmaId, destino)} boton="Adjuntar" className="fila">
        <label style={{ flex: "1 1 240px" }}>Foto, PDF, Word o Excel (hasta 25 MB cada uno)
          <input type="file" name="archivo" multiple required data-grande accept="image/jpeg,image/png,application/pdf,.docx,.xlsx" />
        </label>
      </Formulario>
    </details>
  );
}
