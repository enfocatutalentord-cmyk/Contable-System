"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { autorizaPresupuesto, conEmpresa, mensajeError, type Tx } from "@/lib/db";
import { aCentavos, leerMonto } from "@/lib/montos";
import { ajustarPersonal, anotarPersonal, crearCuentaPersonal, fijarSueldo, quitarMovimientoPersonal, transferir } from "@/lib/personal";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

// Fase 2, entrega 5: lo personal de la dueña y «Transferir». Solo quien administra y ve el negocio, como el presupuesto.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof Error && !("code" in e) ? e.message : mensajeError(e));

async function enPropia(firmaId: string, hacer: (tx: Tx, empresaId: string, usuarioId: string) => Promise<string>): Promise<Estado> {
  try {
    const { usuario, firma } = await accesoFirma(firmaId, true, true);
    const empresaId = firma.empresa_propia_id;
    if (!empresaId) return { error: "Primero elige la empresa que factura en Contabilidad." };
    const ok = await conEmpresa(empresaId, (tx) => hacer(tx, empresaId, usuario.id));
    revalidatePath(`/e/${empresaId}`, "layout");
    revalidatePath(`/firma/${firmaId}/empire`, "layout");
    return { ok };
  } catch (e) {
    return { error: msg(e) };
  }
}

function montoDe(fd: FormData, campo = "monto", vacio = "") {
  const v = leerMonto(texto(fd, campo) || vacio);
  if (v === null) throw new Error("Revisa el monto.");
  return aCentavos(v);
}
function fechaDe(fd: FormData) {
  const f = texto(fd, "fecha");
  if (!fechaValida(f)) throw new Error("La fecha no es válida.");
  return f;
}

export async function crearCuentaPersonalAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  return enPropia(firmaId, async (tx, empresaId, usuarioId) => {
    await crearCuentaPersonal(tx, empresaId, usuarioId, {
      nombre: texto(fd, "nombre"), banco: texto(fd, "banco"), numero: texto(fd, "numero"), paraQue: texto(fd, "para_que"),
      saldo: montoDe(fd, "saldo", "0"), fecha: fechaDe(fd),
    });
    return "Cuenta personal agregada.";
  });
}

export async function anotarPersonalAccion(firmaId: string, cuentaId: string, _: Estado, fd: FormData): Promise<Estado> {
  return enPropia(firmaId, async (tx, empresaId, usuarioId) => {
    await anotarPersonal(tx, empresaId, usuarioId, { cuentaId, fecha: fechaDe(fd), monto: montoDe(fd), entra: texto(fd, "sentido") === "entra", concepto: texto(fd, "concepto") });
    return "Anotado.";
  });
}

export async function ajustarPersonalAccion(firmaId: string, cuentaId: string, _: Estado, fd: FormData): Promise<Estado> {
  return enPropia(firmaId, async (tx, empresaId, usuarioId) => {
    await ajustarPersonal(tx, empresaId, usuarioId, { cuentaId, fecha: fechaDe(fd), saldoBanco: montoDe(fd, "saldo") });
    return "Saldo ajustado.";
  });
}

export async function quitarPersonalAccion(firmaId: string, id: string, _: Estado): Promise<Estado> {
  return enPropia(firmaId, async (tx) => {
    if (!esUuid(id)) throw new Error("El movimiento no existe.");
    await quitarMovimientoPersonal(tx, id);
    return "Movimiento quitado.";
  });
}

export async function fijarSueldoAccion(firmaId: string, anio: number, mes: number, _: Estado, fd: FormData): Promise<Estado> {
  return enPropia(firmaId, async (tx, empresaId) => {
    await fijarSueldo(tx, empresaId, anio, mes, montoDe(fd));
    return "Sueldo guardado en el presupuesto, desde este mes hasta diciembre.";
  });
}

export async function transferirAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const tipo = texto(fd, "tipo");
  return enPropia(firmaId, async (tx, empresaId, usuarioId) => {
    await autorizaPresupuesto(tx, true, fd);
    const meta = texto(fd, "meta");
    const hecho = await transferir(tx, empresaId, usuarioId, {
      tipo: tipo === "sueldo" || tipo === "ahorro" ? tipo : "cuentas", origen: texto(fd, "origen"), destino: texto(fd, "destino"),
      monto: montoDe(fd), fecha: fechaDe(fd), referencia: texto(fd, "referencia").slice(0, 80) || null, metaId: esUuid(meta) ? meta : null,
    });
    await bitacora(tx, empresaId, usuarioId, "salida_registrada", { desde: "transferir", tipo });
    return hecho;
  });
}
