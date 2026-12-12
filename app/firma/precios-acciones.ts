"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { actualizarCondiciones, guardarCondiciones, leerCondiciones } from "@/lib/condiciones";
import { aplicarPrecio } from "@/lib/condiciones-precio";
import { conEmpresa, conEmpresas, db, mensajeError } from "@/lib/db";
import { hoyISO } from "@/lib/montos";
import { esQuienAutoriza } from "@/lib/suspensiones";
import type { Estado } from "../acciones-cuenta";

// Ajustes del 11-dic, entrega 4: las condiciones desde la ficha y el cambio de precios de la lista llevado a los clientes. Administración.

const fallo = (e: unknown): Estado => ({ error: e instanceof ErrorContable ? e.message : mensajeError(e) });

export async function guardarCondicionesFichaAccion(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { firma, usuario } = await accesoFirma(firmaId);
  const propia = firma.empresa_propia_id;
  if (!propia || !esUuid(empresaId)) return { error: "Cliente no válido." };
  const [e] = await db()`SELECT 1 FROM empresas WHERE id = ${empresaId} AND firma_id = ${firmaId} AND NOT contabilidad_propia`;
  if (!e) return { error: "Ese cliente no es de esta firma." };
  try {
    const condiciones = leerCondiciones(fd, hoyISO());
    if (typeof condiciones === "string") return { error: condiciones };
    const autoriza = await esQuienAutoriza(firmaId, usuario.id);
    const [a] = await conEmpresa(propia, (tx) => tx<{ id: string }[]>`
      SELECT a.id FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id WHERE c.empresa_vinculada_id = ${empresaId} AND a.activo`);
    if (!autoriza && condiciones.iguala) condiciones.iguala.descuento = null;
    await conEmpresas((tx, en) => a
      ? actualizarCondiciones(tx, en, { clienteEmpresaId: empresaId, propiaId: propia, acuerdoId: a.id, condiciones, autoriza })
      : guardarCondiciones(tx, en, { clienteEmpresaId: empresaId, propiaId: propia, condiciones }));
  } catch (err) {
    return fallo(err);
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  revalidatePath("/e/[id]", "layout");
  return { ok: "Condiciones guardadas." };
}

export async function aplicarPrecioAccion(propiaId: string, servicioId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(propiaId, "registrar", "/igualas");
  if (!(await esQuienAutoriza(empresa.firma_id, usuario.id))) return { error: "Los precios de los clientes los cambia quien autoriza." };
  if (!esUuid(servicioId)) return { error: "Servicio no válido." };
  let n = 0;
  try {
    n = await conEmpresa(propiaId, (tx) => aplicarPrecio(tx, {
      servicioId, acuerdos: fd.getAll("acuerdo").map(String), desde: String(fd.get("desde") ?? "").replace("-", ""), hoy: hoyISO(),
    }));
  } catch (err) {
    return fallo(err);
  }
  revalidatePath("/e/[id]", "layout");
  return { ok: `Precio nuevo puesto a ${n} ${n === 1 ? "cliente" : "clientes"}. El aviso de cada uno está listo abajo.` };
}
