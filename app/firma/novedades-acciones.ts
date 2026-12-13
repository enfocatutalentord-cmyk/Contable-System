"use server";

import { cambiarEntrega, ErrorFormulario } from "@/lib/formularios";
import { traerSubidas } from "@/lib/subidas";
import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorExpediente, guardarArchivos, leerArchivos } from "@/lib/expediente";
import { hoyISO, verFecha } from "@/lib/montos";
import { cambiarFecha, correrSolicitud, correrTramite, ErrorNovedad, leerComentario, leerContacto, textoConDias } from "@/lib/novedades";
import { feriadosDe } from "@/lib/tramites";
import type { Estado } from "../acciones-cuenta";

// Ajustes del 11-dic-2026, entrega 3: comentarios, días extra, constancias y persona de contacto de trámites y solicitudes.

type De = "tramite" | "solicitud";
const DONDE = { tramite: { tabla: "tramites", pestana: "/expediente" }, solicitud: { tabla: "solicitudes", pestana: "/solicitudes" } } as const;
const fallo = (e: unknown): Estado => ({ error: e instanceof ErrorNovedad || e instanceof ErrorExpediente ? e.message : mensajeError(e) });

async function permiso(de: De, empresaId: string, id: string) {
  if (!(de in DONDE) || !esUuid(empresaId) || !esUuid(id)) throw new ErrorNovedad("No existe.");
  return exigirPermiso(empresaId, "registrar", DONDE[de].pestana);
}
const refrescar = (firmaId: string) => { revalidatePath(`/firma/${firmaId}`, "layout"); revalidatePath("/e/[id]", "layout"); };

export async function comentarAccion(de: De, empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await permiso(de, empresaId, id);
  await traerSubidas(fd, usuario.id);
  let fecha: string | null = null;
  try {
    const c = leerComentario(fd);
    const hoy = hoyISO();
    const feriados = await feriadosDe(empresa.firma_id);
    await conEmpresa(empresaId, async (tx) => {
      const [hay] = await tx`SELECT 1 FROM ${tx(DONDE[de].tabla)} WHERE id = ${id}`;
      if (!hay) throw new ErrorNovedad("Ya no existe.");
      if (c.dias) fecha = de === "tramite" ? await correrTramite(tx, id, c.dias, feriados) : await correrSolicitud(tx, id, c.dias, feriados, hoy);
      const texto = textoConDias(c.texto, c.dias, fecha).slice(0, 1000);
      if (de === "tramite") await tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por) VALUES (${empresaId}, ${id}, ${hoy}, ${texto}, ${usuario.id})`;
      else await tx`INSERT INTO notas_solicitud (empresa_id, solicitud_id, fecha, texto, creado_por) VALUES (${empresaId}, ${id}, ${hoy}, ${texto}, ${usuario.id})`;
      const archivos = await leerArchivos(fd, "archivo", 3);
      await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos, entidad: de, entidadId: id, carpeta: null, anio: null, descripcion: c.texto.slice(0, 120) });
    });
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresa.firma_id);
  return { ok: fecha ? `Comentario guardado. La entrega pasó al ${verFecha(fecha)}.` : "Comentario guardado." };
}

export async function fechaSolicitudAccion(empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await permiso("solicitud", empresaId, id);
  const fecha = String(fd.get("fecha") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) return { error: "Elige la fecha de entrega." };
  try {
    const feriados = await feriadosDe(empresa.firma_id);
    await conEmpresa(empresaId, async (tx) => {
      const antes = await cambiarFecha(tx, id, fecha, feriados);
      if (antes === fecha) throw new ErrorNovedad("Esa ya es la fecha de entrega.");
      const texto = `Fecha de entrega: ${antes ? `${verFecha(antes)} a ` : ""}${verFecha(fecha)}.`;
      await tx`INSERT INTO notas_solicitud (empresa_id, solicitud_id, fecha, texto, creado_por) VALUES (${empresaId}, ${id}, ${hoyISO()}, ${texto}, ${usuario.id})`;
    });
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresa.firma_id);
  return { ok: "Fecha de entrega cambiada." };
}

export async function contactoAccion(de: De, empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { empresa } = await permiso(de, empresaId, id);
  try {
    const c = leerContacto(fd);
    await conEmpresa(empresaId, (tx) => tx`UPDATE ${tx(DONDE[de].tabla)} SET contacto_nombre = ${c.nombre}, contacto_telefono = ${c.telefono} WHERE id = ${id}`);
  } catch (e) {
    return fallo(e);
  }
  refrescar(empresa.firma_id);
  return { ok: "Contacto guardado." };
}

export async function entregaRealizadaAccion(empresaId: string, id: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await permiso("solicitud", empresaId, id);
  const fecha = String(fd.get("fecha") ?? "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) return { error: "Elige la fecha." };
  try {
    await conEmpresa(empresaId, async (tx) => {
      const antes = await cambiarEntrega(tx, id, fecha, hoyISO());
      await tx`INSERT INTO notas_solicitud (empresa_id, solicitud_id, fecha, texto, creado_por)
               VALUES (${empresaId}, ${id}, ${hoyISO()}, ${`Fecha en que se entregó: ${verFecha(antes)} a ${verFecha(fecha)}.`}, ${usuario.id})`;
    });
  } catch (e) {
    if (e instanceof ErrorFormulario) return { error: e.message };
    return fallo(e);
  }
  refrescar(empresa.firma_id);
  return { ok: "Fecha corregida." };
}
