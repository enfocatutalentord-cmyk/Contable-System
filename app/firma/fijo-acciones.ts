"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { leerCondiciones, pasarAFijo, tieneIgualaActiva } from "@/lib/condiciones";
import { conEmpresas, db, mensajeError } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { esQuienAutoriza } from "@/lib/suspensiones";
import type { Estado } from "../acciones-cuenta";

// «Pasar a fijo» (reconstrucción, entrega 2a). Las condiciones de la iguala las ponen solo las administradoras.
export async function pasarAFijoAccion(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { firma, usuario } = await accesoFirma(firmaId);
  const propia = firma.empresa_propia_id;
  if (!propia) return { error: "Primero elige la empresa que factura, en Contabilidad." };
  if (!esUuid(empresaId)) return { error: "Cliente no válido." };
  const [e] = await db()`SELECT 1 FROM empresas WHERE id = ${empresaId} AND firma_id = ${firmaId} AND NOT contabilidad_propia`;
  if (!e) return { error: "Ese cliente no es de esta firma." };
  try {
    const yaTieneIguala = await tieneIgualaActiva(propia, empresaId);
    const condiciones = yaTieneIguala ? null : leerCondiciones(fd, hoyISO());
    if (typeof condiciones === "string") return { error: condiciones };
    if (condiciones?.iguala?.descuento && !(await esQuienAutoriza(firmaId, usuario.id))) return { error: "El descuento lo autoriza Patricia." };
    await conEmpresas((tx, en) => pasarAFijo(tx, en, { clienteEmpresaId: empresaId, propiaId: propia, condiciones, yaTieneIguala }));
  } catch (err) {
    return { error: err instanceof ErrorContable ? err.message : mensajeError(err) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  revalidatePath(`/e/${empresaId}`, "layout");
  revalidatePath(`/e/${propia}`, "layout");
  redirect(`/firma/${firmaId}/clientes?c=${empresaId}&fijo=1`);
}
