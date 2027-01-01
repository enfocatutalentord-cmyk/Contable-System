"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import * as cert from "@/lib/certificado";
import { enviarConDetalle } from "@/lib/correo";
import { conEmpresa, db, mensajeError, type Tx } from "@/lib/db";
import { urlApp } from "@/lib/enlaces";
import { imagenLegible } from "@/lib/imagenes-pdf";
import { llenar, telefonoWa, urlWhatsApp } from "@/lib/mensajes";
import { verFecha } from "@/lib/montos";
import * as aula from "@/lib/talleres-aula";
import * as enc from "@/lib/talleres-encuestas";
import type { Estado } from "../acciones-cuenta";

// Laboratorio de Imperios, entrega 16: asistencia, tareas, encuestas y certificados. Solo administradoras.

async function en<T>(firmaId: string, ids: string[], fn: (tx: Tx, empresaId: string) => Promise<T>): Promise<{ valor?: T; error?: string }> {
  const { firma } = await accesoFirma(firmaId, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId) return { error: "Falta preparar la contabilidad de Empire." };
  if (!ids.every(esUuid)) return { error: "Eso ya no existe." };
  try {
    const valor = await conEmpresa(empresaId, (tx) => fn(tx, empresaId));
    revalidatePath(`/firma/${firmaId}/talleres`, "layout");
    return { valor };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
const dicho = (r: { error?: string }, ok: string): Estado => (r.error ? { error: r.error } : { ok });

export async function asistenciaAccion(fid: string, edicion: string, fecha: string, _: Estado, fd: FormData): Promise<Estado> {
  const presentes = fd.getAll("presente").map(String).filter(esUuid);
  return dicho(await en(fid, [edicion], (tx, e) => aula.marcarAsistencia(tx, e, edicion, fecha, presentes)), `Asistencia del ${verFecha(fecha)} guardada.`);
}

// ───── Tareas ─────
export async function guardarFormatoAccion(fid: string, taller: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, id ? [taller, id] : [taller], (tx, e) => aula.guardarFormato(tx, e, taller, id, fd)), "Tarea guardada.");
}
export async function activarFormatoAccion(fid: string, id: string, activo: boolean, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => aula.activarFormato(tx, id, activo)), activo ? "Activa otra vez." : "Inactivada.");
}
export async function asignarTareaAccion(fid: string, edicion: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [edicion], (tx, e) => aula.asignarTarea(tx, e, edicion, fd)), "Tarea asignada a todo el grupo.");
}
export async function quitarTareaAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => aula.quitarTarea(tx, id)), "Tarea quitada.");
}
export async function formarEquiposAccion(fid: string, tarea: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [tarea], (tx, e) => aula.formarEquipos(tx, e, tarea, fd)), "Equipos guardados.");
}
export async function cargarEntregaAccion(fid: string, tarea: string, quien: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [tarea], (tx, e) => aula.cargarEntrega(tx, e, tarea, quien, fd)), "Trabajo cargado.");
}
export async function calificarAccion(fid: string, entrega: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [entrega], (tx) => aula.calificar(tx, entrega, fd)), "Calificación guardada.");
}

// ───── WhatsApp y correo ─────
type Abrir = { url?: string; error?: string };

async function mensaje(fid: string, clave: string, datos: Record<string, string>): Promise<string> {
  const [p] = await db()<{ texto: string }[]>`SELECT texto FROM plantillas_mensaje WHERE firma_id = ${fid} AND clave = ${clave}`;
  return llenar(p?.texto ?? "[enlace]", datos);
}
const persona = async (tx: Tx, edicion: string, inscripcion: string) => {
  const p = (await aula.participantesDe(tx, edicion)).find((x) => x.id === inscripcion);
  if (!p) throw new aula.ErrorAula("Esa persona no está en este grupo.");
  return p;
};

export async function whatsappTareaAccion(fid: string, edicion: string, inscripcion: string, tarea: string): Promise<Abrir> {
  const r = await en(fid, [edicion, inscripcion, tarea], async (tx) => ({ p: await persona(tx, edicion, inscripcion), t: (await aula.tareasDe(tx, { id: tarea }))[0] }));
  if (r.error || !r.valor?.t) return { error: r.error ?? "Esa tarea ya no existe." };
  const { p, t } = r.valor;
  const texto = await mensaje(fid, "tarea_taller", { nombre: p.nombre.split(" ")[0], documento: t.nombre, servicio: p.taller ?? "", fecha: verFecha(t.entrega) });
  return { url: urlWhatsApp(texto, telefonoWa(p.telefono)) };
}

export async function whatsappEncuestaAccion(fid: string, edicion: string, inscripcion: string): Promise<Abrir> {
  const r = await en(fid, [edicion, inscripcion], async (tx, e) => ({ p: await persona(tx, edicion, inscripcion), token: await enc.enlaceDeEncuesta(tx, e, edicion, inscripcion) }));
  if (r.error) return { error: r.error };
  const { p, token } = r.valor!;
  const texto = await mensaje(fid, "encuesta_taller", { nombre: p.nombre.split(" ")[0], servicio: p.taller ?? "", enlace: `${await urlApp()}/encuesta/${token}` });
  return { url: urlWhatsApp(texto, telefonoWa(p.telefono)) };
}

// A todo el grupo de una vez, por correo: a quien tiene correo y no ha respondido.
export async function correoEncuestaAccion(fid: string, edicion: string, _: Estado): Promise<Estado> {
  const r = await en(fid, [edicion], async (tx, e) => {
    const respondieron = new Set((await enc.enviosDe(tx, edicion)).filter((v) => v.respondida_en).map((v) => v.inscripcion_id));
    const faltan = (await aula.participantesDe(tx, edicion)).filter((p) => !respondieron.has(p.id));
    const envios = [];
    for (const p of faltan.filter((x) => x.email)) envios.push({ p, token: await enc.enlaceDeEncuesta(tx, e, edicion, p.id) });
    return { envios, sinCorreo: faltan.length - envios.length };
  });
  if (r.error) return { error: r.error };
  const { envios, sinCorreo } = r.valor!;
  const url = await urlApp();
  let enviados = 0;
  for (const { p, token } of envios) {
    const res = await enviarConDetalle({
      para: p.email!, asunto: `Encuesta del taller «${p.taller}»`, titulo: `Hola, ${p.nombre.split(" ")[0]}`,
      parrafos: [`Le invitamos a responder la encuesta del taller «${p.taller}».`], boton: { texto: "Responder la encuesta", url: `${url}/encuesta/${token}` },
      remitente: "Laboratorio de Imperios",
    });
    if (!res.ok) return { error: `Se enviaron ${enviados}. ${res.error}` };
    enviados++;
  }
  if (!envios.length && !sinCorreo) return { ok: "Ya respondieron todos." };
  return { ok: `Correos enviados: ${enviados}.${sinCorreo ? ` A ${sinCorreo} sin correo, envíasela por WhatsApp.` : ""}` };
}

// ───── Certificados ─────
export async function generarCertificadoAccion(fid: string, edicion: string, inscripcion: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [edicion, inscripcion], (tx, e) => cert.generarCertificado(tx, e, edicion, inscripcion)), "Certificado generado.");
}
export async function quitarCertificadoAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => cert.quitarCertificado(tx, id)), "Certificado anulado. Puedes generarlo de nuevo.");
}

export async function whatsappCertificadoAccion(fid: string, edicion: string, inscripcion: string, id: string): Promise<Abrir> {
  const r = await en(fid, [edicion, inscripcion, id], async (tx) => ({ p: await persona(tx, edicion, inscripcion), token: await cert.enlaceDeCertificado(tx, id) }));
  if (r.error) return { error: r.error };
  const { p, token } = r.valor!;
  const texto = await mensaje(fid, "certificado_taller", { nombre: p.nombre.split(" ")[0], servicio: p.taller ?? "", enlace: `${await urlApp()}/cert/${token}` });
  return { url: urlWhatsApp(texto, telefonoWa(p.telefono)) };
}

export async function correoCertificadoAccion(fid: string, edicion: string, inscripcion: string, id: string, _: Estado): Promise<Estado> {
  const r = await en(fid, [edicion, inscripcion, id], async (tx) => {
    const p = await persona(tx, edicion, inscripcion);
    if (!p.email) throw new aula.ErrorAula("Esa persona no tiene correo: agrégalo en su ficha.");
    const a = await cert.archivoDeCertificado(tx, id);
    if (!a) throw new aula.ErrorAula("Ese certificado ya no existe.");
    await tx`UPDATE taller_certificados SET enviado_en = now() WHERE id = ${id} AND empresa_id = empresa_actual()`;
    return { p, a };
  });
  if (r.error) return { error: r.error };
  const { p, a } = r.valor!;
  const res = await enviarConDetalle({
    para: p.email!, asunto: `Su certificado del taller «${p.taller}»`, titulo: `Felicidades, ${p.nombre.split(" ")[0]}`,
    parrafos: [`Adjunto encontrará su certificado de participación del taller «${p.taller}».`],
    adjuntos: [{ nombre: a.nombre, contenido: Buffer.from(a.bytes), tipo: "application/pdf" }], remitente: "Laboratorio de Imperios",
  });
  return res.ok ? { ok: `Enviado a ${p.email}.` } : { error: res.error };
}

// ───── Configuración ─────
export async function guardarCertificadoAccion(fid: string, _: Estado, fd: FormData): Promise<Estado> {
  const t = (c: string) => String(fd.get(c) ?? "").trim();
  const minima = Number(t("asistencia_minima"));
  if (!Number.isInteger(minima) || minima < 0 || minima > 100) return { error: "La asistencia mínima va de 0 a 100." };
  if (!t("firma_nombre") || !t("firma_cargo")) return { error: "Escribe el nombre y el cargo de quien firma." };
  const quien = t("seguimiento");
  const imagen = async (campo: string) => {
    const a = fd.get(campo);
    if (!(a instanceof File) || !a.size) return null;
    const b = Buffer.from(await a.arrayBuffer());
    if (b.length > 1024 * 1024 || !imagenLegible("image/png", b)) throw new aula.ErrorAula("No se pudo leer la imagen. Prueba con otra foto.");
    return b;
  };
  return dicho(await en(fid, [], async (tx, e) => {
    const datos = {
      asistencia_minima: minima, firma_nombre: t("firma_nombre").slice(0, 80), firma_cargo: t("firma_cargo").slice(0, 120),
      seguimiento_usuario_id: esUuid(quien) ? quien : null,
    };
    await tx`INSERT INTO talleres_reglas ${tx({ empresa_id: e, ...datos })} ON CONFLICT (empresa_id) DO UPDATE SET ${tx(datos)}`;
    const firma = await imagen("firma"), sello = await imagen("sello");
    if (firma || fd.get("quitar_firma") === "on") await tx`UPDATE talleres_reglas SET firma_imagen = ${firma}`;
    if (sello || fd.get("quitar_sello") === "on") await tx`UPDATE talleres_reglas SET sello_imagen = ${sello}`;
  }), "Guardado.");
}

// ───── Encuestas ─────
const encuestaActual = async (tx: Tx, taller: string): Promise<enc.Encuesta> => (await enc.encuestaDe(tx, taller)) ?? { titulo: "Encuesta del taller", preguntas: [], resultados: [] };

export async function preguntaAccion(fid: string, taller: string, posicion: number | null, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [taller], async (tx, e) => {
    const q = await encuestaActual(tx, taller);
    const p = enc.limpiarPregunta(fd.get("texto"), Object.fromEntries(enc.LETRAS.map((l) => [l, fd.get(l)])));
    if (posicion === null) q.preguntas.push(p);
    else q.preguntas[posicion] = p;
    await enc.guardarEncuesta(tx, e, taller, q);
  }), "Pregunta guardada.");
}
export async function quitarPreguntaAccion(fid: string, taller: string, posicion: number, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [taller], async (tx, e) => {
    const q = await encuestaActual(tx, taller);
    q.preguntas.splice(posicion, 1);
    await enc.guardarEncuesta(tx, e, taller, q);
  }), "Pregunta quitada.");
}
export async function resultadoAccion(fid: string, taller: string, letra: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [taller], async (tx, e) => {
    const q = await encuestaActual(tx, taller);
    const otros = q.resultados.filter((r) => r.letra !== letra);
    if (String(fd.get("nombre") ?? "").trim()) otros.push(enc.limpiarResultado(letra, fd.get("nombre"), fd.get("descripcion"), fd.get("acciones")));
    await enc.guardarEncuesta(tx, e, taller, { ...q, resultados: otros.sort((a, b) => a.letra.localeCompare(b.letra)) });
  }), "Resultado guardado.");
}

// Carga masiva desde la plantilla de Excel: reemplaza las preguntas y los resultados de este taller.
export async function subirEncuestaAccion(fid: string, taller: string, _: Estado, fd: FormData): Promise<Estado> {
  const archivo = fd.get("archivo");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elige el archivo de Excel." };
  if (archivo.size > aula.MAXIMO_TALLER) return { error: "El archivo pasa de 4 MB." };
  let leido: enc.Encuesta;
  try {
    const ExcelJS = (await import("exceljs")).default;
    const libro = new ExcelJS.Workbook();
    await libro.xlsx.load(Buffer.from(await archivo.arrayBuffer()) as never);
    const filas = (nombre: string) => {
      const h = libro.getWorksheet(nombre);
      if (!h) throw new aula.ErrorAula(`El archivo no tiene la hoja «${nombre}». Usa la plantilla.`);
      const r: string[][] = [];
      h.eachRow((f, n) => { if (n > 1) r.push([1, 2, 3, 4, 5, 6].map((c) => String(f.getCell(c).text ?? "").trim())); });
      return r.filter((x) => x.some(Boolean));
    };
    leido = {
      titulo: "Encuesta del taller",
      preguntas: filas("Preguntas").map(([texto, A, B, C, D, E]) => enc.limpiarPregunta(texto, { A, B, C, D, E })),
      resultados: filas("Resultados").map(([letra, nombre, descripcion, acciones]) => enc.limpiarResultado(letra, nombre, descripcion, acciones)),
    };
    if (!leido.preguntas.length) throw new aula.ErrorAula("El archivo no trae preguntas.");
  } catch (e) {
    return { error: e instanceof aula.ErrorAula ? e.message : "No se pudo leer el Excel. Usa la plantilla." };
  }
  return dicho(await en(fid, [taller], async (tx, e) => {
    const q = await encuestaActual(tx, taller);
    await enc.guardarEncuesta(tx, e, taller, { ...leido, titulo: q.titulo });
  }), `Carga lista. Preguntas: ${leido.preguntas.length}. Resultados: ${leido.resultados.length}.`);
}

