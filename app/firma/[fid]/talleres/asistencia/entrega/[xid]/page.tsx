import { notFound } from "next/navigation";
import { Formulario } from "@/app/formulario";
import { Chip, Pagina } from "@/app/ui/componentes";
import { conEmpresa } from "@/lib/db";
import { verFecha } from "@/lib/montos";
import { edicionesDe } from "@/lib/talleres";
import { entregasDe, equiposDe, participantesDe, tareasDe } from "@/lib/talleres-aula";
import { calificarAccion } from "../../../../../aula-acciones";
import { empireDe } from "../../../comun";

export const metadata = { title: "Calificar · Empire Tax & Legal" };

export default async function Calificar({ params }: { params: Promise<{ fid: string; xid: string }> }) {
  const { fid, xid } = await params;
  const empresaId = await empireDe(fid, xid);
  if (!empresaId) notFound();
  const d = await conEmpresa(empresaId, async (tx) => {
    const [x] = await entregasDe(tx, { id: xid });
    if (!x) return null;
    const [t] = await tareasDe(tx, { id: x.edicion_tarea_id });
    const equipos = await equiposDe(tx, t.id);
    const gente = await participantesDe(tx, t.edicion_id);
    const autores = gente.filter((p) => (x.equipo !== null ? equipos.get(p.id) === x.equipo : p.id === x.inscripcion_id)).map((p) => p.nombre);
    return { x, t, autores, e: (await edicionesDe(tx, { id: t.edicion_id }))[0] };
  });
  if (!d) notFound();
  const { x, t, e } = d;
  const base = `/firma/${fid}/talleres/asistencia`;
  const archivo = `${base}/archivo?tipo=entrega&id=${x.id}`;
  const verAqui = x.tipo === "application/pdf" || x.tipo.startsWith("image/");
  return (
    <Pagina migas={[{ texto: "Laboratorio de Imperios" }, { texto: `${e.taller} · ${e.nombre}`, href: `${base}?edicion=${e.id}&parte=tareas` }, { texto: t.nombre }]}
      titulo={`${t.nombre} · ${d.autores.join(", ")}`} aLaVista
      descripcion={<>Entregado el {verFecha(x.fecha)} {x.hora} {x.tarde && <Chip tono="peligro">Tarde</Chip>}</>}>
      <div className="dos-columnas">
        <div className="ui-panel"><div className="cuerpo">
          {x.tipo.startsWith("image/") ? <img src={archivo} alt={x.nombre} style={{ maxWidth: "100%" }} /> : verAqui ? <iframe src={archivo} title={x.nombre} style={{ width: "100%", height: "70vh", border: 0 }} /> : <p className="sub">Este archivo no se puede ver aquí.</p>}
          <p><a href={`${archivo}&descargar=1`}>Descargar {x.nombre}</a></p>
        </div></div>
        <div className="ui-panel"><div className="cuerpo">
          <Formulario key={`${x.puntos}-${x.aprobado}`} accion={calificarAccion.bind(null, fid, x.id)} boton="Guardar la calificación">
            <label>Puntos (de {t.puntos})<input name="puntos" inputMode="decimal" required defaultValue={x.puntos ? String(Number(x.puntos)) : ""} /></label>
            <label>Resultado<select name="aprobado" required defaultValue={x.aprobado === null ? "" : x.aprobado ? "si" : "no"}><option value="">Elige…</option><option value="si">Aprobado</option><option value="no">No aprobado</option></select></label>
            <label>Comentario<textarea name="comentario" rows={5} maxLength={2000} defaultValue={x.comentario ?? ""} /></label>
            <label>Archivo corregido, si hace falta<input type="file" name="corregido" accept=".pdf,.jpg,.jpeg,.png,.docx,.xlsx" /></label>
          </Formulario>
          {x.corregido_nombre && <p><a href={`${base}/archivo?tipo=corregido&id=${x.id}&descargar=1`}>Descargar el corregido: {x.corregido_nombre}</a></p>}
        </div></div>
      </div>
    </Pagina>
  );
}
