"use server";

import { precioPactado } from "@/lib/facturar-trabajo";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { esUuid, exigirPermiso } from "@/lib/acceso";
import { conEmpresa, conEmpresas, conUsuario, db, mensajeError, permitirSuspendido } from "@/lib/db";
import { anotarPendiente } from "@/lib/agenda-auxiliar";
import { ErrorExpediente, guardarArchivos, leerArchivos } from "@/lib/expediente";
import { tipoPorNombre } from "@/lib/solicitudes";
import { traerSubidas } from "@/lib/subidas";
import { esQuienAutoriza } from "@/lib/suspensiones";
import { urlApp } from "@/lib/enlaces";
import { facturarAlEntregar, type AlEntregar } from "@/lib/facturar-trabajo";
import {
  aceptarFormulario, cambiarSolicitud, descartarFormulario, ErrorFormulario, ESTADOS_SOLICITUD, nuevoToken, ORIGENES_SOLICITUD, ponerEnlace,
  PRIORIDADES, SECCIONES_FICHA, TIPOS_FORMULARIO,
} from "@/lib/formularios";
import { aCentavos, hoyISO } from "@/lib/montos";
import { puede } from "@/lib/permisos";
import { precioPara, preciosVigentes } from "@/lib/precios";
import { guardarPropuesta } from "@/lib/propuestas";
import { copiarRequisitos, encargarSolicitud, ErrorTipo } from "@/lib/tipos-solicitud";
import { tieneConstancia } from "@/lib/novedades";
import { cobrarAlCrear, leerCobroAlCrear, type CobroAlCrear } from "@/lib/cobro-al-crear";
import { ErrorTrabajo } from "@/lib/trabajos";
import type { Estado } from "../../acciones-cuenta";

// Bloque 6, entrega 6a: formularios en línea (enviar, aceptar, descartar) y solicitudes del cliente (anotar, mover y cotizar).

const mensaje = (e: unknown) => (e instanceof ErrorFormulario ? e.message : mensajeError(e));
const volver = (id: string) => revalidatePath(`/e/${id}/solicitudes`);

export async function crearFormulario(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  const tipo = String(fd.get("tipo") ?? "");
  if (!(tipo in TIPOS_FORMULARIO)) return { error: "Elige el formulario." };
  // Solo el levantamiento tiene versión simple (P2c.4); los demás formularios son como siempre.
  const modo = tipo === "levantamiento" && String(fd.get("modo") ?? "") === "simple" ? "simple" : "completo";
  try {
    await conEmpresa(empresaId, (tx) => tx`INSERT INTO formularios (empresa_id, tipo, modo, creado_por) VALUES (${empresaId}, ${tipo}, ${modo}, ${usuario.id})`);
  } catch (e) {
    return { error: mensaje(e) };
  }
  volver(empresaId);
  return { ok: `${TIPOS_FORMULARIO[tipo].nombre}${modo === "simple" ? " (simple)" : ""}: ya se puede enviar por WhatsApp o copiar su enlace.` };
}

// Enlace para copiar y mandarlo por otro medio. Reemplaza el anterior (el que se haya mandado antes deja de funcionar).
export async function enlaceParaCopiar(empresaId: string, formularioId: string): Promise<Estado> {
  await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(formularioId)) return { error: "Ese formulario no existe." };
  const token = nuevoToken();
  try {
    await conEmpresa(empresaId, (tx) => ponerEnlace(tx, formularioId, token));
  } catch (e) {
    return { error: mensaje(e) };
  }
  volver(empresaId);
  return { ok: `Enlace (vale 30 días; el anterior dejó de funcionar): ${await urlApp()}/f/${token}` };
}

export async function aceptarFormularioAccion(empresaId: string, formularioId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, permisos } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(formularioId)) return { error: "Ese formulario no existe." };
  const secciones = Object.keys(SECCIONES_FICHA).filter((s) => fd.get(`sec_${s}`) === "on" && (s !== "empleados" || puede(permisos, "empresa")));
  try {
    await conEmpresa(empresaId, (tx) => aceptarFormulario(tx, { formularioId, empresaId, secciones, usuarioId: usuario.id }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  volver(empresaId);
  revalidatePath(`/e/${empresaId}/empresa`);
  revalidatePath(`/e/${empresaId}/expediente`);
  return { ok: "Datos cargados." };
}

export async function descartarFormularioAccion(empresaId: string, formularioId: string): Promise<Estado> {
  const { usuario } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(formularioId)) return { error: "Ese formulario no existe." };
  try {
    await conEmpresa(empresaId, (tx) => descartarFormulario(tx, formularioId, usuario.id));
  } catch (e) {
    return { error: mensaje(e) };
  }
  volver(empresaId);
  return { ok: "Formulario descartado: su enlace ya no funciona." };
}

// Anotar una solicitud (rediseño, entrega 4): quién la pide, qué pide, lo que hay que pedirle, quién la trabaja y cómo se cobra. El
// servicio que se escribe queda como tipo de solicitud. Siempre le cae a alguien en la agenda y se sigue a su ficha.
export async function registrarSolicitud(empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, empresa, adminFirma } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  const v = (k: string) => String(fd.get(k) ?? "").trim();
  const origen = v("origen") || "whatsapp", prioridad = v("prioridad") || "media";
  const escrito = v("servicio").replace(/\s+/g, " ").slice(0, 120);
  if (!(origen in ORIGENES_SOLICITUD) || !(prioridad in PRIORIDADES)) return { error: "Revisa las opciones." };
  const descripcion = v("descripcion").slice(0, 2000) || escrito;
  const fecha = v("fecha_requerida") || null;
  const responsable = v("responsable");
  if (!descripcion) return { error: "Escribe el servicio o el detalle de lo que pide el cliente." };
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: "La fecha no es válida." };
  const [m] = esUuid(responsable) ? await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${empresa.firma_id} AND usuario_id = ${responsable}` : [];
  if (!m) return { error: "Elige el responsable de la lista." };
  let sid: string;
  let cobro: CobroAlCrear | null = null;
  let resultado = "";
  try {
    cobro = await leerCobroAlCrear(fd, usuario.id); // se revisa antes de guardar nada
    await traerSubidas(fd, usuario.id);
    const archivos = await leerArchivos(fd, "adjunto", 5);
    const conTipo = await tipoPorNombre(empresa.firma_id, usuario.id, escrito);
    const servicio = conTipo?.nombre ?? (escrito || null);
    const servicioId = cobro?.cobro === "aparte" ? cobro.servicioId ?? conTipo?.servicio_id ?? null : conTipo?.servicio_id ?? null;
    const autoriza = await esQuienAutoriza(empresa.firma_id, usuario.id);
    sid = await conEmpresa(empresaId, async (tx) => {
      if (autoriza) await permitirSuspendido(tx);
      const [{ id }] = await tx<{ id: string }[]>`
        INSERT INTO solicitudes (empresa_id, origen, tipo, servicio_id, servicio, descripcion, fecha_requerida, prioridad, responsable_id, creado_por, tipo_solicitud_id,
                                 contacto_nombre, contacto_telefono, notas)
        VALUES (${empresaId}, ${origen}, 'servicio', ${servicioId}, ${servicio}, ${descripcion}, ${fecha}, ${prioridad}, ${responsable}, ${usuario.id}, ${conTipo?.id ?? null},
                ${v("contacto").slice(0, 120) || null}, ${v("telefono").slice(0, 40) || null}, ${v("notas").slice(0, 2000) || null})
        RETURNING id`;
      if (conTipo) await copiarRequisitos(tx, empresaId, id, conTipo.requisitos);
      await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos, entidad: "solicitud_adjunto", entidadId: id, carpeta: null, anio: null, descripcion: "Lo que mandó el cliente" });
      return id;
    });
    await encargarSolicitud({ firmaId: empresa.firma_id, empresaId, solicitudId: sid, titulo: servicio ?? descripcion, responsableId: responsable, usuarioId: usuario.id, hoy: hoyISO(), entrega: fecha });
    if (cobro) resultado = await cobrarAlCrear({ firmaId: empresa.firma_id, empresaId, solicitudId: sid, usuarioId: usuario.id, adminFirma, datos: cobro });
  } catch (e) {
    return { error: e instanceof ErrorTrabajo || e instanceof ErrorExpediente || e instanceof ErrorTipo ? e.message : mensaje(e) };
  }
  volver(empresaId);
  revalidatePath(`/firma/${empresa.firma_id}`, "layout");
  // Si nació de un pendiente de la agenda, ese pendiente queda realizado: ahora lo sigue el de la solicitud.
  const tarea = v("tarea");
  if (esUuid(tarea)) {
    await conUsuario(usuario.id, (tx) => anotarPendiente(tx, { firmaId: empresa.firma_id, tareaId: tarea, usuarioId: usuario.id, accion: "hecha", comentario: "Se creó la solicitud.", hoy: hoyISO() }))
      .catch(() => null); // si ya estaba realizado, no pasa nada
  }
  redirect(`/e/${empresaId}/solicitudes/${sid}?${["nueva=1", resultado].filter(Boolean).join("&")}`);
}

export async function cambiarEstadoSolicitud(empresaId: string, solicitudId: string, estado: string): Promise<Estado> {
  const { usuario, empresa, propia: esPropia } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(solicitudId) || !(estado in ESTADOS_SOLICITUD)) return { error: "Datos no válidos." };
  if (estado === "completada") return { error: "Se completa cargando su documento." };
  try {
    if (estado === "entregada" && !esPropia && !(await conEmpresa(empresaId, (tx) => tieneConstancia(tx, solicitudId)))) {
      return { error: "Para concluirla, carga primero lo que se le entregó al cliente (el documento o la foto) en «Comentarios y constancias»." };
    }
    await conEmpresa(empresaId, (tx) => cambiarSolicitud(tx, solicitudId, estado));
  } catch (e) {
    return { error: mensaje(e) };
  }
  volver(empresaId);
  if (estado !== "entregada" || esPropia) return { ok: `Solicitud ${ESTADOS_SOLICITUD[estado].toLowerCase()}.` };
  // Al entregar, la factura queda sola en borrador (si no hay duda de que ya esté cobrada) y se muestra qué pasó con ella.
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${empresa.firma_id}`;
  if (!f?.propia) return { ok: "Solicitud entregada." };
  const propia = f.propia;
  let factura: AlEntregar;
  try {
    factura = await conEmpresas((tx, en) => facturarAlEntregar(tx, en, { empresaId, propiaId: propia, solicitudId, usuarioId: usuario.id, hoy: hoyISO() }));
  } catch (e) {
    console.error(e);
    factura = "error";
  }
  revalidatePath(`/e/${propia}/facturas`);
  revalidatePath(`/e/${empresaId}/solicitudes/${solicitudId}`);
  redirect(`/e/${empresaId}/solicitudes/${solicitudId}?factura=${factura}`);
}

// «Cotizar»: un borrador de propuesta en la empresa propia de la firma, con el servicio pedido y el precio de la categoría del
// cliente (bloque 2). La solicitud queda «cotizada» con el número de la propuesta.
// Con precio pactado en el trabajo, la cotización lo respeta: más que la lista, ese es; menos, se ve como descuento.
function enPropuesta(lista: bigint, pactado: string | null) {
  const p = precioPactado(lista, pactado === null ? null : aCentavos(pactado));
  return { precioLista: p.precio, descuento: p.descuento };
}

export async function cotizarSolicitud(empresaId: string, solicitudId: string, _?: Estado): Promise<Estado> {
  const { usuario, empresa } = await exigirPermiso(empresaId, "registrar", "/solicitudes");
  if (!esUuid(solicitudId)) return { error: "Esa solicitud no existe." };
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${empresa.firma_id}`;
  if (!f?.propia) return { error: "Primero marca la empresa propia de la firma (Empresas Empire)." };
  const propia = f.propia;
  await exigirPermiso(propia, "registrar", "/propuestas");
  try {
    const [s] = await conEmpresa(empresaId, (tx) => tx<{ estado: string; servicio_id: string | null; servicio: string | null; descripcion: string; fecha_requerida: string | null; propuesta_id: string | null; pactado: string | null }[]>`
      SELECT precio::text AS pactado, estado, servicio_id, servicio, descripcion, to_char(fecha_requerida, 'YYYY-MM-DD') AS fecha_requerida, propuesta_id FROM solicitudes WHERE id = ${solicitudId}`);
    if (!s) return { error: "Esa solicitud no existe." };
    if (["completada", "entregada", "descartada", "cancelada"].includes(s.estado)) return { error: "Ese trabajo ya se cerró." };
    // Una sola cotización viva por trabajo: otra solo si la anterior se rechazó o ya no existe.
    if (s.propuesta_id && (await conEmpresa(propia, (tx) => tx`SELECT 1 FROM propuestas WHERE id = ${s.propuesta_id} AND estado <> 'rechazada'`)).length) {
      return { error: "Este trabajo ya tiene su cotización." };
    }
    const hoy = hoyISO();
    const propuesta = await conEmpresa(propia, async (tx) => {
      const [c] = await tx<{ id: string; categoria: string | null }[]>`SELECT id, categoria_vigente(clientes) AS categoria FROM clientes WHERE empresa_vinculada_id = ${empresaId}`;
      if (!c) throw new ErrorFormulario("Este cliente todavía no está en la facturación de la empresa propia.");
      const [sv] = s.servicio_id ? await tx<{ id: string; nombre: string; precio: string; impuesto_id: string | null; impuesto_adicional_id: string | null; unidad_id: string | null }[]>`
        SELECT id, nombre, precio::text, impuesto_id, impuesto_adicional_id, unidad_id FROM servicios WHERE id = ${s.servicio_id}` : [];
      const [itbis] = await tx<{ id: string }[]>`SELECT id FROM impuestos WHERE tipo = 'itbis' AND activo ORDER BY tasa DESC LIMIT 1`;
      const impuestoId = sv?.impuesto_id ?? itbis?.id;
      if (!impuestoId) throw new ErrorFormulario("La empresa propia no tiene configurado el ITBIS.");
      const precio = sv ? precioPara(sv.precio, (await preciosVigentes(tx, hoy)).get(sv.id), c.categoria).precio : "0.00";
      const vence = new Date(Date.parse(`${hoy}T00:00:00Z`) + 15 * 86400000).toISOString().slice(0, 10);
      const id = await guardarPropuesta(tx, {
        empresaId: propia, usuarioId: usuario.id, clienteId: c.id, fecha: hoy, validaHasta: vence, requisitos: null, anticipoPct: "0",
        formaPago: null, entrega: s.fecha_requerida, notas: `Según la solicitud del cliente: ${s.descripcion}`.slice(0, 1000),
        lineas: [{ servicioId: sv?.id ?? null, descripcion: sv?.nombre ?? s.servicio ?? s.descripcion.slice(0, 200), cantidad: 10000n,
          ...enPropuesta(aCentavos(precio), s.pactado), impuestoId, adicionalId: sv?.impuesto_adicional_id ?? null, unidadId: sv?.unidad_id ?? null }],
      });
      const [{ numero }] = await tx<{ numero: number }[]>`SELECT numero FROM propuestas WHERE id = ${id}`;
      return { id, numero };
    });
    await conEmpresa(empresaId, (tx) => tx`
      UPDATE solicitudes SET estado = CASE WHEN estado = 'recibida' THEN 'cotizada' ELSE estado END, propuesta_id = ${propuesta.id}, propuesta_numero = ${propuesta.numero} WHERE id = ${solicitudId}`);
    revalidatePath(`/e/${empresaId}/solicitudes`, "layout");
    revalidatePath(`/firma/${empresa.firma_id}/tramites`, "layout");
    return { ok: `Borrador de la propuesta n.º ${propuesta.numero} creado: revísalo y envíalo.` };
  } catch (e) {
    return { error: mensaje(e) };
  }
}
