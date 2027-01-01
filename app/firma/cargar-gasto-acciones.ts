"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { FOTO_MAXIMA, guardarGasto, QUE_SUBE, tipoSugerido, tiposDeGasto, type QueSube } from "@/lib/cargar-gasto";
import { autorizaPresupuesto, conEmpresa, mensajeError } from "@/lib/db";
import { tipoDeArchivo } from "@/lib/expediente";
import { ErrorLectura, leerFactura, MODELO_IA } from "@/lib/lectura-ia";
import { aCentavos, leerMonto } from "@/lib/montos";
import { ErrorPresupuesto } from "@/lib/presupuesto-metas";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

// Fase 2, entrega 6: leer la foto de un gasto y guardarlo. Solo quien administra y ve el negocio, como el presupuesto.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof ErrorPresupuesto || e instanceof ErrorLectura ? e.message : e instanceof Error && !("code" in e) ? e.message : mensajeError(e));

async function propia(firmaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  if (!firma.empresa_propia_id) throw new ErrorPresupuesto("Primero elige la empresa que factura en Contabilidad.");
  return { usuario, empresaId: firma.empresa_propia_id };
}

async function archivoDe(fd: FormData) {
  const f = fd.get("foto");
  if (!(f instanceof File) || !f.size) return null;
  if (f.size > FOTO_MAXIMA) throw new ErrorPresupuesto("El archivo pesa más de 4 MB.");
  return { nombre: f.name, bytes: new Uint8Array(await f.arrayBuffer()) };
}

export type Leido = {
  error?: string; proveedor?: string; rnc?: string; ncf?: string; fecha?: string; monto?: string; itbis?: string; tipo?: string; dudoso?: boolean;
};

// La lectura solo llena el formulario: nada se guarda hasta que la persona lo revisa.
export async function leerGastoAccion(firmaId: string, fd: FormData): Promise<Leido> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const a = await archivoDe(fd);
    const clase = a && tipoDeArchivo(a.bytes, a.nombre);
    if (!a || !clase || !["application/pdf", "image/jpeg", "image/png"].includes(clase)) return { error: "Solo se lee una foto o un PDF." };
    const tipos = await conEmpresa(empresaId, (tx) => tiposDeGasto(tx));
    const l = await leerFactura({ tipo: clase, bytes: a.bytes }, { tipos: tipos.map((t) => t.nombre) });
    const sugerido = await conEmpresa(empresaId, async (tx) => {
      await bitacora(tx, empresaId, usuario.id, "gasto_leido_ia", { modelo: MODELO_IA });
      return tipoSugerido(tx, l.rncEmisor, l.nombreEmisor);
    });
    return {
      proveedor: l.nombreEmisor ?? "", rnc: l.rncEmisor ?? "", ncf: l.ncf ?? "", fecha: l.fecha ?? "", monto: l.total ?? "", itbis: l.itbis ?? "",
      tipo: sugerido ?? l.tipoGasto ?? "", dudoso: l.dudosos.length > 0 || !l.legible,
    };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function guardarGastoAccion(firmaId: string, fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId);
    const monto = leerMonto(texto(fd, "monto")), itbis = leerMonto(texto(fd, "itbis") || "0"), fecha = texto(fd, "fecha"), que = texto(fd, "que");
    if (monto === null || itbis === null) return { error: "Revisa el monto y el ITBIS." };
    if (!fechaValida(fecha)) return { error: "La fecha no es válida." };
    if (!Object.hasOwn(QUE_SUBE, que)) return { error: "Elige qué estás subiendo." };
    const archivo = await archivoDe(fd);
    const ok = await conEmpresa(empresaId, async (tx) => {
      await autorizaPresupuesto(tx, true, fd);
      const r = await guardarGasto(tx, empresaId, usuario.id, {
        que: que as QueSube, concepto: texto(fd, "concepto").slice(0, 200), proveedor: texto(fd, "proveedor").slice(0, 120), rnc: texto(fd, "rnc"),
        fecha, monto: aCentavos(monto), itbis: aCentavos(itbis), ncf: texto(fd, "ncf"), tipo: texto(fd, "tipo"), tipoPersonal: texto(fd, "tipo_personal").slice(0, 60),
        cuenta: texto(fd, "cuenta"), tipoGasto606: texto(fd, "tipo_gasto") || "02", referencia: texto(fd, "referencia").slice(0, 60) || null, archivo,
      });
      await bitacora(tx, empresaId, usuario.id, "gasto_cargado", { personal: texto(fd, "cuenta").startsWith("p:") });
      return r;
    });
    revalidatePath(`/firma/${firmaId}/empire`, "layout");
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok };
  } catch (e) {
    return { error: msg(e) };
  }
}
