"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorExpediente, guardarArchivos } from "@/lib/expediente";
import { puede } from "@/lib/permisos";
import { descripcionVacaciones } from "@/lib/vacaciones";
import { hojaVacaciones } from "@/lib/vacaciones-hoja";
import type { Estado } from "../acciones-cuenta";

export async function guardarVacaciones(firmaId: string, empresaId: string, base: "ultimo" | "promedio"): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id) || !esUuid(empresaId)) return { error: "Elige el cliente." };
  const { empresa, permisos } = await exigirPermiso(empresaId, "adjuntar");
  if (empresa.firma_id !== firmaId) return { error: "Ese cliente no es de esta firma." };
  if (!puede(permisos, "empresa")) return { error: "Guardar la hoja pide el permiso para ver los sueldos del cliente." };
  try {
    const n = await conEmpresa(empresaId, async (tx) => {
      const h = await hojaVacaciones(tx, { empresaId, empresa: empresa.nombre + (empresa.rnc ? ` · RNC ${empresa.rnc}` : ""), quien: usuario.nombre, pdf: true, base: base === "promedio" ? "promedio" : "ultimo" });
      if (!h.n) return 0;
      await guardarArchivos(tx, {
        empresaId, usuarioId: usuario.id, archivos: [{ nombre: `Vacaciones_${empresa.rnc ?? "cliente"}.pdf`, bytes: h.bytes }], carpeta: "05",
        anio: Number(h.hoy.slice(0, 4)), descripcion: descripcionVacaciones(h.hoy, h.n),
      });
      return h.n;
    });
    if (!n) return { error: "Todavía no le toca a ningún empleado." };
  } catch (e) {
    return { error: e instanceof ErrorExpediente ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}/expediente`);
  return { ok: "Hoja guardada en el expediente del cliente, carpeta 05 · Reportes." };
}
