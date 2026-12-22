import { notFound } from "next/navigation";
import { Adjuntos } from "@/app/adjuntos";
import { Formulario } from "@/app/formulario";
import { Pagina, Panel } from "@/app/ui/componentes";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { adjuntosDe } from "@/lib/adjuntos-agenda";
import { conUsuario } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { ALCANCES, CATEGORIAS_TAREA, DIAS_SEMANA, listarPlantillas, SECCIONES_TAREA } from "@/lib/tareas";
import { guardarPlantilla } from "../../../tareas-acciones";

export const metadata = { title: "Tarea fija · Empire Tax & Legal" };

// Crear o cambiar una tarea fija mensual (también se llega desde «Crear tarea» en el chat).
export default async function TareaFija({ params, searchParams }: { params: Promise<{ fid: string }>; searchParams: Promise<{ editar?: string }> }) {
  const { fid } = await params;
  const sp = await searchParams;
  const { firma, usuario } = await accesoFirma(fid);
  if (await soloCliente(fid, usuario.id)) notFound();
  const [plantillas, equipo, clientes] = await Promise.all([
    conUsuario(usuario.id, (tx) => listarPlantillas(tx, fid)), equipoDe(fid), clientesDeFirma(fid, usuario.id, firma.administrador),
  ]);
  const p = plantillas.find((x) => x.id === sp.editar);
  if (sp.editar && !p) notFound();
  const archivos = p ? await adjuntosDe(fid, [p.id]) : new Map();
  const titulo = p ? "Cambiar tarea fija" : "Nueva tarea fija";

  return (
    <Pagina
      migas={[{ texto: "Tareas del mes", href: `/firma/${fid}/tareas` }, { texto: "Configuración", href: `/firma/${fid}/tareas/configuracion` }, { texto: titulo }]}
      titulo={titulo}
      descripcion="Se repite sola cada mes hasta que la desactives."
    >
      <div className="ui-pila" style={{ maxWidth: 860 }}>
        <Panel>
          <Formulario key={p?.id ?? "nueva"} accion={guardarPlantilla.bind(null, fid, p?.id ?? null)} boton="Guardar" className="fila">
            <label style={{ flex: "1 1 100%" }}>Tarea *<input name="titulo" defaultValue={p?.titulo} required maxLength={200} /></label>
            <label style={{ flex: "1 1 280px" }}>Cliente *
              <select name="para" defaultValue={p ? p.empresa_id ?? p.alcance : "firma"}>
                {Object.entries(ALCANCES).filter(([k]) => k !== "cliente").map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                <optgroup label="Un cliente en particular">
                  {clientes.filter((c) => !c.propia && c.activa).map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                </optgroup>
              </select>
            </label>
            <label style={{ flex: "1 1 220px" }}>Responsable
              <select name="responsable" defaultValue={p?.responsable_id ?? ""}>
                <option value="">Quien lleva al cliente</option>
                {equipo.map((x) => <option key={x.id} value={x.id}>{x.nombre}</option>)}
              </select>
            </label>
            <label>Vence el día<input name="dia_hasta" type="number" min={1} max={31} defaultValue={p?.dia_hasta ?? ""} placeholder="Ej.: 10" /></label>
            <label>Se puede hacer desde el día<input name="dia_desde" type="number" min={1} max={31} defaultValue={p && p.dia_desde !== p.dia_hasta ? p.dia_desde ?? "" : ""} /></label>
            <label>O cada semana el
              <select name="dia_semana" defaultValue={p?.dia_semana ?? ""}>
                <option value="">— (por día del mes)</option>
                {DIAS_SEMANA.slice(1).map((d, i) => <option key={d} value={i + 1}>{d}</option>)}
              </select>
            </label>
            <label>Tipo de tarea
              <select name="categoria" defaultValue={p?.categoria ?? "otras"}>
                {Object.entries(CATEGORIAS_TAREA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label>Se ve en
              <select name="seccion" defaultValue={p?.seccion ?? "firma"}>
                {Object.entries(SECCIONES_TAREA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
            </label>
            <label style={{ flex: "1 1 100%" }}>Detalle o instrucciones<textarea name="detalle" rows={3} maxLength={2000} defaultValue={p?.detalle ?? ""} /></label>
            {!p && <label style={{ flex: "1 1 100%" }}>Archivos<input type="file" name="archivo" multiple data-grande accept="image/jpeg,image/png,application/pdf,.docx,.xlsx" /></label>}
            {p && (
              <label style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <input type="checkbox" name="activa" defaultChecked={p.activa} style={{ minHeight: 0 }} /> Activa
              </label>
            )}
          </Formulario>
        </Panel>
        {p && (
          <Panel titulo="Archivos para trabajarla">
            <Adjuntos firmaId={fid} destino={{ tipo: "plantilla", id: p.id }} lista={archivos.get(p.id)} usuarioId={usuario.id} administrador />
          </Panel>
        )}
      </div>
    </Pagina>
  );
}
