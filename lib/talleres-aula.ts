import type { Tx } from "./db.ts";
import { huella, nombreSeguro } from "./documentos.ts";
import { tipoDeArchivo } from "./expediente.ts";
import { hoyISO } from "./montos.ts";
import { inscripcionesDe, type Inscripcion } from "./talleres-inscripciones.ts";

// Laboratorio de Imperios (fase 3, entrega 16): asistencia, tareas y trabajos. Corre en la empresa que factura. Participa quien
// reservó o está inscrito.

export class ErrorAula extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}
const mal = (m: string) => new ErrorAula(m);
const txt = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
export const MAXIMO_TALLER = 4 * 1024 * 1024;

export async function participantesDe(tx: Tx, edicionId: string): Promise<Inscripcion[]> {
  return (await inscripcionesDe(tx, { edicionId })).filter((i) => i.estado === "reservo" || i.estado === "inscrito")
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

// El archivo de un formulario (formato de tarea, trabajo o corrección): PDF, imagen, Word o Excel de hasta 4 MB.
export async function archivoDe(fd: FormData, campo: string): Promise<{ bytes: Buffer; nombre: string; tipo: string } | null> {
  const a = fd.get(campo);
  if (!(a instanceof File) || a.size === 0) return null;
  if (a.size > MAXIMO_TALLER) throw mal("El archivo pasa de 4 MB.");
  const bytes = Buffer.from(await a.arrayBuffer());
  const tipo = tipoDeArchivo(bytes, a.name);
  if (!tipo) throw mal("El archivo debe ser PDF, foto (JPG o PNG), Word o Excel.");
  return { bytes, nombre: nombreSeguro(a.name), tipo };
}

// ───────────── Asistencia ─────────────

export async function asistenciaDe(tx: Tx, edicionId: string): Promise<Map<string, Map<string, boolean>>> {
  const filas = await tx<{ inscripcion_id: string; fecha: string; presente: boolean }[]>`
    SELECT a.inscripcion_id, to_char(a.fecha, 'YYYY-MM-DD') AS fecha, a.presente
      FROM taller_asistencia a JOIN taller_inscripciones i ON i.id = a.inscripcion_id WHERE i.edicion_id = ${edicionId}`;
  const m = new Map<string, Map<string, boolean>>();
  for (const f of filas) (m.get(f.inscripcion_id) ?? m.set(f.inscripcion_id, new Map()).get(f.inscripcion_id)!).set(f.fecha, f.presente);
  return m;
}

// Se guarda la sesión completa: quien viene marcado asistió, los demás participantes no.
export async function marcarAsistencia(tx: Tx, empresaId: string, edicionId: string, fecha: string, presentes: string[]) {
  const [s] = await tx`SELECT 1 FROM edicion_sesiones WHERE edicion_id = ${edicionId} AND fecha = ${fecha}`;
  if (!s) throw mal("Esa fecha no es una sesión de este taller.");
  if (fecha > hoyISO()) throw mal("Esa sesión todavía no ha llegado.");
  const si = new Set(presentes);
  const gente = await participantesDe(tx, edicionId);
  if (!gente.length) throw mal("Todavía no hay participantes con reserva.");
  for (const p of gente) {
    await tx`INSERT INTO taller_asistencia (empresa_id, inscripcion_id, fecha, presente) VALUES (${empresaId}, ${p.id}, ${fecha}, ${si.has(p.id)})
             ON CONFLICT (inscripcion_id, fecha) DO UPDATE SET presente = EXCLUDED.presente`;
  }
}

// ───────────── Tareas y trabajos ─────────────

export type Formato = { id: string; taller_id: string; nombre: string; instrucciones: string | null; puntos: number; archivo_nombre: string | null; activo: boolean };

export const formatosDe = (tx: Tx, tallerId: string) => tx<Formato[]>`
  SELECT id, taller_id, nombre, instrucciones, puntos, archivo_nombre, activo FROM taller_tarea_formatos WHERE taller_id = ${tallerId} ORDER BY activo DESC, nombre`;

export async function guardarFormato(tx: Tx, empresaId: string, tallerId: string, id: string | null, fd: FormData) {
  const nombre = txt(fd, "nombre").slice(0, 120);
  if (nombre.length < 2) throw mal("Escribe el nombre de la tarea.");
  const puntos = Number(txt(fd, "puntos") || "100");
  if (!Number.isInteger(puntos) || puntos < 0 || puntos > 1000) throw mal("Los puntos van de 0 a 1000, sin decimales.");
  const datos = { nombre, puntos, instrucciones: txt(fd, "instrucciones").slice(0, 2000) || null };
  const a = await archivoDe(fd, "archivo");
  const conArchivo = a ? { ...datos, archivo: a.bytes, archivo_nombre: a.nombre, archivo_tipo: a.tipo } : datos;
  if (id) {
    const r = await tx`UPDATE taller_tarea_formatos SET ${tx(conArchivo)} WHERE id = ${id} AND taller_id = ${tallerId}`;
    if (r.count === 0) throw mal("Esa tarea ya no existe.");
  } else {
    await tx`INSERT INTO taller_tarea_formatos ${tx({ empresa_id: empresaId, taller_id: tallerId, ...conArchivo })}`;
  }
}

export async function activarFormato(tx: Tx, id: string, activo: boolean) {
  await tx`UPDATE taller_tarea_formatos SET activo = ${activo} WHERE id = ${id}`;
}

export type Tarea = { id: string; edicion_id: string; formato_id: string; nombre: string; instrucciones: string | null; puntos: number; entrega: string; en_equipo: boolean; requerida: boolean; tiene_archivo: boolean };

export const tareasDe = (tx: Tx, f: { edicionId?: string | null; id?: string | null }) => tx<Tarea[]>`
  SELECT t.id, t.edicion_id, t.formato_id, f.nombre, f.instrucciones, f.puntos, to_char(t.entrega, 'YYYY-MM-DD') AS entrega, t.en_equipo, t.requerida,
         f.archivo IS NOT NULL AS tiene_archivo
    FROM edicion_tareas t JOIN taller_tarea_formatos f ON f.id = t.formato_id
   WHERE (${f.edicionId ?? null}::uuid IS NULL OR t.edicion_id = ${f.edicionId ?? null}::uuid)
     AND (${f.id ?? null}::uuid IS NULL OR t.id = ${f.id ?? null}::uuid)
   ORDER BY t.entrega, f.nombre`;

// Se asigna de una vez a todo el grupo de la edición.
export async function asignarTarea(tx: Tx, empresaId: string, edicionId: string, fd: FormData) {
  const formato = txt(fd, "formato");
  const entrega = txt(fd, "entrega");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(entrega)) throw mal("Pon la fecha de entrega.");
  const [ok] = await tx`SELECT 1 FROM taller_tarea_formatos f JOIN taller_ediciones e ON e.taller_id = f.taller_id
                         WHERE f.id::text = ${formato} AND e.id = ${edicionId} AND f.activo`;
  if (!ok) throw mal("Elige la tarea de este taller.");
  const [ya] = await tx`SELECT 1 FROM edicion_tareas WHERE edicion_id = ${edicionId} AND formato_id = ${formato}`;
  if (ya) throw mal("Esa tarea ya está asignada a este grupo.");
  await tx`INSERT INTO edicion_tareas (empresa_id, edicion_id, formato_id, entrega, en_equipo, requerida)
           VALUES (${empresaId}, ${edicionId}, ${formato}, ${entrega}, ${fd.get("en_equipo") === "on"}, ${fd.get("requerida") === "on"})`;
}

export async function quitarTarea(tx: Tx, id: string) {
  const [e] = await tx`SELECT 1 FROM tarea_entregas WHERE edicion_tarea_id = ${id} LIMIT 1`;
  if (e) throw mal("Ya hay trabajos entregados: no se quita.");
  await tx`DELETE FROM edicion_tareas WHERE id = ${id}`;
}

export async function equiposDe(tx: Tx, tareaId: string): Promise<Map<string, number>> {
  const filas = await tx<{ inscripcion_id: string; equipo: number }[]>`SELECT inscripcion_id, equipo FROM tarea_equipos WHERE edicion_tarea_id = ${tareaId}`;
  return new Map(filas.map((f) => [f.inscripcion_id, f.equipo]));
}

// Los campos llegan como «equipo_<inscripción>» con el número; vacío = sin equipo todavía.
export async function formarEquipos(tx: Tx, empresaId: string, tareaId: string, fd: FormData) {
  const [t] = await tareasDe(tx, { id: tareaId });
  if (!t?.en_equipo) throw mal("Esa tarea no es en equipo.");
  for (const p of await participantesDe(tx, t.edicion_id)) {
    const v = txt(fd, `equipo_${p.id}`);
    const n = Number(v);
    if (v && (!Number.isInteger(n) || n < 1 || n > 99)) throw mal("El equipo es un número del 1 al 99.");
    if (!v) await tx`DELETE FROM tarea_equipos WHERE edicion_tarea_id = ${tareaId} AND inscripcion_id = ${p.id}`;
    else await tx`INSERT INTO tarea_equipos (empresa_id, edicion_tarea_id, inscripcion_id, equipo) VALUES (${empresaId}, ${tareaId}, ${p.id}, ${n})
                  ON CONFLICT (edicion_tarea_id, inscripcion_id) DO UPDATE SET equipo = EXCLUDED.equipo`;
  }
}

export type Entrega = {
  id: string; edicion_tarea_id: string; inscripcion_id: string | null; equipo: number | null; nombre: string; tipo: string; fecha: string; hora: string;
  tarde: boolean; puntos: string | null; aprobado: boolean | null; comentario: string | null; corregido_nombre: string | null; calificada: boolean;
};

export const entregasDe = (tx: Tx, f: { edicionId?: string | null; id?: string | null }) => tx<Entrega[]>`
  SELECT e.id, e.edicion_tarea_id, e.inscripcion_id, e.equipo, e.nombre, e.tipo, to_char(e.entregado_en, 'YYYY-MM-DD') AS fecha,
         to_char(e.entregado_en, 'HH12:MI AM') AS hora, e.entregado_en::date > t.entrega AS tarde, e.puntos::text, e.aprobado, e.comentario,
         e.corregido_nombre, e.calificado_en IS NOT NULL AS calificada
    FROM tarea_entregas e JOIN edicion_tareas t ON t.id = e.edicion_tarea_id
   WHERE (${f.edicionId ?? null}::uuid IS NULL OR t.edicion_id = ${f.edicionId ?? null}::uuid)
     AND (${f.id ?? null}::uuid IS NULL OR e.id = ${f.id ?? null}::uuid)`;

// «Cargar por él»: el trabajo que llegó por otra vía. Volver a cargar reemplaza y pide calificar de nuevo.
export async function cargarEntrega(tx: Tx, empresaId: string, tareaId: string, quien: string, fd: FormData) {
  const [t] = await tareasDe(tx, { id: tareaId });
  if (!t) throw mal("Esa tarea ya no existe.");
  const a = await archivoDe(fd, "archivo");
  if (!a) throw mal("Elige el archivo del trabajo.");
  let inscripcionId: string | null = null, equipo: number | null = null;
  if (t.en_equipo) {
    equipo = Number(quien);
    const [hay] = await tx`SELECT 1 FROM tarea_equipos WHERE edicion_tarea_id = ${tareaId} AND equipo = ${equipo || 0}`;
    if (!hay) throw mal("Ese equipo no existe: forma primero los equipos.");
  } else {
    if (!(await participantesDe(tx, t.edicion_id)).some((p) => p.id === quien)) throw mal("Esa persona no está en este grupo.");
    inscripcionId = quien;
  }
  await tx`DELETE FROM tarea_entregas WHERE edicion_tarea_id = ${tareaId} AND (inscripcion_id = ${inscripcionId}::uuid OR equipo = ${equipo}::int)`;
  await tx`INSERT INTO tarea_entregas (empresa_id, edicion_tarea_id, inscripcion_id, equipo, archivo, nombre, tipo)
           VALUES (${empresaId}, ${tareaId}, ${inscripcionId}, ${equipo}, ${a.bytes}, ${a.nombre}, ${a.tipo})`;
}

export async function calificar(tx: Tx, entregaId: string, fd: FormData) {
  const [e] = await tx<{ maximo: number }[]>`
    SELECT f.puntos AS maximo FROM tarea_entregas x JOIN edicion_tareas t ON t.id = x.edicion_tarea_id
      JOIN taller_tarea_formatos f ON f.id = t.formato_id WHERE x.id = ${entregaId} FOR UPDATE OF x`;
  if (!e) throw mal("Esa entrega ya no existe.");
  const puntos = Number(txt(fd, "puntos").replace(",", "."));
  if (!txt(fd, "puntos") || !Number.isFinite(puntos) || puntos < 0 || puntos > e.maximo) throw mal(`Los puntos van de 0 a ${e.maximo}.`);
  const aprobado = txt(fd, "aprobado");
  if (aprobado !== "si" && aprobado !== "no") throw mal("Marca si está aprobado o no.");
  await tx`UPDATE tarea_entregas SET puntos = ${puntos.toFixed(2)}, aprobado = ${aprobado === "si"}, comentario = ${txt(fd, "comentario").slice(0, 2000) || null}, calificado_en = now()
            WHERE id = ${entregaId}`;
  const c = await archivoDe(fd, "corregido");
  if (c) await tx`UPDATE tarea_entregas SET corregido = ${c.bytes}, corregido_nombre = ${c.nombre}, corregido_tipo = ${c.tipo} WHERE id = ${entregaId}`;
}

// La entrega de una persona en una tarea: la suya o la de su equipo.
export function entregaDe(tarea: Tarea, inscripcionId: string, entregas: Entrega[], equipos: Map<string, number>): Entrega | undefined {
  const equipo = equipos.get(inscripcionId);
  return entregas.find((e) => e.edicion_tarea_id === tarea.id && (tarea.en_equipo ? equipo !== undefined && e.equipo === equipo : e.inscripcion_id === inscripcionId));
}

// ───────────── Quién cumple para el certificado ─────────────

export type Cumple = { asistio: number; sesiones: number; cumple: boolean; falta: string | null };

export async function cumplimientoDe(tx: Tx, edicionId: string, minima: number): Promise<Map<string, Cumple>> {
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM edicion_sesiones WHERE edicion_id = ${edicionId}`;
  const asistencia = await asistenciaDe(tx, edicionId);
  const requeridas = (await tareasDe(tx, { edicionId })).filter((t) => t.requerida);
  const entregas = await entregasDe(tx, { edicionId });
  const equipos = new Map<string, Map<string, number>>();
  for (const t of requeridas) equipos.set(t.id, await equiposDe(tx, t.id));
  const r = new Map<string, Cumple>();
  for (const p of await participantesDe(tx, edicionId)) {
    const asistio = [...(asistencia.get(p.id)?.values() ?? [])].filter(Boolean).length;
    const faltaTarea = requeridas.find((t) => !entregaDe(t, p.id, entregas, equipos.get(t.id)!)?.aprobado);
    const falta = n === 0 ? "La fecha no tiene sesiones" : asistio * 100 < minima * n || asistio === 0 ? "Le falta asistencia" : faltaTarea ? `Falta aprobar «${faltaTarea.nombre}»` : null;
    r.set(p.id, { asistio, sesiones: n, cumple: !falta, falta });
  }
  return r;
}

export const huellaDe = (token: string) => huella(Buffer.from(token));
