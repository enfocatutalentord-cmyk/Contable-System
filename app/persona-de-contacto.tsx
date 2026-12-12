import { Formulario } from "@/app/formulario";
import { contactoAccion } from "@/app/firma/novedades-acciones";
import { Panel } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { contactoDe } from "@/lib/novedades";

// Con quién hay que comunicarse por este trámite o solicitud (ajustes del 11-dic, entrega 3).
export async function PersonaDeContacto({ de, empresaId, id, edita }: { de: "tramite" | "solicitud"; empresaId: string; id: string; edita: boolean }) {
  const c = await conEmpresa(empresaId, (tx) => contactoDe(tx, de === "tramite" ? "tramites" : "solicitudes", id));
  const numero = c.telefono?.replace(/[^\d+]/g, "");
  return (
    <Panel titulo="Persona de contacto">
      <p style={{ marginTop: 0 }}>
        {c.nombre ?? <span className="sub">Sin nombre</span>}
        {c.telefono && <> · <a href={`tel:${numero}`}>{c.telefono}</a></>}
        {!c.propio && (c.nombre || c.telefono) && <span className="sub"> (el contacto principal de la ficha)</span>}
      </p>
      {edita && (
        <details>
          <summary>Cambiar</summary>
          <Formulario key={`${c.nombre}${c.telefono}`} accion={contactoAccion.bind(null, de, empresaId, id)} boton="Guardar el contacto">
            <label>Nombre<input name="contacto_nombre" maxLength={120} defaultValue={c.nombre ?? ""} /></label>
            <label>Teléfono<input name="contacto_telefono" type="tel" maxLength={40} defaultValue={c.telefono ?? ""} /></label>
          </Formulario>
        </details>
      )}
    </Panel>
  );
}
