"use server";

import { traerSubidas } from "@/lib/subidas";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { conEmpresa, mensajeError } from "@/lib/db";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { registrarPagoConVoucher } from "@/lib/pago-voucher";
import { fechaValida } from "@/lib/reportes";
import type { Estado } from "../../acciones-cuenta";

// «El cliente pagó» en un paso (rediseño por menú, entrega B): facturas marcadas, monto, cuenta donde entró y el voucher.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const FORMAS = ["transferencia", "efectivo", "cheque", "tarjeta", "otro"];

export async function registrarPagoVoucher(empresaId: string, clienteId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "contabilizar", "/cobros");
  if (!esUuid(clienteId)) return { error: "Elige el cliente." };
  const fecha = texto(fd, "fecha"), forma = texto(fd, "forma_pago"), cuenta = texto(fd, "cuenta_destino");
  if (!fechaValida(fecha) || fecha > hoyISO()) return { error: "La fecha del pago no es válida." };
  if (!FORMAS.includes(forma)) return { error: "Elige cómo pagó el cliente." };
  if (!esUuid(cuenta)) return { error: "Elige la cuenta donde entró el dinero." };
  const recibido = leerMonto(texto(fd, "recibido"));
  if (recibido === null || aCentavos(recibido) <= 0n) return { error: "Escribe cuánto entró." };
  const retenciones: { retencionId: string; monto: bigint }[] = [];
  for (const i of [1, 2]) {
    const id = texto(fd, `ret${i}`), m = texto(fd, `ret${i}_monto`);
    if (!id && !m) continue;
    const v = leerMonto(m);
    if (!esUuid(id) || v === null || aCentavos(v) <= 0n) return { error: "Revisa la retención y su monto." };
    retenciones.push({ retencionId: id, monto: aCentavos(v) });
  }
  await traerSubidas(fd);
  const archivo = fd.get("voucher");
  const voucher = archivo instanceof File && archivo.size > 0 ? { nombre: archivo.name, bytes: new Uint8Array(await archivo.arrayBuffer()) } : null;
  let numero: number;
  try {
    ({ numero } = await conEmpresa(empresaId, (tx) => registrarPagoConVoucher(tx, {
      empresaId, usuarioId: usuario.id, clienteId, facturaIds: fd.getAll("factura").map(String).filter(esUuid), fecha, forma,
      recibido: aCentavos(recibido), retenciones, cuentaDestinoId: cuenta, referencia: texto(fd, "referencia").slice(0, 60) || null, voucher,
    })));
  } catch (e) {
    return { error: e instanceof ErrorContable ? e.message : mensajeError(e) };
  }
  revalidatePath(`/e/${empresaId}`, "layout");
  redirect(`/e/${empresaId}/cobros/${numero}?nuevo=1`);
}
