"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { aPdf } from "@/lib/exportar";
import { ErrorExpediente, guardarArchivos } from "@/lib/expediente";
import { membreteDe } from "@/lib/membrete";
import { calcularNavidad, CARPETA_NAVIDAD, descripcionNavidad, leerNavidad, tablaNavidad } from "@/lib/navidad";
import { puede } from "@/lib/permisos";
import type { Estado } from "../acciones-cuenta";

// Guarda la hoja del salario de Navidad (PDF) en la carpeta 05 · Reportes del expediente del cliente. Lleva sueldos y cédulas: pide
// «adjuntar» y también «empresa» (el permiso que da ver los sueldos de la ficha). Se vuelve a calcular aquí.
export async function guardarNavidad(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return { error: "Este cálculo es del equipo de la firma." };
  if (!esUuid(empresaId)) return { error: "Elige el cliente." };
  const { empresa, permisos } = await exigirPermiso(empresaId, "adjuntar");
  if (empresa.firma_id !== firmaId) return { error: "Ese cliente no es de esta firma." };
  if (!puede(permisos, "empresa")) return { error: "Guardar la hoja pide el permiso para ver los sueldos del cliente (el de editar su ficha)." };
  const entrada = leerNavidad(fd);
  if (typeof entrada === "string") return { error: entrada };
  const resultado = calcularNavidad(entrada);
  try {
    const ahora = new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
    const tabla = tablaNavidad(entrada, resultado, empresa.nombre + (empresa.rnc ? ` · RNC ${empresa.rnc}` : ""), `Generado por ${usuario.nombre} el ${ahora}`);
    const membrete = await conEmpresa(empresaId, (tx) => membreteDe(tx, empresaId));
    const bytes = new Uint8Array(await aPdf({ ...tabla, membrete }));
    await conEmpresa(empresaId, (tx) => guardarArchivos(tx, {
      empresaId, usuarioId: usuario.id, archivos: [{ nombre: `Navidad_${entrada.anio}_${empresa.rnc ?? "cliente"}.pdf`, bytes }], carpeta: CARPETA_NAVIDAD,
      anio: entrada.anio, descripcion: descripcionNavidad(entrada.anio, resultado.filas.length),
    }));
  } catch (e) {
    return { error: e instanceof ErrorExpediente ? e.message : mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/navidad`);
  revalidatePath(`/e/${empresaId}/expediente`);
  return { ok: "Hoja guardada en el expediente del cliente, carpeta 05 · Reportes." };
}
