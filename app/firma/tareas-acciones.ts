"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { ErrorAdjunto, guardarAdjuntos, leerAdjunto } from "@/lib/adjuntos-agenda";
import { conEmpresa, conUsuario, db, mensajeError } from "@/lib/db";
import { ErrorExpediente, guardarArchivos, leerArchivos } from "@/lib/expediente";
import { ErrorSubida } from "@/lib/subidas";
import { anotarPendiente } from "@/lib/agenda-auxiliar";
import { hoyISO } from "@/lib/montos";
import { ALCANCES, CATEGORIAS_TAREA, ErrorTarea, generarTareas, marcarTarea, SECCIONES_TAREA } from "@/lib/tareas";
import type { Estado } from "../acciones-cuenta";

// Bloque 3, entrega 3b: tareas del mes (cualquiera del equipo) y cronograma (lo ajusta un administrador de la firma). Quién hace cada una se
// define en Personas y accesos › «Responsable de» (rediseño por menú, entrega D).

async function equipo(firmaId: string) {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) throw new Error("Solo para el equipo de la firma");
  return usuario;
}

export async function marcarTareaAccion(firmaId: string, tareaId: string, hecha: boolean): Promise<Estado> {
  const usuario = await equipo(firmaId);
  if (!esUuid(tareaId)) return { error: "La tarea no existe." };
  try {
    await conUsuario(usuario.id, (tx) => marcarTarea(tx, { firmaId, tareaId, hecha, usuarioId: usuario.id }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: hecha ? "Tarea hecha." : "Tarea reabierta." };
}

// «En proceso» (5c): ya se está trabajando; se puede devolver a pendiente.
export async function enProcesoAccion(firmaId: string, tareaId: string, enProceso: boolean): Promise<Estado> {
  const usuario = await equipo(firmaId);
  if (!esUuid(tareaId)) return { error: "La tarea no existe." };
  try {
    await conUsuario(usuario.id, (tx) => anotarPendiente(tx, { firmaId, tareaId, usuarioId: usuario.id, accion: enProceso ? "en_proceso" : "pendiente", hoy: hoyISO() }));
  } catch (e) {
    return { error: e instanceof ErrorTarea ? e.message : mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: enProceso ? "Queda en proceso." : "Vuelve a quedar pendiente." };
}

const entero = (fd: FormData, c: string, max: number) => {
  const v = String(fd.get(c) ?? "").trim();
  if (!v) return null;
  const n = Number(v);
  return Number.isInteger(n) && n >= 1 && n <= max ? n : NaN;
};

// Crea o cambia una tarea fija (administradoras). Una nueva empieza a salir desde hoy, sin crear atrasos.
export async function guardarPlantilla(firmaId: string, plantillaId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId); // solo administradores
  const titulo = String(fd.get("titulo") ?? "").trim().replace(/\s+/g, " ");
  const para = String(fd.get("para") ?? "firma");
  const alcance = esUuid(para) ? "cliente" : para;
  const seccion = String(fd.get("seccion") ?? "firma");
  const categoria = String(fd.get("categoria") ?? "otras");
  const responsable = String(fd.get("responsable") ?? "");
  const detalle = String(fd.get("detalle") ?? "").trim().slice(0, 2000) || null;
  const semana = entero(fd, "dia_semana", 7);
  const hasta = semana ? null : entero(fd, "dia_hasta", 31);
  const desde = semana ? null : entero(fd, "dia_desde", 31) ?? hasta;
  if (!titulo || titulo.length > 200) return { error: "Escribe la tarea (hasta 200 caracteres)." };
  if (!(alcance in ALCANCES)) return { error: "Elige para quién es." };
  if (!(seccion in SECCIONES_TAREA)) return { error: "Elige dónde se ve." };
  if (!(categoria in CATEGORIAS_TAREA)) return { error: "Elige el tipo de tarea." };
  if ([semana, desde, hasta].some((x) => Number.isNaN(x))) return { error: "Revisa los días." };
  if (!semana && (!desde || !hasta || desde > hasta)) return { error: "Pon el día en que vence (o un día de la semana)." };
  if (plantillaId && !esUuid(plantillaId)) return { error: "La tarea no existe." };
  const hoy = hoyISO();
  try {
    if (alcance === "cliente") {
      const [e] = await db()`SELECT 1 FROM empresas WHERE id = ${para} AND firma_id = ${firmaId}`;
      if (!e) return { error: "Ese cliente no es de la firma." };
    }
    if (responsable) {
      const [m] = esUuid(responsable) ? await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${responsable}` : [];
      if (!m) return { error: "Elige a alguien del equipo." };
    }
    const datos = { titulo, alcance, seccion, categoria, detalle, empresa_id: alcance === "cliente" ? para : null, responsable_id: responsable || null,
      dia_semana: semana, dia_desde: desde, dia_hasta: hasta };
    const archivos = plantillaId ? [] : await leerArchivos(fd, "archivo");
    const id = await conUsuario(usuario.id, async (tx) => {
      if (plantillaId) {
        const r = await tx`UPDATE plantillas_tarea SET ${tx({ ...datos, activa: fd.get("activa") === "on" })} WHERE id = ${plantillaId} AND firma_id = ${firmaId}`;
        if (!r.count) throw new ErrorTarea("La tarea no existe.");
        return plantillaId;
      }
      const [{ orden }] = await tx<{ orden: number }[]>`SELECT COALESCE(max(orden), 0) + 1 AS orden FROM plantillas_tarea WHERE firma_id = ${firmaId}`;
      const [n] = await tx<{ id: string }[]>`INSERT INTO plantillas_tarea ${tx({ ...datos, firma_id: firmaId, orden, desde_fecha: hoy })} RETURNING id`;
      return n.id;
    });
    if (archivos.length) await guardarAdjuntos({ firmaId, usuarioId: usuario.id, administrador: true, empresas: [] }, { tipo: "plantilla", id }, archivos);
    await conUsuario(usuario.id, (tx) => generarTareas(tx, firmaId, hoy.slice(0, 7)));
  } catch (e) {
    if (e instanceof ErrorTarea || e instanceof ErrorAdjunto || e instanceof ErrorExpediente || e instanceof ErrorSubida) return { error: e.message };
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  redirect(`/firma/${firmaId}/tareas/configuracion`);
}

// Para enviarle al cliente un archivo de una tarea: se copia a su expediente (carpeta 06) y desde ahí sale como «Documento listo».
export async function pasarAlExpedienteAccion(firmaId: string, tareaId: string, adjuntoId: string): Promise<Estado> {
  const usuario = await equipo(firmaId);
  const { firma } = await accesoFirma(firmaId, false);
  if (!esUuid(tareaId) || !esUuid(adjuntoId)) return { error: "Ese archivo no existe." };
  const [t] = await db()<{ empresa_id: string | null; titulo: string }[]>`SELECT empresa_id, titulo FROM tareas WHERE id = ${tareaId} AND firma_id = ${firmaId}`;
  if (!t?.empresa_id) return { error: "Esta tarea no es de un cliente." };
  const empresaId = t.empresa_id;
  await exigirPermiso(empresaId, "adjuntar");
  try {
    const a = await leerAdjunto({ firmaId, usuarioId: usuario.id, administrador: firma.administrador, empresas: [empresaId] }, adjuntoId);
    const [propio] = await db()`SELECT 1 FROM adjuntos_agenda WHERE id = ${adjuntoId} AND tarea_id = ${tareaId} AND documento_id IS NULL`;
    if (!a || !propio) return { error: "Ese archivo no está en esta tarea o ya está en el expediente." };
    const [doc] = await conEmpresa(empresaId, (tx) => guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos: [{ nombre: a.nombre, bytes: new Uint8Array(a.contenido) }],
      carpeta: "06", anio: Number(hoyISO().slice(0, 4)), descripcion: t.titulo }));
    await db()`UPDATE adjuntos_agenda SET documento_id = ${doc} WHERE id = ${adjuntoId} AND firma_id = ${firmaId}`;
  } catch (e) {
    if (e instanceof ErrorExpediente) return { error: e.message };
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Guardado en su expediente: ya se puede enviar." };
}
