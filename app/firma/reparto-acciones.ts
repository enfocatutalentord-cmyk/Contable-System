"use server";

import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { conEmpresa, mensajeError, type Tx } from "@/lib/db";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { deshacerReparto, DESTINOS, repartir, type Destino, type TipoDestino } from "@/lib/reparto";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../acciones-cuenta";

// Distribución de la ganancia (fase 2, entrega 8): como el presupuesto, solo quien administra y ve el negocio.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const msg = (e: unknown) => (e instanceof Error && !("code" in e) ? e.message : mensajeError(e));

async function enPropia(firmaId: string, hacer: (tx: Tx, empresaId: string, usuarioId: string) => Promise<string>): Promise<Estado> {
  try {
    const { usuario, firma } = await accesoFirma(firmaId, true, true);
    const empresaId = firma.empresa_propia_id;
    if (!empresaId) return { error: "Primero elige la empresa que factura en Contabilidad." };
    const ok = await conEmpresa(empresaId, (tx) => hacer(tx, empresaId, usuario.id));
    revalidatePath(`/e/${empresaId}`, "layout");
    revalidatePath(`/firma/${firmaId}/empire`, "layout");
    return { ok };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function repartirAccion(firmaId: string, anio: number, mes: number, _: Estado, fd: FormData): Promise<Estado> {
  return enPropia(firmaId, async (tx, empresaId, usuarioId) => {
    const fecha = texto(fd, "fecha");
    if (!fechaValida(fecha)) throw new Error("La fecha no es válida.");
    const destinos: Destino[] = [];
    for (const tipo of Object.keys(DESTINOS) as TipoDestino[]) {
      const escrito = texto(fd, `monto_${tipo}`);
      if (!escrito) continue;
      const monto = leerMonto(escrito);
      if (monto === null) throw new Error(`${DESTINOS[tipo]}: revisa el monto.`);
      if (aCentavos(monto) === 0n) continue;
      const meta = texto(fd, "meta");
      destinos.push({
        tipo, nombre: texto(fd, "nombre_otro").slice(0, 80), monto: aCentavos(monto), origen: texto(fd, `origen_${tipo}`), destino: texto(fd, `destino_${tipo}`),
        metaId: tipo === "ahorro" && esUuid(meta) ? meta : null,
      });
    }
    const socia = texto(fd, "socia");
    const hecho = await repartir(tx, empresaId, usuarioId, { anio, mes, hoy: hoyISO(), fecha, sociaId: esUuid(socia) ? socia : null, destinos });
    await bitacora(tx, empresaId, usuarioId, "salida_registrada", { desde: "reparto", periodo: `${anio}-${mes}` });
    return hecho;
  });
}

export async function deshacerRepartoAccion(firmaId: string, id: string, _: Estado, _fd: FormData): Promise<Estado> {
  return enPropia(firmaId, async (tx, _empresaId, usuarioId) => {
    if (!esUuid(id)) throw new Error("Ese reparto no existe.");
    await deshacerReparto(tx, id, usuarioId);
    return "Reparto deshecho: sus transferencias quedaron anuladas.";
  });
}
