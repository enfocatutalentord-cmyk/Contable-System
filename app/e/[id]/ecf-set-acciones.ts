"use server";

// Set de pruebas de la certificación de la DGII (portal CerteCF, Paso 2), parte 1: cargar el Excel, armar y firmar cada caso.
import { revalidatePath } from "next/cache";
import { exigirPermiso } from "@/lib/acceso";
import { conEmpresa, mensajeError } from "@/lib/db";
import { ErrorCertificado } from "@/lib/ecf-certificado";
import { ErrorLlave, hayLlave } from "@/lib/ecf-cifrado";
import { cargarSet } from "@/lib/ecf-set-db";
import { ErrorDgii } from "@/lib/ecf-dgii";
import { enviarAprobaciones } from "@/lib/ecf-aprobaciones";
import { prepararSimulacion } from "@/lib/ecf-simulacion";
import { consultarSet, enviarGrupo } from "@/lib/ecf-set-envio";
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

const mensaje = (e: unknown) => (e instanceof ErrorSet || e instanceof ErrorCertificado || e instanceof ErrorLlave || e instanceof ErrorEcf || e instanceof ErrorDgii ? e.message : mensajeError(e));

// Envía a la certificación de la DGII el grupo que toca (el orden lo da el portal). Con el certificado de quien lo pide.
export async function enviarGrupoSet(empresaId: string, etapa: 2 | 4 = 2): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "empresa", "/fiscal");
  if (!hayLlave()) return { error: "Falta la llave de cifrado ECF_LLAVE en Vercel: sin ella no se puede abrir el certificado para firmar." };
  try {
    const r = await conEmpresa(empresaId, (tx) => enviarGrupo(tx, { empresaId, usuarioId: usuario.id, etapa }));
    revalidatePath(`/e/${empresaId}/fiscal/ecf/pruebas`);
    if (r.grupo === null) return { ok: r.aviso ?? "Nada por enviar." };
    const partes = [`Grupo ${r.grupo}: ${r.enviados} enviados`, `${r.aceptados} aceptados`];
    if (r.rechazados) partes.push(`${r.rechazados} rechazados`);
    if (r.enProceso) partes.push(`${r.enProceso} en proceso`);
    if (r.errores) partes.push(`${r.errores} con error`);
    return r.rechazados || r.errores ? { error: `${partes.join(", ")}. ${r.aviso ?? ""}` } : { ok: `${partes.join(", ")}.${r.aviso ? " " + r.aviso : ""}` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}

export async function consultarSetPruebas(empresaId: string, etapa: 2 | 4 = 2): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "empresa", "/fiscal");
  if (!hayLlave()) return { error: "Falta la llave de cifrado ECF_LLAVE en Vercel." };
  try {
    const quedan = await conEmpresa(empresaId, (tx) => consultarSet(tx, { empresaId, usuarioId: usuario.id, etapa }));
    revalidatePath(`/e/${empresaId}/fiscal/ecf/pruebas`);
    return { ok: quedan ? `Siguen ${quedan} en proceso en la DGII.` : "Resultados al día." };
  } catch (e) {
    return { error: mensaje(e) };
  }
}

// Paso 3 del portal: envía a la DGII las aprobaciones comerciales del Excel que da el portal.
export async function enviarAprobacionesComerciales(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "empresa", "/fiscal");
  if (!hayLlave()) return { error: "Falta la llave de cifrado ECF_LLAVE en Vercel." };
  const archivo = fd.get("aprobaciones");
  if (!(archivo instanceof File) || !archivo.size) return { error: "Elige el Excel de Aprobaciones Comerciales que descargaste del portal." };
  if (archivo.size > LIMITE) return { error: "El archivo pasa de 4 MB: no parece el de aprobaciones." };
  try {
    const datos = new Uint8Array(await archivo.arrayBuffer());
    const r = await conEmpresa(empresaId, (tx) => enviarAprobaciones(tx, { empresaId, usuarioId: usuario.id, datos }));
    const mal = r.filter((x) => !x.ok);
    const resumen = `${r.length - mal.length} de ${r.length} enviadas y aceptadas por el servicio de la DGII`;
    return mal.length ? { error: `${resumen}. Fallaron: ${mal.map((x) => `${x.encf} (${x.respuesta})`).join("; ")}` } : { ok: `${resumen}. Revisa el contador del Paso 3 en el portal.` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}

// Paso 4: arma la simulación (copias firmadas de los casos del Paso 2 con números e-NCF nuevos).
export async function prepararSimulacionAccion(empresaId: string): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "empresa", "/fiscal");
  if (!hayLlave()) return { error: "Falta la llave de cifrado ECF_LLAVE en Vercel." };
  try {
    const n = await conEmpresa(empresaId, (tx) => prepararSimulacion(tx, { empresaId, usuarioId: usuario.id }));
    revalidatePath(`/e/${empresaId}/fiscal/ecf/pruebas`);
    return { ok: `Se armaron y firmaron ${n} comprobantes de la simulación con números nuevos.` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}
