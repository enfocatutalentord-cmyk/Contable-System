"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa, mensajeError, type Tx } from "@/lib/db";
import * as t from "@/lib/talleres";
import type { Estado } from "../acciones-cuenta";

// Laboratorio de Imperios (fase 3, entrega 14). Solo administradoras.

// Corre un cambio en Empire. `ids` son los identificadores que llegan de la pantalla: si alguno no es válido, no se toca nada.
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
const ruta = (fid: string) => `/firma/${fid}/talleres`;
const dicho = (r: { error?: string }, ok: string): Estado => (r.error ? { error: r.error } : { ok });

export async function guardarTallerAccion(fid: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const r = await en(fid, id ? [id] : [], (tx, e) => t.guardarTaller(tx, e, id, fd));
  if (r.error) return { error: r.error };
  if (!id) redirect(`${ruta(fid)}/configuracion?creado=1`);
  return { ok: "Guardado." };
}
export async function activarTallerAccion(fid: string, id: string, activo: boolean, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => t.activarTaller(tx, id, activo)), activo ? "Activo otra vez." : "Inactivado.");
}
export async function eliminarTallerAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  const r = await en(fid, [id], (tx) => t.eliminarTaller(tx, id));
  if (r.error) return { error: r.error };
  redirect(`${ruta(fid)}/configuracion`);
}
export async function guardarReglasAccion(fid: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [], (tx, e) => t.guardarReglas(tx, e, fd)), "Reglas guardadas.");
}

export async function crearEdicionAccion(fid: string, _: Estado, fd: FormData): Promise<Estado> {
  const taller = String(fd.get("taller") ?? "");
  if (!taller) return { error: "Elige el taller." };
  const r = await en(fid, [taller], (tx, e) => t.crearEdicion(tx, e, taller, fd));
  if (r.error) return { error: r.error };
  redirect(`${ruta(fid)}/edicion/${r.valor}`);
}
export async function guardarEdicionAccion(fid: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [id], (tx, e) => t.guardarEdicion(tx, e, id, fd)), "Guardado.");
}
export async function estadoEdicionAccion(fid: string, id: string, estado: "programado" | "abierto" | "cancelado", _: Estado): Promise<Estado> {
  const dichos = { programado: "Volvió a programado.", abierto: "Inscripciones abiertas.", cancelado: "Edición cancelada." };
  if (!(estado in dichos)) return { error: "Estado no válido." };
  return dicho(await en(fid, [id], (tx) => t.cambiarEstadoEdicion(tx, id, estado)), dichos[estado]);
}
export async function eliminarEdicionAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  const r = await en(fid, [id], (tx) => t.eliminarEdicion(tx, id));
  if (r.error) return { error: r.error };
  redirect(ruta(fid));
}

export async function guardarCostosAccion(fid: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [id], (tx, e) => t.guardarCostos(tx, e, id, fd)), "Presupuesto guardado.");
}
export async function partirDelExcelAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx, e) => t.partirDelExcel(tx, e, id)), "Se agregaron las líneas del formato.");
}
export async function copiarAnteriorAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx, e) => t.copiarAnterior(tx, e, id)), "Copiado de la edición anterior.");
}

export async function guardarRolAccion(fid: string, id: string | null, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, id ? [id] : [], (tx, e) => t.guardarRol(tx, e, id, fd)), "Rol guardado.");
}
export async function eliminarRolAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => t.eliminarRol(tx, id)), "Rol eliminado.");
}
export async function agregarPersonaAccion(fid: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [], (tx, e) => t.agregarPersona(tx, e, fd)), "Persona agregada.");
}
export async function quitarPersonaAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => t.quitarPersona(tx, id)), "Quitada.");
}
export async function reactivarPersonaAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], (tx) => t.reactivarPersona(tx, id)), "Activa otra vez.");
}
export async function asignarPersonaAccion(fid: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const persona = String(fd.get("persona") ?? "");
  if (!persona) return { error: "Elige una persona del equipo." };
  return dicho(await en(fid, [id, persona], (tx, e) => t.asignarPersona(tx, e, id, persona)), "Agregada a la edición.");
}
export async function sacarDeEdicionAccion(fid: string, id: string, persona: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id, persona], (tx) => t.sacarDeEdicion(tx, id, persona)), "Fuera de esta edición.");
}
