"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { leerCsv, MENSAJE_XLS, sugerirFormato, tipoEstadoCuenta, type TipoArchivo } from "@/lib/archivos-banco";
import { bitacora, ErrorContable } from "@/lib/asientos";
import { cerrarAlCorte, csvDeEstado, guardarFrecuencia, quitarCierre, unirSolo } from "@/lib/conciliar";
import { conEmpresa, mensajeError } from "@/lib/db";
import { huella, nombreSeguro, TAMANO_DIRECTO } from "@/lib/documentos";
import { ErrorLectura, leerEstadoCuenta, MODELO_IA } from "@/lib/lectura-ia";
import { hoyISO } from "@/lib/montos";
import type { Estado } from "../acciones-cuenta";

// «Conciliar» (fase 2, entrega 7): como Transferir y el presupuesto, solo quien administra y ve el negocio.

async function propia(firmaId: string, cuentaId: string) {
  const { usuario, firma } = await accesoFirma(firmaId, true, true);
  if (!firma.empresa_propia_id || !esUuid(cuentaId)) throw new ErrorContable("Cuenta no encontrada.");
  return { usuario, empresaId: firma.empresa_propia_id };
}
const msg = (e: unknown) => (e instanceof ErrorLectura ? e.message : mensajeError(e));

// Sube el estado (PDF, Excel, CSV u OFX) y abre la vista previa. El PDF lo lee la IA y queda como una tabla.
export async function subirEstado(firmaId: string, cuentaId: string, _: Estado, fd: FormData): Promise<Estado> {
  let destino: string;
  try {
    const { usuario, empresaId } = await propia(firmaId, cuentaId);
    const a = fd.get("archivo");
    if (!(a instanceof File) || !a.size) return { error: "Elige el archivo del estado de cuenta." };
    if (a.size > TAMANO_DIRECTO) return { error: "El archivo pasa de 4 MB. Descarga un período más corto." };
    let bytes = new Uint8Array(await a.arrayBuffer());
    let nombre = nombreSeguro(a.name), tipo: TipoArchivo, extra = "", formato = null;
    if (String.fromCharCode(...bytes.subarray(0, 5)) === "%PDF-") {
      const l = csvDeEstado(await leerEstadoCuenta({ tipo: "application/pdf", bytes }));
      await conEmpresa(empresaId, (tx) => bitacora(tx, empresaId, usuario.id, "estado_leido_ia", { modelo: MODELO_IA }));
      if (!l.filas) return { error: "No se pudo leer ningún movimiento de ese PDF. Sube el Excel o el CSV del banco." };
      bytes = new TextEncoder().encode(l.csv);
      formato = { ...sugerirFormato(leerCsv(l.csv)), orden: "amd" as const };
      nombre = `${nombre} (leído).csv`.slice(-150);
      tipo = "csv";
      extra = `?pdf=${l.cuadra === null ? "sinsaldo" : l.cuadra ? "cuadra" : "nocuadra"}&sin=${l.sinLeer}`;
    } else {
      const t = tipoEstadoCuenta(bytes);
      if (t === "xls") return { error: MENSAJE_XLS };
      if (!t) return { error: "El archivo no es PDF, Excel (.xlsx), CSV ni OFX." };
      tipo = t;
    }
    const id = await conEmpresa(empresaId, async (tx) => {
      const [i] = await tx<{ id: string }[]>`
        INSERT INTO importaciones_banco (empresa_id, cuenta_bancaria_id, nombre, tipo, tamano, sha256, contenido, creado_por)
        VALUES (${empresaId}, ${cuentaId}, ${nombre}, ${tipo}, ${bytes.length}, ${huella(bytes)}, ${Buffer.from(bytes)}, ${usuario.id}) RETURNING id`;
      if (formato) await tx`UPDATE importaciones_banco SET formato = ${tx.json(formato)} WHERE id = ${i.id}`;
      return i.id;
    });
    destino = `/e/${empresaId}/bancos/${cuentaId}/importar/${id}${extra}`;
  } catch (e) {
    return { error: msg(e) };
  }
  redirect(destino);
}

export async function cambiarFrecuencia(firmaId: string, cuentaId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId, cuentaId);
    await conEmpresa(empresaId, (tx) => guardarFrecuencia(tx, cuentaId, String(fd.get("frecuencia") ?? "") || null, hoyISO()));
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Guardado." };
}

export async function unirAccion(firmaId: string, cuentaId: string, _: Estado, _fd: FormData): Promise<Estado> {
  let n: number;
  try {
    const { usuario, empresaId } = await propia(firmaId, cuentaId);
    n = await conEmpresa(empresaId, (tx) => unirSolo(tx, cuentaId, usuario.id));
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: n ? `Se ${n === 1 ? "unió 1 movimiento" : `unieron ${n} movimientos`}.` : "No hay nada más que unir sin preguntar." };
}

export async function cerrarConciliar(firmaId: string, cuentaId: string, _: Estado, _fd: FormData): Promise<Estado> {
  try {
    const { usuario, empresaId } = await propia(firmaId, cuentaId);
    await conEmpresa(empresaId, (tx) => cerrarAlCorte(tx, cuentaId, usuario.id));
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Conciliación cerrada." };
}

export async function quitarCierreConciliar(firmaId: string, cuentaId: string, id: string, _: Estado, _fd: FormData): Promise<Estado> {
  try {
    const { empresaId } = await propia(firmaId, cuentaId);
    if (!esUuid(id)) return { error: "Esa conciliación no existe." };
    await conEmpresa(empresaId, (tx) => quitarCierre(tx, cuentaId, id));
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Se quitó el cierre." };
}
