"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso, soloCliente } from "@/lib/acceso";
import { conArchivo, ErrorComparar, esComparado, guardarDeclarado, leerDeclarado, leerTxt } from "@/lib/comparar-impuestos";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorImpuestos, leerConstancia } from "@/lib/impuestos-mes";
import { traerSubidas } from "@/lib/subidas";
import type { Estado } from "../acciones-cuenta";

// Entrega 15: guarda lo que se presentó en la DGII de un formato y un mes. Pide el permiso «impuestos» del cliente.
export async function guardarPresentado(firmaId: string, empresaId: string, formato: string, periodo: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id) || !esUuid(empresaId)) return { error: "Elige el cliente." };
  const { empresa } = await exigirPermiso(empresaId, "impuestos", "/dgii");
  if (empresa.firma_id !== firmaId) return { error: "Ese cliente no es de esta firma." };
  if (!esComparado(formato) || !/^\d{4}(0[1-9]|1[0-2])$/.test(periodo)) return { error: "Formato o período no válido." };
  let delArchivo = false;
  try {
    await traerSubidas(fd);
    const declarado = leerDeclarado(fd, formato);
    const txt = fd.get("txt");
    if (conArchivo(formato) && txt instanceof File && txt.size > 0) {
      if (txt.size > 4 * 1024 * 1024) return { error: "El archivo TXT pasa de 4 MB." };
      // Lo que trae el archivo manda sobre lo escrito en esas líneas.
      Object.assign(declarado.valores, leerTxt(new TextDecoder("latin1").decode(await txt.arrayBuffer()), formato, empresa.rnc, periodo));
      delArchivo = true;
    }
    const acuse = await leerConstancia(fd.get("constancia"));
    if (!Object.keys(declarado.valores).length) return { error: "Escribe al menos una cifra de lo presentado." };
    await conEmpresa(empresaId, (tx) => guardarDeclarado(tx, { empresaId, usuarioId: usuario.id, formato, periodo, declarado, acuse }));
  } catch (e) {
    return { error: e instanceof ErrorComparar || e instanceof ErrorImpuestos ? e.message : mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/impuestos/comparar`);
  return { ok: delArchivo ? "Guardado, con las cifras leídas del archivo." : "Guardado." };
}
