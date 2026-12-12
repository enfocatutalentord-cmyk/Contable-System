"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { conEmpresa, mensajeError } from "@/lib/db";
import { aCentavos, deCentavos, hoyISO, leerMonto, verFecha } from "@/lib/montos";
import { ErrorPrecio, ponerPrecio, quitarPrecio } from "@/lib/precios-cliente";
import type { Estado } from "@/app/acciones-cuenta";

const SOLO = "Los precios de los clientes los ponen las administradoras.";

export async function ponerPrecioAccion(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, adminFirma } = await exigirPermiso(empresaId, "registrar", "/igualas");
  if (!adminFirma) return { error: SOLO };
  const clientes = fd.getAll("cliente").map(String).filter(esUuid);
  const categoria = String(fd.get("categoria") ?? "") || null;
  const texto = String(fd.get("monto") ?? "").trim();
  const monto = texto ? leerMonto(texto) : null;
  if (texto && monto === null) return { error: "El monto de la iguala no es válido." };
  const hasta = String(fd.get("hasta") ?? "");
  let sinIguala = 0;
  try {
    sinIguala = (await conEmpresa(empresaId, async (tx) => {
      const r = await ponerPrecio(tx, { clientes, categoria, monto: monto === null ? null : deCentavos(aCentavos(monto)), hasta, hoy: hoyISO() });
      await bitacora(tx, empresaId, usuario.id, "precio_temporal", { clientes: clientes.length, categoria, monto, hasta });
      return r;
    })).sinIguala;
  } catch (e) {
    return { error: e instanceof ErrorPrecio ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/igualas`, "layout");
  return { ok: `Listo: rige hasta el ${verFecha(hasta)} y después vuelve solo a lo normal.${sinIguala ? ` ${sinIguala} sin iguala activa: a esos no se les puso el monto.` : ""}` };
}

export async function quitarPrecioAccion(empresaId: string, clienteId: string, _: Estado, __: FormData): Promise<Estado> {
  const { usuario, adminFirma } = await exigirPermiso(empresaId, "registrar", "/igualas");
  if (!adminFirma) return { error: SOLO };
  if (!esUuid(clienteId)) return { error: "Ese cliente no existe." };
  await conEmpresa(empresaId, async (tx) => {
    await quitarPrecio(tx, clienteId);
    await bitacora(tx, empresaId, usuario.id, "precio_temporal_quitado", { cliente: clienteId });
  });
  revalidatePath(`/e/${empresaId}/igualas`, "layout");
  return { ok: "Volvió a lo normal." };
}
