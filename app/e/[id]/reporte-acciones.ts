"use server";

import { revalidatePath } from "next/cache";
import { exigirPermiso } from "@/lib/acceso";
import { pedirAccion } from "@/lib/aprobaciones";
import { bitacora } from "@/lib/asientos";
import { conEmpresa, mensajeError, type Tx } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { generarReporte } from "@/lib/reporte-generar";
import { actividadesDelMes, leerIncluir } from "@/lib/reporte-mensual";
import type { Estado } from "../../acciones-cuenta";

// El reporte mensual. Rediseño, entrega 8: sin cadena de revisión; se genera el PDF (quien puede «registrar») y se envía. La aprobación
// previa es opcional.

const PERIODO = /^\d{4}(0[1-9]|1[0-2])$/;
class ErrorReporte extends Error {}

async function fila(tx: Tx, empresaId: string, periodo: string) {
  await tx`INSERT INTO reportes_mensuales (empresa_id, periodo) VALUES (${empresaId}, ${periodo}) ON CONFLICT (empresa_id, periodo) DO NOTHING`;
  const [r] = await tx<{ id: string; estado: string }[]>`SELECT id, estado FROM reportes_mensuales WHERE periodo = ${periodo} FOR UPDATE`;
  return r;
}

async function correr(empresaId: string, periodo: string, fn: (tx: Tx) => Promise<void>, ok: string): Promise<Estado> {
  if (!PERIODO.test(periodo)) return { error: "Período no válido." };
  try {
    await conEmpresa(empresaId, fn);
  } catch (e) {
    return { error: e instanceof ErrorReporte ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/bitacora/reporte`);
  return { ok };
}

export async function guardarNotasReporte(empresaId: string, periodo: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bitacora");
  const notas = String(fd.get("notas") ?? "").trim().slice(0, 3000) || null;
  return correr(empresaId, periodo, async (tx) => {
    const r = await fila(tx, empresaId, periodo);
    if (r.estado === "aprobado" || r.estado === "enviado") throw new ErrorReporte("El reporte ya está aprobado: para cambiar las notas, quita la aprobación.");
    await tx`UPDATE reportes_mensuales SET notas = ${notas}, preparado_por = ${usuario.id}, preparado_en = now() WHERE id = ${r.id}`;
  }, "Notas guardadas.");
}

// Qué secciones lleva el PDF del cliente (P2e.2): se elige mientras el reporte no esté aprobado.
export async function guardarSeccionesReporte(empresaId: string, periodo: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bitacora");
  const incluir = leerIncluir(fd);
  return correr(empresaId, periodo, async (tx) => {
    const r = await fila(tx, empresaId, periodo);
    if (r.estado === "aprobado" || r.estado === "enviado") throw new ErrorReporte("El reporte ya está aprobado: para cambiar lo que lleva, quita la aprobación.");
    await tx`UPDATE reportes_mensuales SET incluir = ${incluir}, preparado_por = ${usuario.id}, preparado_en = now() WHERE id = ${r.id}`;
  }, "Listo: el PDF llevará solo lo marcado.");
}

// Qué actividades van al cliente (rediseño, entrega 8): se elige mientras el PDF no esté generado.
export async function guardarActividadesReporte(empresaId: string, periodo: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bitacora");
  const marcadas = new Set(fd.getAll("actividad").map(String));
  return correr(empresaId, periodo, async (tx) => {
    const r = await fila(tx, empresaId, periodo);
    if (r.estado === "aprobado" || r.estado === "enviado") throw new ErrorReporte("El PDF ya está generado: para cambiar lo que lleva, pulsa «Volver a generar».");
    const excluidas = (await actividadesDelMes(tx, periodo)).filter((a) => !marcadas.has(a.clave)).map((a) => a.clave);
    await tx`UPDATE reportes_mensuales SET excluidas = ${excluidas}, preparado_por = ${usuario.id}, preparado_en = now() WHERE id = ${r.id}`;
  }, "Listo: el PDF llevará solo lo marcado.");
}

// «Generar PDF» guarda el reporte tal como está ahora; desde ahí el PDF y el enlace muestran exactamente eso.
export async function aprobarReporte(empresaId: string, periodo: string): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/bitacora");
  return correr(empresaId, periodo, async (tx) => {
    if (!(await generarReporte(tx, empresaId, periodo, usuario.id, hoyISO()))) throw new ErrorReporte("El PDF de ese mes ya está generado.");
  }, "PDF generado: ya se puede enviar.");
}

// Opcional: que alguien más lo apruebe antes de generarlo. Al aprobarlo en «Por aprobar», se genera.
export async function enviarReporteAAprobacion(empresaId: string, periodo: string, _: Estado): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/bitacora");
  return correr(empresaId, periodo, async (tx) => {
    const titulo = `Generar el reporte mensual de ${empresa.nombre} (${periodo.slice(4)}/${periodo.slice(0, 4)})`;
    const [ya] = await tx`SELECT 1 FROM aprobaciones WHERE tipo = 'accion' AND estado = 'pendiente' AND titulo = ${titulo}`;
    if (ya) throw new ErrorReporte("Ese reporte ya está esperando aprobación.");
    await pedirAccion(tx, { empresaId, usuarioId: usuario.id, accion: "aprobarReporte", args: [periodo], titulo });
    await bitacora(tx, empresaId, usuario.id, "aprobacion_solicitada", { tipo: "accion", accion: "aprobarReporte" });
  }, "Enviado a aprobación: el PDF se genera cuando lo aprueben en «Por aprobar».");
}

export async function quitarAprobacion(empresaId: string, periodo: string): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/bitacora");
  return correr(empresaId, periodo, async (tx) => {
    const r = await fila(tx, empresaId, periodo);
    if (r.estado !== "aprobado" && r.estado !== "enviado") throw new ErrorReporte("El PDF todavía no está generado.");
    await tx`UPDATE reportes_mensuales SET estado = 'revisado', datos = NULL, huella = NULL, aprobado_por = NULL, aprobado_en = NULL, enviado_en = NULL
             WHERE id = ${r.id}`;
    await tx`UPDATE enlaces_documento SET revocado_en = now() WHERE tipo = 'reporte' AND ref_id = ${r.id} AND revocado_en IS NULL`;
  }, "Listo: ya se puede cambiar y volver a generar (el enlace que se había enviado dejó de funcionar).");
}
