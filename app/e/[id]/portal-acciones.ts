"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoEmpresa, esUuid, exigirPermiso } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { conEmpresa, mensajeError } from "@/lib/db";
import { nuevoToken } from "@/lib/mensajes-db";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import * as portal from "@/lib/portal-cliente";
import { traerSubidas } from "@/lib/subidas";
import type { Estado } from "../../acciones-cuenta";

// Fase 3, entrega 18b: lo que hace el cliente desde su aplicación, y la firma confirmando los pagos que avisan.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

const fallo = (e: unknown): Estado => {
  if (e && typeof e === "object" && "digest" in e) throw e; // redirecciones
  return { error: e instanceof ErrorContable ? e.message : mensajeError(e) };
};

async function accesoCliente(empresaId: string) {
  const a = await accesoEmpresa(empresaId);
  if (a.supervision || !a.paraClientes) redirect(`/e/${empresaId}`);
  return a;
}
// Ver dinero y firmar: solo los accesos del cliente que pueden descargar.
async function accesoCompleto(empresaId: string) {
  const a = await accesoCliente(empresaId);
  if (!puede(a.permisos, "exportar")) redirect(`/e/${empresaId}`);
  return a;
}

export async function pedirCitaAccion(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await accesoCliente(empresaId);
  const [fecha = "", hora = ""] = texto(fd, "turno").split("|");
  try {
    await portal.pedirCita({
      firmaId: empresa.firma_id, empresaId, usuarioId: usuario.id, nombre: usuario.nombre, hoy: hoyISO(), fecha, hora,
      modalidad: texto(fd, "modalidad"), motivo: texto(fd, "motivo"), telefono: texto(fd, "telefono") || null,
    });
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: "Tu cita quedó anotada." };
}

export async function cancelarMiCitaAccion(empresaId: string, citaId: string, _: Estado): Promise<Estado> {
  await accesoCliente(empresaId);
  if (!esUuid(citaId)) return { error: "Esa cita no existe." };
  try {
    await portal.cancelarMiCita(empresaId, citaId, hoyISO());
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: "Cita cancelada." };
}

export async function firmarDesdeApp(empresaId: string, solicitudId: string, _: Estado): Promise<Estado> {
  const { usuario } = await accesoCompleto(empresaId);
  if (!esUuid(solicitudId)) return { error: "Ese documento no existe." };
  const token = nuevoToken();
  try {
    await conEmpresa(empresaId, (tx) => portal.abrirParaFirmar(tx, { empresaId, solicitudId, usuarioId: usuario.id, token }));
  } catch (e) {
    return fallo(e);
  }
  redirect(`/firmar/${token}`);
}

export async function avisarPagoAccion(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoCompleto(empresaId);
  const monto = leerMonto(texto(fd, "monto"));
  if (monto === null) return { error: "Escribe cuánto pagaste." };
  try {
    const e = await portal.clienteEnEmpire(empresaId);
    if (!e) return { error: "Todavía no tienes una cuenta de facturación con la firma." };
    await traerSubidas(fd);
    const f = fd.get("voucher");
    const voucher = f instanceof File && f.size > 0 ? { nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) } : null;
    await conEmpresa(e.propia, (tx) => portal.avisarPago(tx, e, {
      usuarioId: usuario.id, hoy: hoyISO(), monto: aCentavos(monto), fecha: texto(fd, "fecha"), referencia: texto(fd, "referencia") || null, voucher,
    }));
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: "Recibimos tu comprobante. Tu saldo baja cuando lo confirmemos." };
}

// ───── La firma ─────

export async function resolverPagoAvisadoAccion(propiaId: string, avisoId: string, que: "registrar" | "ya_registrado" | "rechazar", _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, paraClientes } = await exigirPermiso(propiaId, "contabilizar", "/cobros");
  if (paraClientes) return { error: "Esto lo hace el equipo de la firma." };
  if (!esUuid(avisoId)) return { error: "Ese aviso no existe." };
  const forma = texto(fd, "forma_pago"), cuenta = texto(fd, "cuenta_destino");
  if (que === "registrar" && !["transferencia", "efectivo", "cheque", "tarjeta", "otro"].includes(forma)) return { error: "Elige cómo pagó." };
  if (que === "registrar" && !esUuid(cuenta)) return { error: "Elige la cuenta donde entró el dinero." };
  let numero: number | null;
  try {
    ({ numero } = await conEmpresa(propiaId, (tx) => portal.resolverPagoAvisado(tx, {
      empresaId: propiaId, usuarioId: usuario.id, avisoId, que, forma, cuentaId: cuenta || null, motivo: texto(fd, "motivo"),
    })));
  } catch (e) {
    return fallo(e);
  }
  revalidatePath(`/e/${propiaId}`, "layout");
  if (numero !== null) redirect(`/e/${propiaId}/cobros/${numero}?nuevo=1`);
  return { ok: que === "rechazar" ? "Quedó como no confirmado." : "Aviso cerrado." };
}
