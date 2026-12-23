"use server";

import { traerSubidas } from "@/lib/subidas";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid, exigirPermiso, pideAprobacion } from "@/lib/acceso";
import { bitacora, ErrorContable } from "@/lib/asientos";
import { convertirEnFactura } from "@/lib/propuestas";
import { conEmpresa, conEmpresas, db, mensajeError } from "@/lib/db";
import { ErrorExpediente, guardarArchivos, leerArchivos } from "@/lib/expediente";
import { abonarTrabajo, aplicarAbonos, facturarAnticipoDeTrabajo, fijarPrecio, generarYCobrar, leerVenta, marcarCobro, solicitudDeTramite, type Abono, type Cobro } from "@/lib/facturar-trabajo";
import { serviciosDeLaFirma } from "@/lib/formularios";
import { aCentavos, hoyISO, leerMonto } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { avisarSolicitudLista, completarSolicitud, ErrorTipo, ponerDocumento, type ResultadoCompletar } from "@/lib/tipos-solicitud";
import { ErrorTrabajo, leerRequisito, requisitosDeServicio } from "@/lib/trabajos";
import { retomarSiLlegoTodo } from "@/lib/solicitudes";
import type { Estado } from "../../acciones-cuenta";

// Prioridad 2.2 (P2d): el trabajo (la solicitud) con sus requisitos, su precio y su factura.

const FORMAS_ABONO = ["transferencia", "efectivo", "cheque", "tarjeta", "otro"];
const error = (e: unknown): Estado => ({ error: e instanceof ErrorTrabajo || e instanceof ErrorContable || e instanceof ErrorTipo || e instanceof ErrorExpediente ? e.message : mensajeError(e) });
const volver = (id: string, sid?: string) => { revalidatePath(`/e/${id}/solicitudes`, "layout"); if (sid) revalidatePath(`/e/${id}/solicitudes/${sid}`); };
const propiaDe = async (firmaId: string) => (await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`)[0]?.propia ?? null;

// Requisitos del servicio → este trabajo. Se copian una sola vez; después se cambian aquí sin tocar los del servicio.
export async function cargarRequisitos(empresaId: string, sid: string, _: Estado): Promise<Estado> {
  const { empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(sid)) return { error: "Ese trabajo no existe." };
  try {
    const [s] = await conEmpresa(empresaId, (tx) => tx<{ servicio_id: string | null; n: number }[]>`
      SELECT servicio_id, (SELECT count(*)::int FROM requisitos_solicitud r WHERE r.solicitud_id = s.id) AS n FROM solicitudes s WHERE s.id = ${sid}`);
    if (!s) return { error: "Ese trabajo no existe." };
    if (s.n > 0) return { error: "Este trabajo ya tiene sus requisitos." };
    if (!s.servicio_id) return { error: "Este trabajo no tiene un servicio de la lista de precios: agrega los requisitos a mano." };
    const propia = await propiaDe(empresa.firma_id);
    if (!propia) return { error: "Primero marca la empresa propia de la firma (Empresas Empire)." };
    const lista = await conEmpresa(propia, (tx) => requisitosDeServicio(tx, s.servicio_id!));
    if (!lista.length) return { error: "Ese servicio todavía no tiene requisitos: escríbelos en Productos y servicios de Contabilidad Empire." };
    await conEmpresa(empresaId, async (tx) => {
      for (const [i, r] of lista.entries()) {
        await tx`INSERT INTO requisitos_solicitud (empresa_id, solicitud_id, texto, obligatorio, orden) VALUES (${empresaId}, ${sid}, ${r.texto}, ${r.obligatorio}, ${i})`;
      }
    });
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid);
  return { ok: "Requisitos cargados." };
}

export async function agregarRequisito(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(sid)) return { error: "Ese trabajo no existe." };
  try {
    const d = leerRequisito(fd);
    await conEmpresa(empresaId, async (tx) => {
      const [s] = await tx`SELECT 1 FROM solicitudes WHERE id = ${sid}`;
      if (!s) throw new ErrorTrabajo("Ese trabajo no existe.");
      await tx`INSERT INTO requisitos_solicitud (empresa_id, solicitud_id, texto, obligatorio, orden)
               VALUES (${empresaId}, ${sid}, ${d.texto}, ${d.obligatorio}, COALESCE((SELECT max(orden) + 1 FROM requisitos_solicitud WHERE solicitud_id = ${sid}), 0))`;
    });
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid);
  return { ok: "Requisito agregado." };
}

// Marcar lo que llegó (o que no aplica); con una nota opcional. «Pendiente» lo devuelve.
export async function marcarRequisito(empresaId: string, rid: string, estado: string, _: Estado): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(rid) || !["pendiente", "recibido", "no_aplica"].includes(estado)) return { error: "Datos no válidos." };
  let sid: string | null = null;
  try {
    sid = await conEmpresa(empresaId, async (tx) => {
      const [r] = await tx<{ solicitud_id: string }[]>`
        UPDATE requisitos_solicitud SET estado = ${estado}, recibido_en = ${estado === "pendiente" ? null : new Date()}, recibido_por = ${estado === "pendiente" ? null : usuario.id}
         WHERE id = ${rid} RETURNING solicitud_id`;
      if (!r) throw new ErrorTrabajo("Ese requisito no existe.");
      await retomarSiLlegoTodo(tx, r.solicitud_id);
      return r.solicitud_id;
    });
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid ?? undefined);
  return { ok: "Listo." };
}

export async function elegirCobro(empresaId: string, sid: string, cobro: Cobro, _: Estado): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(sid) || !["iguala", "aparte"].includes(cobro)) return { error: "Datos no válidos." };
  const propia = await propiaDe(empresa.firma_id);
  if (!propia) return { error: "Primero marca la empresa propia de la firma (Empresas Empire)." };
  try {
    await conEmpresas((tx, en) => marcarCobro(tx, en, { empresaId, propiaId: propia, solicitudId: sid, usuarioId: usuario.id, hoy: hoyISO() }, cobro));
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid);
  revalidatePath(`/firma/${empresa.firma_id}/tramites`, "layout");
  return { ok: cobro === "iguala" ? "Va incluido en la iguala: no se factura aparte." : "Se cobra aparte." };
}

async function deTrabajo(empresaId: string, sid: string, permiso: "registrar" | "contabilizar") {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  const propia = await propiaDe(empresa.firma_id);
  if (!esUuid(sid) || !propia) throw new ErrorTrabajo("No se puede cobrar este trabajo.");
  if (permiso === "contabilizar") await exigirPermiso(propia, "contabilizar", "/cobros");
  return { empresa, propia, datos: { empresaId, propiaId: propia, solicitudId: sid, usuarioId: usuario.id, hoy: hoyISO() } };
}

function refrescar(empresaId: string, sid: string, firmaId: string, propia: string) {
  volver(empresaId, sid);
  revalidatePath(`/e/${propia}`, "layout");
  revalidatePath(`/firma/${firmaId}/tramites`, "layout");
}

export async function guardarPrecio(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const t = await deTrabajo(empresaId, sid, "registrar");
    await conEmpresas((tx, en) => fijarPrecio(tx, en, t.datos, String(fd.get("precio") ?? "")));
    refrescar(empresaId, sid, t.empresa.firma_id, t.propia);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return error(e);
  }
  return { ok: "Precio guardado." };
}

export async function abonarTrabajoAccion(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  const v = (k: string) => String(fd.get(k) ?? "").trim();
  let numero: number;
  try {
    const t = await deTrabajo(empresaId, sid, "contabilizar");
    const monto = leerMonto(v("monto"));
    if (monto === null || aCentavos(monto) <= 0n) return { error: "Escribe cuánto abonó." };
    if (!esUuid(v("cuenta"))) return { error: "Elige el banco o caja donde entró." };
    await traerSubidas(fd);
    const archivo = fd.get("voucher");
    const abono: Abono = {
      monto: aCentavos(monto), forma: FORMAS_ABONO.includes(v("forma")) ? v("forma") : "transferencia", cuentaId: v("cuenta"), referencia: v("referencia").slice(0, 60) || null,
      voucher: archivo instanceof File && archivo.size ? { nombre: archivo.name, bytes: new Uint8Array(await archivo.arrayBuffer()) } : null,
    };
    numero = await conEmpresas((tx, en) => abonarTrabajo(tx, en, { ...t.datos, abono }));
    refrescar(empresaId, sid, t.empresa.firma_id, t.propia);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return error(e);
  }
  return { ok: `Abono anotado: recibo de anticipo n.º ${numero}.` };
}

export async function aplicarAbonosAccion(empresaId: string, sid: string, facturaId: string, _: Estado): Promise<Estado> {
  try {
    const t = await deTrabajo(empresaId, sid, "contabilizar");
    if (!esUuid(facturaId)) return { error: "Esa factura no existe." };
    await conEmpresas(async (tx, en) => {
      await en(empresaId);
      if (!(await tx`SELECT 1 FROM solicitudes WHERE id = ${sid} AND factura_id = ${facturaId}`).length) throw new ErrorTrabajo("Esa factura no es de este trabajo.");
      return aplicarAbonos(tx, en, t.datos, facturaId);
    });
    refrescar(empresaId, sid, t.empresa.firma_id, t.propia);
  } catch (e) {
    if (e && typeof e === "object" && "digest" in e) throw e;
    return error(e);
  }
  return { ok: "Abonos aplicados a la factura." };
}

// «Generar la factura», después de verla: queda ligada al trabajo; se emite si la persona puede y, si hay abono, entra con su comprobante.
export async function generarFacturaTrabajo(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(sid)) return { error: "Ese trabajo no existe." };
  const propia = await propiaDe(empresa.firma_id);
  if (!propia) return { error: "Primero marca la empresa propia de la firma (Empresas Empire)." };
  const enPropia = await exigirPermiso(propia, "registrar", "/facturas");
  const v = (k: string) => String(fd.get(k) ?? "").trim();

  let abono: Abono | null = null;
  if (v("abono")) {
    const monto = leerMonto(v("abono"));
    if (monto === null) return { error: "El abono no es un número válido." };
    if (aCentavos(monto) > 0n) {
      await exigirPermiso(propia, "contabilizar", "/cobros");
      await traerSubidas(fd);
      const archivo = fd.get("voucher");
      const cuenta = v("abono_cuenta");
      if (cuenta && !esUuid(cuenta)) return { error: "Elige la cuenta donde entró el abono." };
      abono = {
        monto: aCentavos(monto), forma: FORMAS_ABONO.includes(v("abono_forma")) ? v("abono_forma") : "transferencia", cuentaId: cuenta || null,
        referencia: v("abono_referencia").slice(0, 60) || null,
        voucher: archivo instanceof File && archivo.size ? { nombre: archivo.name, bytes: new Uint8Array(await archivo.arrayBuffer()) } : null,
      };
    }
  }

  let r: Awaited<ReturnType<typeof generarYCobrar>>;
  try {
    r = await conEmpresas(async (tx, en) => {
      const hecho = await generarYCobrar(tx, en, {
        empresaId, propiaId: propia, solicitudId: sid, usuarioId: usuario.id, hoy: hoyISO(), venta: leerVenta(Object.fromEntries(fd) as Record<string, string>),
        autoriza: !!enPropia.autorizaDescuentos, puedeEmitir: puede(enPropia.permisos, "contabilizar"), pideAprobacion: pideAprobacion(enPropia, "contabilizar"), abono,
      });
      await en(propia);
      await bitacora(tx, propia, usuario.id, "factura_de_trabajo", { id: hecho.facturaId, solicitud: sid, enBorrador: hecho.enBorrador });
      return hecho;
    });
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid);
  revalidatePath(`/e/${propia}`, "layout");
  revalidatePath(`/firma/${empresa.firma_id}/tramites`, "layout");
  redirect(`/e/${empresaId}/solicitudes/${sid}?generada=${r.enBorrador ?? "emitida"}${r.recibo ? `&recibo=${r.recibo}` : ""}`);
}

// Un trámite que no nació de una solicitud: se escoge el servicio y cómo se cobra.
export async function cobrarTramite(empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  await exigirPermiso(empresaId, "registrar", "/expediente");
  if (!esUuid(tramiteId)) return { error: "Ese trámite no existe." };
  const propia = await propiaDe(empresa.firma_id);
  if (!propia) return { error: "Primero marca la empresa propia de la firma (Empresas Empire)." };
  const cobro = String(fd.get("cobro") ?? "") as Cobro;
  if (!["iguala", "aparte"].includes(cobro)) return { error: "Di si va incluido en la iguala o se cobra aparte." };
  const servicioId = String(fd.get("servicio") ?? "");
  let sid: string;
  try {
    const servicio = esUuid(servicioId) ? (await serviciosDeLaFirma(propia)).find((x) => x.id === servicioId) ?? null : null;
    if (cobro === "aparte" && !servicio) return { error: "Elige el servicio del catálogo." };
    sid = await conEmpresas(async (tx, en) => {
      await en(empresaId);
      const id = await solicitudDeTramite(tx, { empresaId, tramiteId, usuarioId: usuario.id, servicio });
      await marcarCobro(tx, en, { empresaId, propiaId: propia, solicitudId: id, usuarioId: usuario.id, hoy: hoyISO() }, cobro);
      return id;
    });
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid);
  revalidatePath(`/firma/${empresa.firma_id}/tramites`, "layout");
  return { ok: cobro === "iguala" ? "Va incluido en la iguala." : "Listo: ya puedes cotizarlo o generar su factura." };
}

// ───── El documento terminado (reconstrucción 5b) ─────
// Se carga aquí, se escoge del expediente del cliente (también lo generado con un formato) y, si no falta ningún requisito, la solicitud queda completada.
const tituloDe = async (empresaId: string, sid: string) => (await conEmpresa(empresaId, (tx) => tx<{ titulo: string }[]>`
  SELECT COALESCE(NULLIF(btrim(servicio), ''), left(descripcion, 80)) AS titulo FROM solicitudes WHERE id = ${sid}`))[0]?.titulo ?? null;

async function alCompletar(a: Awaited<ReturnType<typeof exigirPermiso>>, empresaId: string, sid: string, titulo: string, r: ResultadoCompletar): Promise<Estado> {
  if (r.completada) {
    await avisarSolicitudLista({ firmaId: a.empresa.firma_id, empresaId, solicitudId: sid, titulo, cliente: a.empresa.nombre, usuarioId: a.usuario.id, hoy: hoyISO() });
  }
  volver(empresaId, sid);
  revalidatePath(`/firma/${a.empresa.firma_id}/solicitudes`);
  revalidatePath(`/e/${empresaId}/expediente`);
  if (r.faltan) return { ok: `Documento guardado. Para completarla ${r.faltan === 1 ? "falta 1 requisito obligatorio" : `faltan ${r.faltan} requisitos obligatorios`} por recibir.` };
  return { ok: r.completada ? "Completada: ya se le puede enviar al cliente." : "Documento cambiado." };
}

export async function cargarDocumentoSolicitud(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  const a = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  await exigirPermiso(empresaId, "adjuntar", "/solicitudes");
  if (!esUuid(sid)) return { error: "Esa solicitud no existe." };
  try {
    const archivos = await leerArchivos(fd, "archivo", 1);
    if (!archivos.length) return { error: "Elige el archivo del documento terminado." };
    const titulo = await tituloDe(empresaId, sid);
    if (!titulo) return { error: "Esa solicitud no existe." };
    const r = await conEmpresa(empresaId, async (tx) => {
      const [documento] = await guardarArchivos(tx, { empresaId, usuarioId: a.usuario.id, archivos, carpeta: "06", anio: Number(hoyISO().slice(0, 4)), descripcion: `Solicitud: ${titulo}`.slice(0, 200) });
      return ponerDocumento(tx, sid, documento);
    });
    return alCompletar(a, empresaId, sid, titulo, r);
  } catch (e) {
    return error(e);
  }
}

export async function usarDocumentoSolicitud(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  const a = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  const documento = String(fd.get("documento") ?? "");
  if (!esUuid(sid) || !esUuid(documento)) return { error: "Elige el documento." };
  try {
    const titulo = await tituloDe(empresaId, sid);
    if (!titulo) return { error: "Esa solicitud no existe." };
    const r = await conEmpresa(empresaId, (tx) => ponerDocumento(tx, sid, documento));
    return alCompletar(a, empresaId, sid, titulo, r);
  } catch (e) {
    return error(e);
  }
}

// Cuando el documento ya estaba y faltaba un requisito por marcar.
export async function completarSolicitudAccion(empresaId: string, sid: string, _: Estado): Promise<Estado> {
  const a = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(sid)) return { error: "Esa solicitud no existe." };
  try {
    const titulo = await tituloDe(empresaId, sid);
    if (!titulo) return { error: "Esa solicitud no existe." };
    const r = await conEmpresa(empresaId, (tx) => completarSolicitud(tx, sid));
    if (r.faltan) return { error: r.faltan === 1 ? "Falta 1 requisito obligatorio por recibir." : `Faltan ${r.faltan} requisitos obligatorios por recibir.` };
    return alCompletar(a, empresaId, sid, titulo, r);
  } catch (e) {
    return error(e);
  }
}

// ───── Requisitos de cada servicio (en la lista de precios de la empresa propia) ─────
export async function agregarRequisitoServicio(empresaId: string, servicioId: string, _: Estado, fd: FormData): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/servicios");
  if (!esUuid(servicioId)) return { error: "Ese servicio no existe." };
  try {
    const d = leerRequisito(fd);
    await conEmpresa(empresaId, async (tx) => {
      const [s] = await tx`SELECT 1 FROM servicios WHERE id = ${servicioId}`;
      if (!s) throw new ErrorTrabajo("Ese servicio no existe.");
      await tx`INSERT INTO requisitos_servicio (empresa_id, servicio_id, texto, obligatorio, orden)
               VALUES (${empresaId}, ${servicioId}, ${d.texto}, ${d.obligatorio}, COALESCE((SELECT max(orden) + 1 FROM requisitos_servicio WHERE servicio_id = ${servicioId}), 0))`;
    });
  } catch (e) {
    return error(e);
  }
  revalidatePath(`/e/${empresaId}/servicios`);
  return { ok: "Requisito agregado al servicio. Los trabajos nuevos lo traen." };
}

export async function quitarRequisitoServicio(empresaId: string, rid: string, _: Estado): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/servicios");
  if (!esUuid(rid)) return { error: "Ese requisito no existe." };
  try {
    await conEmpresa(empresaId, (tx) => tx`UPDATE requisitos_servicio SET activo = false WHERE id = ${rid}`);
  } catch (e) {
    return error(e);
  }
  revalidatePath(`/e/${empresaId}/servicios`);
  return { ok: "Quitado." };
}

// Entrega 11: la factura del anticipo del trabajo, y la final cuando viene de una cotización aceptada. Quedan en borrador para revisarlas.
async function facturarDesdeTrabajo(empresaId: string, sid: string, crear: (propia: string, usuarioId: string) => Promise<string>): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(sid)) return { error: "Ese trabajo no existe." };
  const propia = await propiaDe(empresa.firma_id);
  if (!propia) return { error: "Primero marca la empresa propia de la firma (Empresas Empire)." };
  await exigirPermiso(propia, "registrar", "/facturas");
  let facturaId: string;
  try {
    facturaId = await crear(propia, usuario.id);
  } catch (e) {
    return error(e);
  }
  volver(empresaId, sid);
  revalidatePath(`/e/${propia}`, "layout");
  redirect(`/e/${propia}/facturas/${facturaId}`);
}

export async function facturarAnticipoAccion(empresaId: string, sid: string, _: Estado, fd: FormData): Promise<Estado> {
  const pct = leerMonto(String(fd.get("pct") ?? "").replace("%", "").trim());
  if (pct === null) return { error: "Escribe el porcentaje del anticipo." };
  return facturarDesdeTrabajo(empresaId, sid, (propia, usuarioId) =>
    conEmpresas((tx, en) => facturarAnticipoDeTrabajo(tx, en, { empresaId, propiaId: propia, solicitudId: sid, usuarioId, hoy: hoyISO(), pct })));
}

export async function facturaDeCotizacionAccion(empresaId: string, sid: string, _: Estado): Promise<Estado> {
  return facturarDesdeTrabajo(empresaId, sid, (propia, usuarioId) => conEmpresas(async (tx, en) => {
    await en(empresaId);
    const [s] = await tx<{ propuesta_id: string | null }[]>`SELECT propuesta_id FROM solicitudes WHERE id = ${sid} FOR UPDATE`;
    if (!s?.propuesta_id) throw new ErrorTrabajo("Este trabajo no tiene cotización.");
    await en(propia);
    const [p] = await tx<{ factura_id: string | null }[]>`
      SELECT (SELECT f.id FROM facturas f WHERE f.id = p.factura_id AND NOT f.anulada) AS factura_id FROM propuestas p WHERE p.id = ${s.propuesta_id} FOR UPDATE`;
    if (p?.factura_id) throw new ErrorTrabajo("La cotización ya tiene su factura.");
    const facturaId = await convertirEnFactura(tx, { empresaId: propia, usuarioId, propuestaId: s.propuesta_id, fecha: hoyISO() });
    await en(empresaId);
    await tx`UPDATE solicitudes SET factura_id = ${facturaId}, facturado_en = now(), cobro = 'aparte' WHERE id = ${sid}`;
    return facturaId;
  }));
}
