"use server";

// Set de pruebas de la certificación de la DGII (portal CerteCF, Paso 2), parte 1: cargar el Excel, armar y firmar cada caso.
import { revalidatePath } from "next/cache";
import { exigirPermiso } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorCertificado } from "@/lib/ecf-certificado";
import { ErrorLlave, hayLlave } from "@/lib/ecf-cifrado";
import { cargarSet } from "@/lib/ecf-set-db";
import { ErrorSet } from "@/lib/ecf-set-pruebas";
import { ErrorEcf } from "@/lib/ecf-xml";
import type { Estado } from "../../acciones-cuenta";

const LIMITE = 4 * 1024 * 1024;

export async function subirSetPruebas(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "empresa", "/fiscal");
  if (!hayLlave()) return { error: "Falta la llave de cifrado ECF_LLAVE en Vercel: sin ella no se puede abrir el certificado para firmar." };
  const archivo = fd.get("set");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elige el Excel del set de pruebas que descargaste del portal de la DGII." };
  if (archivo.size > LIMITE) return { error: "El archivo pasa de 4 MB: no parece el set de pruebas." };
  try {
    const datos = new Uint8Array(await archivo.arrayBuffer());
    const r = await conEmpresa(empresaId, (tx) => cargarSet(tx, { empresaId, usuarioId: usuario.id, datos, ahora: new Date() }));
    revalidatePath(`/e/${empresaId}/fiscal/ecf/pruebas`);
    return { ok: `Se armaron y firmaron ${r.casos.length} casos${r.avisos ? `; ${r.avisos} avisos para revisar` : ", sin avisos"}.` };
  } catch (e) {
    return { error: e instanceof ErrorSet || e instanceof ErrorCertificado || e instanceof ErrorLlave || e instanceof ErrorEcf ? e.message : mensajeError(e) };
  }
}
