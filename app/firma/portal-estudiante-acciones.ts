"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { conEmpresa, mensajeError, type Tx } from "@/lib/db";
import { urlApp } from "@/lib/enlaces";
import { telefonoWa, urlWhatsApp } from "@/lib/mensajes";
import { verMonto } from "@/lib/montos";
import { cobrarTaller } from "@/lib/talleres-inscripciones";
import * as portal from "@/lib/talleres-portal";
import type { Estado } from "../acciones-cuenta";

// Laboratorio de Imperios, entrega 18a: el enlace del estudiante, sus avisos de pago, el código de asistencia y los materiales.

async function en<T>(firmaId: string, ids: string[], fn: (tx: Tx, empresaId: string, usuarioId: string) => Promise<T>): Promise<{ valor?: T; error?: string }> {
  const { firma, usuario } = await accesoFirma(firmaId, true, true);
  const empresaId = firma.empresa_propia_id;
  if (!empresaId) return { error: "Falta preparar la contabilidad de Empire." };
  if (!ids.every(esUuid)) return { error: "Eso ya no existe." };
  try {
    const valor = await conEmpresa(empresaId, (tx) => fn(tx, empresaId, usuario.id));
    revalidatePath(`/firma/${firmaId}/talleres`, "layout");
    return { valor };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
const dicho = (r: { error?: string }, ok: string): Estado => (r.error ? { error: r.error } : { ok });

export async function whatsappEnlaceAccion(fid: string, contacto: string): Promise<{ url?: string; error?: string }> {
  const r = await en(fid, [contacto], async (tx, e) => {
    const token = await portal.crearEnlace(tx, e, contacto);
    const [c] = await tx<{ nombre: string; telefono: string | null }[]>`SELECT nombre, telefono FROM taller_contactos WHERE id = ${contacto}`;
    return { c, token };
  });
  if (r.error) return { error: r.error };
  const { c, token } = r.valor!;
  const texto = `Hola, ${c.nombre.split(" ")[0]}. Este es su enlace personal de Laboratorio de Imperios: ahí ve su taller, sus pagos, materiales, tareas y certificado. No lo comparta.\n${await urlApp()}/estudiante/${token}`;
  return { url: urlWhatsApp(texto, telefonoWa(c.telefono)) };
}
export async function copiarEnlaceAccion(fid: string, contacto: string, _: Estado): Promise<Estado> {
  const r = await en(fid, [contacto], (tx, e) => portal.crearEnlace(tx, e, contacto));
  return r.error ? { error: r.error } : { ok: `Enlace (cópielo y envíelo): ${await urlApp()}/estudiante/${r.valor}` };
}
export async function quitarEnlaceAccion(fid: string, contacto: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [contacto], async (tx) => { await portal.quitarEnlace(tx, contacto); }), "El enlace dejó de servir.");
}

// Confirmar registra el cobro de siempre (factura, recibo y asiento) en la misma transacción: si algo falla, el aviso sigue pendiente.
export async function confirmarPagoAccion(fid: string, aviso: string, _: Estado, fd: FormData): Promise<Estado> {
  const cuenta = String(fd.get("cuenta") ?? "");
  if (!esUuid(cuenta)) return { error: "Elige el banco o la caja donde entró el dinero." };
  const r = await en(fid, [aviso], async (tx, empresaId, usuarioId) => {
    const a = await portal.resolverAviso(tx, aviso, "confirmado");
    return cobrarTaller(tx, {
      empresaId, usuarioId, inscripcionId: a.inscripcion_id, edicionId: null, precio: "", monto: a.monto, fecha: a.fecha, forma: "transferencia",
      cuentaId: cuenta, referencia: a.referencia, comprobante: String(fd.get("comprobante") ?? ""), aLaEmpresa: false,
    });
  });
  if (r.error) return { error: r.error };
  return { ok: `Confirmado: factura ${r.valor!.ncf} y recibo ${r.valor!.recibo}. ${r.valor!.saldo === "0.00" ? "Quedó pagado completo." : `Le faltan RD$${verMonto(r.valor!.saldo)}.`}` };
}
export async function rechazarPagoAccion(fid: string, aviso: string, _: Estado, fd: FormData): Promise<Estado> {
  const motivo = String(fd.get("motivo") ?? "").trim();
  if (motivo.length < 3) return { error: "Escribe por qué (el estudiante lo ve)." };
  return dicho(await en(fid, [aviso], async (tx) => { await portal.resolverAviso(tx, aviso, "rechazado", motivo); }), "Quedó como no confirmado.");
}

export async function codigoAccion(fid: string, edicion: string, _: Estado): Promise<Estado> {
  const r = await en(fid, [edicion], (tx, e) => portal.codigoDeHoy(tx, e, edicion));
  return r.error ? { error: r.error } : { ok: `Código de hoy: ${r.valor}` };
}
export async function agregarMaterialAccion(fid: string, edicion: string, _: Estado, fd: FormData): Promise<Estado> {
  return dicho(await en(fid, [edicion], (tx, e) => portal.agregarMaterial(tx, e, edicion, fd)), "Material agregado: ya lo ven los participantes.");
}
export async function quitarMaterialAccion(fid: string, id: string, _: Estado): Promise<Estado> {
  return dicho(await en(fid, [id], async (tx) => { await portal.quitarMaterial(tx, id); }), "Quitado.");
}
