"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { agregarEmpleado, anotarEvento, cambiarEmpleado, leerDatosEmpleado, marcarSalida, reingresar } from "@/lib/empleados-gestion";
import type { Estado } from "../acciones-cuenta";

// Reconstrucción · entrega 8a: empleados de un cliente y su cronología. Llevan sueldos: todo pide el permiso «empresa» del cliente (el que da ver la
// ficha completa), igual que ver los sueldos en la ficha y en nómina. Nada se borra: quien se va queda como «salió».
async function entrar(firmaId: string, empresaId: string, empleadoId?: string): Promise<string | null> {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return "Los empleados de los clientes son del equipo de la firma.";
  if (!esUuid(empresaId) || (empleadoId !== undefined && !esUuid(empleadoId))) return "Elige el cliente.";
  const { empresa } = await exigirPermiso(empresaId, "empresa");
  if (empresa.firma_id !== firmaId) return "Ese cliente no es de esta firma.";
  return null;
}

async function hacer(firmaId: string, empresaId: string, ok: string, fn: Parameters<typeof conEmpresa<void>>[1], empleadoId?: string): Promise<Estado> {
  const no = await entrar(firmaId, empresaId, empleadoId);
  if (no) return { error: no };
  try {
    await conEmpresa(empresaId, fn);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/empleados`);
  return { ok };
}

export async function agregarEmpleadoAccion(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  return hacer(firmaId, empresaId, "Empleado agregado.", async (tx) => { await agregarEmpleado(tx, empresaId, leerDatosEmpleado(fd)); });
}

export async function cambiarEmpleadoAccion(firmaId: string, empresaId: string, empleadoId: string, _: Estado, fd: FormData): Promise<Estado> {
  return hacer(firmaId, empresaId, "Cambios guardados. Lo que cambió quedó en su cronología.", async (tx) => { await cambiarEmpleado(tx, empleadoId, leerDatosEmpleado(fd)); }, empleadoId);
}

export async function salidaAccion(firmaId: string, empresaId: string, empleadoId: string, _: Estado, fd: FormData): Promise<Estado> {
  return hacer(firmaId, empresaId, "Salida anotada. Queda en su historia; no se borró.", (tx) => marcarSalida(tx, empleadoId, fd), empleadoId);
}

export async function reingresoAccion(firmaId: string, empresaId: string, empleadoId: string, _: Estado, fd: FormData): Promise<Estado> {
  return hacer(firmaId, empresaId, "Volvió a ingresar.", (tx) => reingresar(tx, empleadoId, fd), empleadoId);
}

export async function anotarAccion(firmaId: string, empresaId: string, empleadoId: string, _: Estado, fd: FormData): Promise<Estado> {
  return hacer(firmaId, empresaId, "Anotado en su cronología.", (tx) => anotarEvento(tx, empresaId, empleadoId, fd), empleadoId);
}
