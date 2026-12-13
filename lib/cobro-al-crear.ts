import { accesoEmpresa, pestanasDePropia } from "@/lib/acceso";
import { bitacora } from "@/lib/asientos";
import { listarCuentas } from "@/lib/cuentas";
import { conEmpresa, conEmpresas, db } from "@/lib/db";
import { fijarPrecio, generarYCobrar, marcarCobro, type Abono, type Cobro } from "@/lib/facturar-trabajo";
import { serviciosDeLaFirma } from "@/lib/formularios";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { revisarVoucher } from "@/lib/pago-voucher";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { traerSubidas } from "@/lib/subidas";
import { ErrorTrabajo } from "@/lib/trabajos";
import { pideAprobacion } from "@/lib/acceso";
import type { DatosParaCobrar } from "@/app/campos-cobro";

// El cobro al anotar una solicitud o un trámite (correcciones del 12-dic, punto 7): se revisa antes de guardar nada y, ya creado el
// trabajo, se genera su factura y entra el abono.

const FORMAS = ["transferencia", "efectivo", "cheque", "tarjeta", "otro"];

// Lo que la persona puede hacer en la empresa que factura; null si no hay.
async function enLaPropia(firmaId: string, usuarioId: string, adminFirma: boolean | undefined) {
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
  if (!f?.propia) return null;
  const acceso = (await pestanasDePropia(f.propia, usuarioId, !!adminFirma)) === false ? null : await accesoEmpresa(f.propia);
  const factura = !!acceso && puede(acceso.permisos, "registrar") && puedeVer(acceso.pestanas, "/facturas");
  const cobra = !!acceso && puede(acceso.permisos, "contabilizar") && puedeVer(acceso.pestanas, "/cobros");
  return { propia: f.propia, acceso, factura, cobra };
}

export async function datosParaCobrar(firmaId: string, usuarioId: string, adminFirma?: boolean): Promise<DatosParaCobrar | null> {
  const p = await enLaPropia(firmaId, usuarioId, adminFirma);
  if (!p) return null;
  const servicios = (await serviciosDeLaFirma(p.propia)).map((s) => ({ id: s.id, nombre: s.nombre }));
  const cuentas = p.factura && p.cobra
    ? (await conEmpresa(p.propia, (tx) => listarCuentas(tx))).filter((c) => c.de_detalle && c.activa && c.codigo.startsWith("1101")).map((c) => ({ id: c.id, nombre: `${c.codigo} · ${c.nombre}` }))
    : null;
  return { servicios, cuentas };
}

export type CobroAlCrear =
  | { cobro: "iguala" }
  | { cobro: "aparte"; servicioId: string; monto: string; sinItbis: boolean; abono: Abono | null };

const esId = (v: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// null: el formulario no pide cobro o dijo que no se cobra.
export async function leerCobroAlCrear(fd: FormData, usuarioId: string): Promise<CobroAlCrear | null> {
  const v = (k: string) => String(fd.get(k) ?? "").trim();
  if (v("cobro") === "iguala") return { cobro: "iguala" };
  if (v("cobro") !== "aparte") return null;
  if (!esId(v("cobro_servicio"))) throw new ErrorTrabajo("Elige el servicio del catálogo que se va a cobrar.");
  const monto = leerMonto(v("monto").replace(/^RD\$/i, "").trim());
  if (monto === null || aCentavos(monto) <= 0n) throw new ErrorTrabajo("Escribe el monto del trabajo: sin él no se guarda.");
  let abono: Abono | null = null;
  const pagado = v("abono") ? leerMonto(v("abono").replace(/^RD\$/i, "").trim()) : "0.00";
  if (pagado === null) throw new ErrorTrabajo("El abono no es un número válido.");
  if (aCentavos(pagado) > 0n) {
    if (!esId(v("abono_cuenta"))) throw new ErrorTrabajo("Elige el banco o caja donde entró el abono.");
    await traerSubidas(fd, usuarioId);
    const archivo = fd.get("voucher");
    abono = {
      monto: aCentavos(pagado), forma: FORMAS.includes(v("abono_forma")) ? v("abono_forma") : "transferencia", cuentaId: v("abono_cuenta"),
      referencia: v("abono_referencia").slice(0, 60) || null,
      voucher: archivo instanceof File && archivo.size ? { nombre: archivo.name, bytes: new Uint8Array(await archivo.arrayBuffer()) } : null,
    };
    revisarVoucher(abono.voucher);
  } else if (fd.has("abono") && v("sin_abono") !== "1") {
    throw new ErrorTrabajo("Todo trabajo lleva abono: si se hará sin él, márcalo para confirmarlo.");
  }
  return { cobro: "aparte", servicioId: v("cobro_servicio"), monto, sinItbis: v("sin_itbis") === "1", abono };
}

// Devuelve lo que la pantalla del trabajo tiene que decir (parámetros de la dirección).
export async function cobrarAlCrear(d: { firmaId: string; empresaId: string; solicitudId: string; usuarioId: string; adminFirma?: boolean; datos: CobroAlCrear }): Promise<string> {
  const p = await enLaPropia(d.firmaId, d.usuarioId, d.adminFirma);
  if (!p || p.propia === d.empresaId) return "cobro=pendiente";
  const base = { empresaId: d.empresaId, propiaId: p.propia, solicitudId: d.solicitudId, usuarioId: d.usuarioId, hoy: hoyISO() };
  const c = d.datos;
  try {
    if (c.cobro === "iguala") {
      await conEmpresas((tx, en) => marcarCobro(tx, en, base, "iguala" as Cobro));
      return "";
    }
    // El precio queda dicho aunque la factura la tenga que generar otra persona.
    await conEmpresas(async (tx, en) => {
      await marcarCobro(tx, en, base, "aparte");
      await en(d.empresaId);
      await tx`UPDATE solicitudes SET servicio_id = ${c.servicioId} WHERE id = ${d.solicitudId}`;
      await fijarPrecio(tx, en, base, c.monto);
    });
    if (!p.factura) return "cobro=sin_factura";
    if (c.abono && !p.cobra) return "cobro=sin_factura";
    const r = await conEmpresas(async (tx, en) => {
      const hecho = await generarYCobrar(tx, en, {
        ...base, venta: { servicioId: c.servicioId, precio: c.monto, descuento: "", motivo: "", sinItbis: c.sinItbis }, autoriza: !!p.acceso!.autorizaDescuentos,
        puedeEmitir: puede(p.acceso!.permisos, "contabilizar"), pideAprobacion: pideAprobacion(p.acceso!, "contabilizar"), abono: c.abono, abonoComoAnticipo: true,
      });
      await en(p.propia);
      await bitacora(tx, p.propia, d.usuarioId, "factura_de_trabajo", { id: hecho.facturaId, solicitud: d.solicitudId, enBorrador: hecho.enBorrador });
      return hecho;
    });
    return `generada=${r.enBorrador ?? "emitida"}${r.recibo ? `&recibo=${r.recibo}` : ""}`;
  } catch (e) {
    console.error(e);
    return "cobro=pendiente";
  }
}
