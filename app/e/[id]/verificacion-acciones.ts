"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { consultarTimbre, urlDelQr, type Timbre } from "@/lib/consulta-dgii";
import { conEmpresa, mensajeError } from "@/lib/db";
import { aPdf } from "@/lib/exportar";
import { ErrorExpediente, guardarArchivos } from "@/lib/expediente";
import { hoyISO } from "@/lib/montos";
import { aceptarDeTodosModos, descartarFactura, listarFuera, pedirAlSuplidor, qrDeCompra, tablaFuera, verificarCompra } from "@/lib/verificacion-606";
import type { Estado } from "../../acciones-cuenta";

// Entrega 7: gestión de las facturas de gasto que no pasaron la verificación del 606. Todo pide el permiso «impuestos» en Reportes DGII.

const error = (e: unknown): Estado => ({ error: e instanceof ErrorContable || e instanceof ErrorExpediente ? e.message : mensajeError(e) });
const listo = (empresaId: string, ok: string): Estado => {
  revalidatePath(`/e/${empresaId}/dgii`, "layout");
  return { ok };
};

export async function pedirFacturaAlSuplidor(empresaId: string, compraId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "impuestos", "/dgii");
  if (!esUuid(compraId)) return { error: "La factura no existe." };
  try {
    await conEmpresa(empresaId, (tx) => pedirAlSuplidor(tx, { compraId, usuarioId: usuario.id, nota: String(fd.get("nota") ?? "") }));
  } catch (e) { return error(e); }
  return listo(empresaId, "Anotada: la factura correcta se pidió al suplidor.");
}

export async function aceptarFactura(empresaId: string, compraId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "impuestos", "/dgii");
  if (!esUuid(compraId)) return { error: "La factura no existe." };
  try {
    await conEmpresa(empresaId, (tx) => aceptarDeTodosModos(tx, { compraId, usuarioId: usuario.id, motivo: String(fd.get("motivo") ?? "") }));
  } catch (e) { return error(e); }
  return listo(empresaId, "La factura pasa al 606. Queda anotado quién y por qué.");
}

export async function descartarFacturaMarcada(empresaId: string, compraId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "impuestos", "/dgii");
  if (!esUuid(compraId)) return { error: "La factura no existe." };
  try {
    await conEmpresa(empresaId, (tx) => descartarFactura(tx, { compraId, usuarioId: usuario.id, motivo: String(fd.get("motivo") ?? "") }));
  } catch (e) { return error(e); }
  return listo(empresaId, "La factura se descartó: queda fuera del 606.");
}

// «Verificar de nuevo»: vuelve a comprobar el RNC y el NCF (y el e-CF en la DGII si la factura trae su QR). Si ya pasa, entra al 606.
export async function verificarDeNuevo(empresaId: string, compraId: string): Promise<Estado> {
  await exigirPermiso(empresaId, "impuestos", "/dgii");
  if (!esUuid(compraId)) return { error: "La factura no existe." };
  try {
    const qr = await conEmpresa(empresaId, (tx) => qrDeCompra(tx, compraId));
    let vivo: Timbre | null = null, aviso = "";
    if (qr && urlDelQr(qr)) {
      const r = await consultarTimbre(qr); // fuera de la transacción: es una llamada de red
      if (r.ok) vivo = { estado: r.estado, texto: r.texto }; else aviso = ` ${r.motivo}`;
    }
    const ev = await conEmpresa(empresaId, (tx) => verificarCompra(tx, empresaId, compraId, vivo));
    if (!ev) return { error: "Esa compra no se verifica (es un comprobante propio o no está registrada)." };
    revalidatePath(`/e/${empresaId}/dgii`, "layout");
    return ev.resultado === "invalida" ? { error: `Sigue marcada: ${ev.motivos.filter((m) => m.nivel === "error").map((m) => m.texto).join(" ")}${aviso}` }
      : { ok: `Ahora pasa la verificación${ev.resultado === "parcial" ? " (en parte)" : ""}: entra al 606.${aviso}` };
  } catch (e) { return error(e); }
}

// El reporte para el cliente en PDF, guardado en el expediente (carpeta 05 · Reportes) para enviarlo por WhatsApp con «Documento listo».
export async function guardarReporteFuera(empresaId: string): Promise<Estado & { documentoId?: string }> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "adjuntar", "/dgii");
  try {
    const filas = await conEmpresa(empresaId, (tx) => listarFuera(tx, false));
    if (!filas.length) return { error: "No hay facturas fuera del 606 para reportar." };
    const t = tablaFuera(filas, { empresa: empresa.nombre + (empresa.rnc ? ` · RNC ${empresa.rnc}` : ""), generado: `Preparado por ${usuario.nombre} el ${new Date().toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}` });
    const bytes = new Uint8Array(await aPdf(t));
    const [id] = await conEmpresa(empresaId, (tx) => guardarArchivos(tx, {
      empresaId, usuarioId: usuario.id, archivos: [{ nombre: `facturas-fuera-del-606-${hoyISO()}.pdf`, bytes }], carpeta: "05", anio: Number(hoyISO().slice(0, 4)),
      descripcion: `Facturas fuera del 606 · ${filas.length} factura${filas.length === 1 ? "" : "s"} · ${hoyISO()}`,
    }));
    revalidatePath(`/e/${empresaId}/dgii`, "layout");
    revalidatePath(`/e/${empresaId}/expediente`);
    return { ok: "Reporte guardado en el expediente (carpeta 05 · Reportes). Ya se puede enviar por WhatsApp.", documentoId: id };
  } catch (e) { return error(e); }
}
