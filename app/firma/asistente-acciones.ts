"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma } from "@/lib/acceso";
import { cargarServiciosDeArranque, cargarTiposDeArranque } from "@/lib/asistente";
import { conEmpresa, mensajeError } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import type { Estado } from "../acciones-cuenta";

// Plantillas de arranque (fase 2, entrega 13c). Solo administradoras; no pisan nada que ya exista.
export async function cargarServiciosAccion(firmaId: string, _: Estado): Promise<Estado> {
  const { firma } = await accesoFirma(firmaId, true, true);
  const propia = firma.empresa_propia_id;
  if (!propia) return { error: "Primero completa el RNC de la firma." };
  try {
    const n = await conEmpresa(propia, (tx) => cargarServiciosDeArranque(tx, propia, hoyISO()));
    revalidatePath(`/firma/${firmaId}/arranque`);
    return { ok: n ? `${n} servicios cargados sin precio. Ponles el tuyo en el catálogo.` : "El catálogo ya tiene servicios: no se cambió nada." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}

export async function cargarTiposAccion(firmaId: string, _: Estado): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  try {
    const n = await cargarTiposDeArranque(firmaId, usuario.id);
    revalidatePath(`/firma/${firmaId}/arranque`);
    return { ok: n ? `${n} tipos de solicitud cargados. Ábrelos para escribir qué se le pide al cliente.` : "Ya tienes tipos de solicitud: no se cambió nada." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}
