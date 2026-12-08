import { Formulario } from "@/app/formulario";
import type { Responsabilidad } from "@/lib/responsables";
import { guardarResponsableDe } from "../../acciones";

const SECCION: Record<string, string> = { firma: "Trabajo a los clientes", empire: "Igualas y cobros de Empire" };

// «Responsable de» (rediseño por menú, entrega D): qué le toca a esta persona. Sus tareas le caen solas cada mes. Un renglón tiene una sola
// responsable: marcarlo aquí se lo quita a quien lo tuviera.
export function ResponsableDe({ fid, personaId, nombre, lista, entregas, auxiliar }: {
  fid: string; personaId: string; nombre: string; lista: Responsabilidad[]; entregas: { id: string; nombre: string } | null; auxiliar: { id: string; nombre: string } | null;
}) {
  const suyas = lista.filter((r) => r.responsable_id === personaId);
  const llevaEntregas = entregas?.id === personaId;
  const llevaAgenda = auxiliar?.id === personaId;
  const resumen = [...suyas.map((r) => r.titulo), ...(llevaEntregas ? ["Enviar las entregas de los trámites"] : []), ...(llevaAgenda ? ["Recibir la agenda"] : [])];
  return (
    <details style={{ margin: "12px 0" }}>
      <summary>
        <strong>Responsable de</strong>
        <span className="sub"> · {resumen.length ? (resumen.length > 2 ? `${resumen.length} cosas` : resumen.join(" · ")) : "nada todavía"}</span>
      </summary>
      <Formulario accion={guardarResponsableDe.bind(null, fid, personaId)} boton={`Guardar lo que le toca a ${nombre}`} className="">
        <div key={`${resumen.join("|")}:${lista.map((r) => r.responsable_id).join()}`}>
        {(["firma", "empire"] as const).map((s) => (
          <fieldset key={s} style={{ border: 0, padding: 0, margin: "8px 0" }}>
            <legend style={{ fontWeight: 600 }}>{SECCION[s]}</legend>
            {lista.filter((r) => r.seccion === s).map((r) => (
              <label key={r.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, margin: "4px 0" }}>
                <input type="checkbox" name="responsabilidad" value={r.id} defaultChecked={r.responsable_id === personaId} style={{ minHeight: 0 }} />
                <span>{r.titulo}{r.responsable_id && r.responsable_id !== personaId && <span className="sub"> · hoy la tiene {r.responsable}</span>}</span>
              </label>
            ))}
          </fieldset>
        ))}
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8, margin: "8px 0" }}>
          <input type="checkbox" name="entregas" defaultChecked={llevaEntregas} style={{ minHeight: 0 }} />
          <span>Enviar al cliente las entregas de los trámites terminados{entregas && !llevaEntregas && <span className="sub"> · hoy las envía {entregas.nombre}</span>}</span>
        </label>
        <label style={{ flexDirection: "row", alignItems: "center", gap: 8, margin: "8px 0" }}>
          <input type="checkbox" name="agenda" defaultChecked={llevaAgenda} style={{ minHeight: 0 }} />
          <span>Recibir la agenda de la auxiliar: lo que se carga sin elegir a nadie le llega a esta persona{auxiliar && !llevaAgenda && <span className="sub"> · hoy la recibe {auxiliar.nombre}</span>}</span>
        </label>
        </div>
      </Formulario>
    </details>
  );
}
