import { db } from "./db.ts";
import { tipoDeArchivo, type Archivo } from "./expediente.ts";
import { veTarea } from "./tareas.ts";

// Fotos y documentos de un pendiente, una tarea o una cita (correcciones del 12-dic-2026).
export class ErrorAdjunto extends Error {}

export type Destino = { tipo: "tarea" | "cita" | "plantilla"; id: string };
export type Adjunto = { id: string; destino: string; nombre: string; usuario_id: string | null; documento_id: string | null };
type Quien = { firmaId: string; usuarioId: string; administrador: boolean; empresas: string[] };

// ¿La persona puede ver eso? Un pendiente, con la misma regla de la agenda; una cita, si ve a su cliente.
export async function veDestino(q: Quien, d: Destino): Promise<boolean> {
  if (d.tipo === "cita") {
    const [c] = await db()`SELECT 1 FROM citas WHERE id = ${d.id} AND empresa_id = ANY (${q.empresas}::uuid[])`;
    return !!c;
  }
  if (d.tipo === "plantilla") { // los archivos de una tarea fija los ve todo el equipo
    const [p] = await db()`SELECT 1 FROM plantillas_tarea WHERE id = ${d.id} AND firma_id = ${q.firmaId}`;
    return !!p;
  }
  const [t] = await db()<{ responsable_id: string | null; creado_por: string | null }[]>`
    SELECT responsable_id, creado_por FROM tareas WHERE id = ${d.id} AND firma_id = ${q.firmaId}`;
  return !!t && veTarea(t, q.usuarioId, q.administrador);
}

export async function guardarAdjuntos(q: Quien, d: Destino, archivos: Archivo[]): Promise<number> {
  if (!(await veDestino(q, d))) throw new ErrorAdjunto("Eso no está en tu agenda.");
  if (d.tipo === "plantilla" && !q.administrador) throw new ErrorAdjunto("Los archivos de una tarea fija los pone una administradora.");
  if (!archivos.length) throw new ErrorAdjunto("Elige una foto o un documento.");
  const listos = archivos.map((a) => {
    const tipo = tipoDeArchivo(a.bytes, a.nombre);
    if (!tipo) throw new ErrorAdjunto(`«${a.nombre}» no se puede subir: solo fotos (JPG o PNG), PDF, Word o Excel.`);
    return { ...a, tipo, nombre: a.nombre.slice(-200) || "archivo" };
  });
  await db().begin(async (tx) => {
    for (const a of listos) {
      await tx`INSERT INTO adjuntos_agenda (firma_id, tarea_id, cita_id, plantilla_id, nombre, tipo, contenido, usuario_id)
               VALUES (${q.firmaId}, ${d.tipo === "tarea" ? d.id : null}, ${d.tipo === "cita" ? d.id : null}, ${d.tipo === "plantilla" ? d.id : null}, ${a.nombre}, ${a.tipo}, ${Buffer.from(a.bytes)}, ${q.usuarioId})`;
    }
  });
  return listos.length;
}

// Los nombres de lo adjunto a varios pendientes o citas que ya se sabe que la persona ve.
export async function adjuntosDe(firmaId: string, ids: string[]): Promise<Map<string, Adjunto[]>> {
  const filas = ids.length ? await db()<Adjunto[]>`
    SELECT id, COALESCE(tarea_id, cita_id, plantilla_id) AS destino, nombre, usuario_id, documento_id FROM adjuntos_agenda
     WHERE firma_id = ${firmaId} AND (tarea_id = ANY (${ids}::uuid[]) OR cita_id = ANY (${ids}::uuid[]) OR plantilla_id = ANY (${ids}::uuid[])) ORDER BY creado` : [];
  const mapa = new Map<string, Adjunto[]>();
  for (const f of filas) mapa.set(f.destino, [...(mapa.get(f.destino) ?? []), f]);
  return mapa;
}

export async function leerAdjunto(q: Quien, id: string): Promise<{ nombre: string; tipo: string; contenido: Buffer } | null> {
  const [a] = await db()<{ nombre: string; tipo: string; contenido: Buffer; tarea_id: string | null; cita_id: string | null; plantilla_id: string | null }[]>`
    SELECT nombre, tipo, contenido, tarea_id, cita_id, plantilla_id FROM adjuntos_agenda WHERE id = ${id} AND firma_id = ${q.firmaId}`;
  const destino: Destino | null = !a ? null : a.tarea_id ? { tipo: "tarea", id: a.tarea_id } : a.cita_id ? { tipo: "cita", id: a.cita_id } : { tipo: "plantilla", id: a.plantilla_id! };
  if (!a || !(await veDestino(q, destino!))) return null;
  return a;
}

// Lo quita quien lo subió o una administradora.
export async function quitarAdjunto(q: Quien, id: string): Promise<void> {
  const r = await db()`DELETE FROM adjuntos_agenda WHERE id = ${id} AND firma_id = ${q.firmaId} AND (${q.administrador} OR usuario_id = ${q.usuarioId})`;
  if (!r.count) throw new ErrorAdjunto("Lo puede quitar quien lo subió o una administradora.");
}

// Borrar del todo: solo quien creó el pendiente, y nunca lo del cronograma ni una entrega. Lo demás se anula y queda constancia.
export async function eliminarPendiente(firmaId: string, usuarioId: string, tareaId: string): Promise<void> {
  const r = await db()`DELETE FROM tareas WHERE id = ${tareaId} AND firma_id = ${firmaId} AND creado_por = ${usuarioId}
                         AND tipo IN ('asignada', 'recordatorio', 'nota') AND estado <> 'hecha'`;
  if (!r.count) throw new ErrorAdjunto("Solo puedes eliminar un pendiente que creaste tú y sigue sin hacer. Si no, anúlalo.");
}
