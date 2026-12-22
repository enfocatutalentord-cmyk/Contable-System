import { createHash, randomBytes } from "node:crypto";
import { cambiarNotificacion } from "./bitacora.ts";
import { ponerEnlace } from "./formularios.ts";
import { db, type Tx } from "./db.ts";
import { esPeriodo, nombrePeriodo } from "./igualas.ts";
import { puedeEnviarse, SIN_VERIFICAR } from "./igualas-db.ts";
import { devolverReporte, marcarReporteEnviado, reporteDelCobro } from "./reporte-del-cobro.ts";
import { fechaLarga, verHora } from "./agenda.ts";
import { ponerEnlaceFirma } from "./firma-digital.ts";
import { detalleParaCliente, ESTADO_PARA_CLIENTE, listarRequisitosTramite } from "./tramites.ts";
import { listarRequisitos, textoRequisitos } from "./trabajos.ts";
import { type Datos, HORAS_DESHACER, llenar, sinNombre, telefonoWa } from "./mensajes.ts";
import { hoyISO, verFecha, verMonto } from "./montos.ts";

// Bloque 3, entrega 3c: lo de los mensajes de WhatsApp que toca la base (plantillas de la firma, datos de cada documento,
// enlaces seguros de 30 días y el registro de lo enviado, que pasa a la bitácora).

export class ErrorMensaje extends Error {}

export type Plantilla = { id: string; clave: string; orden: number; nombre: string; texto: string; editado_por: string | null; editado: string | null };
export const TIPOS_REF = ["factura", "cobro", "propuesta", "notificacion", "reporte", "proyeccion", "expediente", "formulario", "diagnostico", "tramite", "cita", "firma", "entrega", "pedido", "entrega_solicitud", "pedido_tramite", "cronograma", "bienvenida", "programado"] as const;
export type Ref = { tipo: (typeof TIPOS_REF)[number]; id: string };
export type Destinatario = { nombre: string | null; empresa: string; telefono: string | null; grupo: string | null };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const nuevoToken = () => randomBytes(24).toString("base64url");

export const plantillasDe = (firmaId: string) => db()<Plantilla[]>`
  SELECT p.id, p.clave, p.orden, p.nombre, p.texto, u.nombre AS editado_por, to_char(p.editado AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI') AS editado
    FROM plantillas_mensaje p LEFT JOIN usuarios u ON u.id = p.editado_por WHERE p.firma_id = ${firmaId} ORDER BY p.orden, p.nombre`;

// Contacto principal de una empresa de la firma (su WhatsApp, o el teléfono) y el grupo de WhatsApp guardado en la ficha.
// Lee con la conexión dueña fijando la empresa: sirve también para el cliente enlazado de la empresa propia.
export async function contactoDeEmpresa(empresaId: string): Promise<Destinatario | null> {
  const [c] = await db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${empresaId}, true)`;
    return tx<{ empresa: string; grupo: string | null; nombre: string | null; telefono: string | null }[]>`
      SELECT e.nombre AS empresa, e.grupo_whatsapp AS grupo, c.nombre, COALESCE(NULLIF(c.whatsapp, ''), NULLIF(c.telefono, ''), NULLIF(e.telefono, '')) AS telefono
        FROM empresas e
        LEFT JOIN LATERAL (SELECT nombre, whatsapp, telefono FROM contactos_empresa
                            WHERE empresa_id = e.id ORDER BY array_position(ARRAY['principal', 'alterno', 'representante', 'gerente'], rol) LIMIT 1) c ON true
       WHERE e.id = ${empresaId}`;
  });
  return c ? { empresa: c.empresa, grupo: c.grupo, nombre: c.nombre, telefono: telefonoWa(c.telefono) } : null;
}

// Destinatario de un documento de ventas: si el cliente es una empresa de la firma, su ficha; si no, los datos del cliente.
async function deCliente(tx: Tx, clienteId: string): Promise<Destinatario> {
  const [c] = await tx<{ nombre: string; telefono: string | null; vinculada: string | null }[]>`
    SELECT nombre, telefono, empresa_vinculada_id AS vinculada FROM clientes WHERE id = ${clienteId}`;
  const ficha = c?.vinculada ? await contactoDeEmpresa(c.vinculada) : null;
  if (ficha) return { ...ficha, empresa: c.nombre, telefono: ficha.telefono ?? telefonoWa(c.telefono) };
  return { nombre: null, empresa: c?.nombre ?? "", telefono: telefonoWa(c?.telefono), grupo: null };
}

export type Preparado = { texto?: string | null; datos: Datos; destinatario: Destinatario; enlace: { tipo: "factura" | "iguala" | "propuesta" | "documento" | "reporte" | "proyeccion" | "formulario" | "diagnostico" | "firma" | "cronograma" | "bienvenida"; refId: string; titulo: string } | null };

// El correo al que se le escribe: el del cliente en la facturación para sus facturas; si no, el del contacto principal o el de la ficha.
export async function correoDe(tx: Tx, empresaId: string, ref: Ref | null): Promise<string | null> {
  let empresa = empresaId;
  if (ref && (ref.tipo === "factura" || ref.tipo === "cobro" || ref.tipo === "propuesta")) {
    const tabla = ref.tipo === "factura" ? "facturas" : ref.tipo === "cobro" ? "cobros" : "propuestas";
    const [c] = await tx<{ email: string | null; vinculada: string | null }[]>`
      SELECT c.email, c.empresa_vinculada_id AS vinculada FROM ${tx(tabla)} x JOIN clientes c ON c.id = x.cliente_id WHERE x.id = ${ref.id}`;
    if (c?.email?.trim()) return c.email.trim();
    if (!c?.vinculada) return null;
    empresa = c.vinculada;
  }
  const [f] = await db().begin(async (sql) => {
    await sql`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    return sql<{ correo: string | null }[]>`
      SELECT COALESCE((SELECT NULLIF(btrim(correo), '') FROM contactos_empresa WHERE empresa_id = e.id AND NULLIF(btrim(correo), '') IS NOT NULL
                        ORDER BY array_position(ARRAY['principal', 'alterno', 'representante', 'gerente'], rol) LIMIT 1), NULLIF(btrim(e.correo), '')) AS correo
        FROM empresas e WHERE e.id = ${empresa}`;
  });
  return f?.correo ?? null;
}

// Datos del documento para llenar el mensaje y, si lleva PDF, qué se comparte por el enlace seguro. Corre en conEmpresa.
export async function datosDe(tx: Tx, empresaId: string, ref: Ref | null): Promise<Preparado> {
  if (!ref) {
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { datos: {}, destinatario, enlace: null };
  }
  if (ref.tipo === "programado") {
    // Un mensaje programado (rediseño, entrega 8): el saludo de la semana, un cumpleaños, un aniversario…
    const [m] = await tx<{ fecha: string; persona: string | null; anios: number | null }[]>`
      SELECT to_char(fecha, 'YYYYMM') AS fecha, persona, anios FROM mensajes_programados WHERE id = ${ref.id}`;
    if (!m) throw new ErrorMensaje("Ese mensaje ya no está pendiente.");
    const contacto = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    const destinatario = m.persona ? { ...contacto, nombre: m.persona } : contacto;
    return { destinatario, datos: { mes: nombrePeriodo(m.fecha), ...(m.anios ? { "años": String(m.anios) } : {}) } as Datos, enlace: null };
  }
  if (ref.tipo === "bienvenida") {
    // La carta de bienvenida con la lista de gastos, los documentos y el manual, por enlace seguro.
    if (ref.id !== empresaId) throw new ErrorMensaje("Documento no válido.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: {}, enlace: { tipo: "bienvenida", refId: ref.id, titulo: "Bienvenida" } };
  }
  if (ref.tipo === "factura") {
    const [f] = await tx<{ cliente_id: string; ncf: string | null; total: string; saldo: string | null; periodo: string | null; fecha: string; estado: string; anulada: boolean; moneda: string; iguala: boolean; activacion: boolean }[]>`
      SELECT f.cliente_id, f.ncf, f.total::text, s.saldo::text, f.periodo, to_char(f.fecha, 'YYYYMM') AS fecha, f.estado, f.anulada, f.moneda,
             (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL) AS iguala,
             EXISTS (SELECT 1 FROM suspensiones z WHERE z.factura_cargo_id = f.id) AS activacion
        FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id WHERE f.id = ${ref.id}`;
    if (!f || f.estado !== "emitida" || f.anulada) throw new ErrorMensaje("Solo se envían facturas emitidas y vigentes.");
    if (f.iguala && !(await puedeEnviarse(tx, ref.id))) throw new ErrorMensaje(SIN_VERIFICAR);
    const destinatario = await deCliente(tx, f.cliente_id);
    const pendiente = f.saldo !== null && Number(f.saldo) > 0 && Number(f.saldo) < Number(f.total);
    const reporte = f.iguala ? await reporteDelCobro(empresaId, ref.id) : null;
    const titulo = reporte ? `Factura ${f.ncf}, estado de cuenta y reporte de ${nombrePeriodo(reporte.periodo)}` : `Factura ${f.ncf} y estado de cuenta`;
    // Las recurrentes guardan en «periodo» una fecha: para ellas vale el mes de la factura.
    return {
      destinatario,
      datos: { mes: nombrePeriodo(f.periodo && esPeriodo(f.periodo) ? f.periodo : f.fecha), monto: verMonto(pendiente ? f.saldo : f.total), número: f.ncf ?? "" },
      enlace: f.iguala || f.activacion ? { tipo: "iguala", refId: ref.id, titulo } : { tipo: "factura", refId: ref.id, titulo: `Factura ${f.ncf}` },
    };
  }
  if (ref.tipo === "cobro") {
    const [c] = await tx<{ cliente_id: string; numero: number; monto: string; anulado: boolean; concepto: string | null }[]>`
      SELECT c.cliente_id, c.numero, COALESCE((SELECT sum(a.monto) FROM aplicaciones_cobro a WHERE a.cobro_id = c.id), c.recibido)::text AS monto, c.anulado,
             (SELECT string_agg(COALESCE(CASE WHEN f.periodo IS NOT NULL THEN 'la iguala de ' END, 'la factura ') ||
                                COALESCE(f.periodo, f.ncf), ', ' ORDER BY f.fecha)
                FROM aplicaciones_cobro a JOIN facturas f ON f.id = a.factura_id WHERE a.cobro_id = c.id) AS concepto
        FROM cobros c WHERE c.id = ${ref.id}`;
    if (!c || c.anulado) throw new ErrorMensaje("El cobro no existe o está anulado.");
    const concepto = (c.concepto ?? "").replace(/\b(\d{6})\b/g, (p) => nombrePeriodo(p));
    return { destinatario: await deCliente(tx, c.cliente_id), datos: { monto: verMonto(c.monto), concepto: concepto || `el recibo n.º ${c.numero}` }, enlace: null };
  }
  if (ref.tipo === "propuesta") {
    const [p] = await tx<{ cliente_id: string; numero: number; servicio: string | null }[]>`
      SELECT p.cliente_id, p.numero, (SELECT descripcion FROM lineas_propuesta l WHERE l.propuesta_id = p.id ORDER BY l.orden LIMIT 1) AS servicio
        FROM propuestas p WHERE p.id = ${ref.id}`;
    if (!p) throw new ErrorMensaje("La propuesta no existe.");
    return {
      destinatario: await deCliente(tx, p.cliente_id), datos: { servicio: p.servicio ?? "" },
      enlace: { tipo: "propuesta", refId: ref.id, titulo: `Propuesta n.º ${p.numero}` },
    };
  }
  if (ref.tipo === "formulario") {
    // Formulario en línea (bloque 6a): el enlace es el del formulario (/f/…), no un documento.
    const [f] = await tx<{ tipo: string; estado: string }[]>`SELECT tipo, estado FROM formularios WHERE id = ${ref.id}`;
    if (!f || f.estado !== "pendiente") throw new ErrorMensaje("Ese formulario ya se respondió o se cerró.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    const titulo = ({ ficha: "Ficha de Registro", constitucion: "Formulario de Constitución", solicitud: "Solicitud de Servicio", levantamiento: "Levantamiento contable" } as Record<string, string>)[f.tipo];
    return { destinatario, datos: {}, enlace: { tipo: "formulario", refId: ref.id, titulo } };
  }
  if (ref.tipo === "expediente") {
    // Un documento del expediente (bloque 5a): sale con «Documento listo» y su nombre.
    const [d] = await tx<{ nombre: string; descripcion: string | null }[]>`
      SELECT nombre, descripcion FROM documentos WHERE id = ${ref.id} AND entidad IN ('expediente', 'tramite', 'solicitud') AND NOT eliminado`;
    if (!d) throw new ErrorMensaje("Ese documento ya no está en el expediente.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    const titulo = (d.descripcion || d.nombre).slice(0, 190);
    return { destinatario, datos: { documento: titulo } as Datos, enlace: { tipo: "documento", refId: ref.id, titulo } };
  }
  if (ref.tipo === "diagnostico") {
    // Informe de diagnóstico (6b.3): solo el aprobado.
    const [d] = await tx<{ ok: boolean }[]>`SELECT diagnostico_aprobado_en IS NOT NULL AS ok FROM formularios WHERE id = ${ref.id} AND tipo = 'levantamiento'`;
    if (!d?.ok) throw new ErrorMensaje("El informe se envía cuando está aprobado.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: {}, enlace: { tipo: "diagnostico", refId: ref.id, titulo: "Informe de diagnóstico" } };
  }
  if (ref.tipo === "proyeccion") {
    // Proyección de cierre fiscal (bloque 4c): la que se preparó para el cliente.
    const [p] = await tx<{ periodo: string }[]>`SELECT periodo FROM proyecciones_fiscales WHERE id = ${ref.id}`;
    if (!p) throw new ErrorMensaje("Prepara primero la proyección para el cliente.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: { mes: nombrePeriodo(p.periodo) }, enlace: { tipo: "proyeccion", refId: ref.id, titulo: `Proyección de cierre a ${nombrePeriodo(p.periodo)}` } };
  }
  if (ref.tipo === "pedido") {
    // Pedir los requisitos de una solicitud (5b): la lista de lo que falta hoy y, si su tipo tiene mensaje propio, ese texto.
    const [s] = await tx<{ servicio: string | null; tipo_solicitud_id: string | null }[]>`SELECT servicio, tipo_solicitud_id FROM solicitudes WHERE id = ${ref.id}`;
    if (!s) throw new ErrorMensaje("Esa solicitud no existe.");
    const requisitos = textoRequisitos(await listarRequisitos(tx, ref.id));
    if (!requisitos) throw new ErrorMensaje("No falta ningún requisito por pedir.");
    const [t] = s.tipo_solicitud_id
      ? await db()<{ mensaje: string | null }[]>`SELECT t.mensaje FROM tipos_solicitud t JOIN empresas e ON e.firma_id = t.firma_id WHERE t.id = ${s.tipo_solicitud_id} AND e.id = ${empresaId}`
      : [];
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { texto: t?.mensaje ?? null, destinatario, datos: { servicio: s.servicio ?? "su solicitud", requisitos }, enlace: null };
  }
  if (ref.tipo === "pedido_tramite") {
    // Pedir los requisitos de un trámite (6a): lo que falta hoy y, si su tipo tiene mensaje propio, ese texto.
    const [t] = await tx<{ tipo: string; plantilla_id: string | null }[]>`SELECT tipo, plantilla_id FROM tramites WHERE id = ${ref.id}`;
    if (!t) throw new ErrorMensaje("Ese trámite no existe.");
    const requisitos = textoRequisitos(await listarRequisitosTramite(tx, ref.id));
    if (!requisitos) throw new ErrorMensaje("No falta ningún requisito por pedir.");
    const [tipo] = t.plantilla_id
      ? await db()<{ mensaje: string | null }[]>`SELECT mensaje FROM plantillas_tramite WHERE id = ${t.plantilla_id}
          AND firma_id = (SELECT firma_id FROM empresas WHERE id = ${empresaId})`
      : [];
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { texto: tipo?.mensaje ?? null, destinatario, datos: { servicio: t.tipo, requisitos }, enlace: null };
  }
  if (ref.tipo === "entrega_solicitud") {
    // Lo terminado de una solicitud (5b): el mensaje lleva el enlace seguro a su documento.
    const [s] = await tx<{ servicio: string | null; descripcion: string; estado: string; documento_id: string | null; documento: string | null }[]>`
      SELECT s.servicio, s.descripcion, s.estado, d.id AS documento_id, d.nombre AS documento
        FROM solicitudes s LEFT JOIN documentos d ON d.id = s.documento_id AND NOT d.eliminado WHERE s.id = ${ref.id}`;
    if (!s) throw new ErrorMensaje("Esa solicitud no existe.");
    if (!["completada", "entregada"].includes(s.estado)) throw new ErrorMensaje("Se envía cuando la solicitud está completada.");
    if (!s.documento_id) throw new ErrorMensaje("La solicitud no tiene su documento: cárgalo primero.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    const servicio = s.servicio ?? s.descripcion.slice(0, 80);
    return { destinatario, datos: { servicio }, enlace: { tipo: "documento", refId: s.documento_id, titulo: `${servicio}: ${s.documento}`.slice(0, 190) } };
  }
  if (ref.tipo === "tramite") {
    // Estado del trámite (P2e.3): el mensaje sale armado con el estado de hoy y no lleva enlace.
    const [t] = await tx<{ tipo: string; institucion: string; etapa: string; espera_motivo: string | null; espera_hasta: string | null; respuesta: string | null; plazo: string }[]>`
      SELECT tipo, institucion, etapa, espera_motivo, to_char(espera_hasta, 'YYYY-MM-DD') AS espera_hasta, respuesta, to_char(plazo, 'YYYY-MM-DD') AS plazo
        FROM tramites WHERE id = ${ref.id}`;
    if (!t) throw new ErrorMensaje("Ese trámite no existe.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: { "trámite": t.tipo, estado: ESTADO_PARA_CLIENTE[t.etapa] ?? t.etapa, detalle: detalleParaCliente({ ...t, plazo: t.plazo >= hoyISO() ? t.plazo : null }) }, enlace: null }; // una fecha ya pasada no se le promete
  }
  if (ref.tipo === "cronograma") {
    // El cronograma del trámite (6b): una página sin cuenta donde el cliente ve en qué paso va y cuándo se le entrega.
    const [t] = await tx<{ tipo: string; estado: string }[]>`SELECT tipo, estado FROM tramites WHERE id = ${ref.id}`;
    if (!t) throw new ErrorMensaje("Ese trámite no existe.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: { "trámite": t.tipo }, enlace: { tipo: "cronograma", refId: ref.id, titulo: `Cronograma: ${t.tipo}`.slice(0, 190) } };
  }
  if (ref.tipo === "entrega") {
    // La entrega de un trámite terminado (entrega D): el mensaje lleva el enlace seguro al documento que se entrega.
    const [t] = await tx<{ tipo: string; etapa: string; documento_id: string | null; documento: string | null }[]>`
      SELECT t.tipo, t.etapa, d.id AS documento_id, d.nombre AS documento
        FROM tramites t LEFT JOIN documentos d ON d.id = t.entrega_documento_id AND NOT d.eliminado WHERE t.id = ${ref.id}`;
    if (!t) throw new ErrorMensaje("Ese trámite no existe.");
    if (t.etapa !== "completado") throw new ErrorMensaje("La entrega se envía cuando el trámite está completado.");
    if (!t.documento_id) throw new ErrorMensaje("Elige primero el documento que se entrega.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: { "trámite": t.tipo }, enlace: { tipo: "documento", refId: t.documento_id, titulo: `${t.tipo}: ${t.documento}`.slice(0, 190) } };
  }
  if (ref.tipo === "firma") {
    // Pedir la firma de un documento (P3e): el enlace es el de la página para firmar (/firmar/…), no una descarga.
    const [s] = await tx<{ titulo: string; estado: string; firmante: string | null }[]>`SELECT titulo, estado, firmante FROM solicitudes_firma WHERE id = ${ref.id}`;
    if (!s) throw new ErrorMensaje("Esa solicitud de firma no existe.");
    if (!["pendiente", "vista"].includes(s.estado)) throw new ErrorMensaje("Esta solicitud ya se firmó, se rechazó o se canceló.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario: s.firmante ? { ...destinatario, nombre: s.firmante } : destinatario, datos: { documento: s.titulo }, enlace: { tipo: "firma", refId: ref.id, titulo: s.titulo } };
  }
  if (ref.tipo === "cita") {
    // Recordatorio de una cita (P3c): sale con «Confirmación de cita», la fecha, la hora y el lugar; sin enlace.
    const [c] = await tx<{ fecha: string; hora: string; modalidad: string; lugar: string | null; estado: string }[]>`
      SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora, 'HH24:MI') AS hora, modalidad, lugar, estado FROM citas WHERE id = ${ref.id}`;
    if (!c) throw new ErrorMensaje("Esa cita no existe.");
    if (c.estado !== "programada") throw new ErrorMensaje("El recordatorio se envía de las citas programadas.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    // Sin lugar escrito, una llamada o una reunión virtual igual se explican; una presencial deja [lugar] para escribirlo antes de enviar.
    const lugar = c.lugar ?? (c.modalidad === "llamada" ? "una llamada telefónica" : c.modalidad === "virtual" ? "una reunión virtual" : "");
    return { destinatario, datos: { fecha: fechaLarga(c.fecha), hora: verHora(c.hora), lugar }, enlace: null };
  }
  if (ref.tipo === "reporte") {
    // Reporte mensual (bloque 4b): solo aprobado; el enlace entrega el PDF de lo aprobado.
    const [r] = await tx<{ estado: string; periodo: string }[]>`SELECT estado, periodo FROM reportes_mensuales WHERE id = ${ref.id}`;
    if (!r || (r.estado !== "aprobado" && r.estado !== "enviado")) throw new ErrorMensaje("Genera primero el PDF del reporte.");
    const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
    return { destinatario, datos: { mes: nombrePeriodo(r.periodo) }, enlace: { tipo: "reporte", refId: ref.id, titulo: `Reporte de ${nombrePeriodo(r.periodo)}` } };
  }
  const [n] = await tx<{ tipo: string; periodo: string; concepto: string | null; monto: string; fecha_limite: string; documento_id: string | null }[]>`
    SELECT n.tipo, n.periodo, n.concepto, n.monto::text, to_char(n.fecha_limite, 'YYYY-MM-DD') AS fecha_limite,
           (SELECT d.id FROM documentos d WHERE d.entidad = 'notificacion' AND d.entidad_id = n.id AND NOT d.eliminado ORDER BY d.subido_en DESC LIMIT 1) AS documento_id
      FROM notificaciones_pago n WHERE n.id = ${ref.id}`;
  if (!n) throw new ErrorMensaje("La notificación no existe.");
  const destinatario = (await contactoDeEmpresa(empresaId)) ?? { nombre: null, empresa: "", telefono: null, grupo: null };
  const mes = nombrePeriodo(n.periodo);
  return {
    destinatario,
    datos: { mes, período: mes, monto: verMonto(n.monto), "fecha límite": verFecha(n.fecha_limite), declaración: n.concepto ?? (n.tipo === "tss" ? "la TSS" : "la DGII") },
    enlace: n.documento_id ? { tipo: "documento", refId: n.documento_id, titulo: `Notificación ${n.tipo.toUpperCase()} de ${mes}` } : null,
  };
}

// Texto listo: la plantilla con los datos del documento, el nombre del contacto y la empresa.
export function armarTexto(plantilla: string, p: Preparado, url: string | null, extra: Datos = {}): string {
  const texto = p.texto || plantilla;
  return llenar((p.destinatario.nombre || extra.nombre || p.datos.nombre)?.trim() ? texto : sinNombre(texto), {
    nombre: p.destinatario.nombre ?? undefined, empresa: p.destinatario.empresa, ...p.datos, ...extra, ...(url ? { enlace: url } : {}),
  });
}

// Registra el envío: guarda el enlace (solo su hash) si el mensaje lleva uno y deja la gestión en la bitácora (trigger).
// Si es una notificación de pago pendiente, queda «enviada».
export async function registrarEnvio(tx: Tx, d: {
  empresaId: string; usuarioId: string; clave: string; nombre: string; texto: string; destino: "contacto" | "elegir" | "correo"; telefono: string | null; correo?: string | null;
  ref: Ref | null; enlace: Preparado["enlace"]; token: string | null;
  adjunto?: boolean; // el archivo se envió en sí (sin enlace)
}): Promise<string> {
  const texto = d.texto.trim();
  if (!texto || texto.length > 4000) throw new ErrorMensaje("El mensaje va de 1 a 4,000 caracteres.");
  let enlaceId: string | null = null;
  if (d.enlace?.tipo === "formulario" && d.token && texto.includes(d.token)) {
    await ponerEnlace(tx, d.enlace.refId, d.token);
  } else if (d.enlace?.tipo === "firma" && d.token && texto.includes(d.token)) {
    await ponerEnlaceFirma(tx, { empresaId: d.empresaId, solicitudId: d.enlace.refId, token: d.token, usuarioId: d.usuarioId });
  } else if (d.enlace && d.token && texto.includes(d.token)) {
    [{ id: enlaceId }] = await tx<{ id: string }[]>`
      INSERT INTO enlaces_documento (empresa_id, token_hash, tipo, ref_id, titulo, creado_por)
      VALUES (${d.empresaId}, ${hashToken(d.token)}, ${d.enlace.tipo}, ${d.enlace.refId}, ${d.enlace.titulo}, ${d.usuarioId}) RETURNING id`;
  }
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO mensajes_enviados (empresa_id, clave, nombre, texto, destino, telefono, correo, ref_tipo, ref_id, enlace_id, adjunto, enviado_por)
    VALUES (${d.empresaId}, ${d.clave}, ${d.nombre}, ${texto}, ${d.destino}, ${d.destino === "contacto" ? d.telefono : null}, ${d.destino === "correo" ? d.correo ?? null : null},
            ${d.ref?.tipo ?? null}, ${d.ref?.id ?? null}, ${enlaceId}, ${!!d.adjunto}, ${d.usuarioId}) RETURNING id`;
  const entregado = !!enlaceId || !!d.adjunto;
  // El cobro de la iguala lleva el reporte aprobado de ese mes: queda como enviado.
  if (d.ref?.tipo === "factura" && d.enlace?.tipo === "iguala" && entregado) {
    const reporte = await reporteDelCobro(d.empresaId, d.ref.id);
    if (reporte) await marcarReporteEnviado(tx, reporte);
  }
  if (d.ref?.tipo === "tramite") await tx`UPDATE tramites SET etapa_avisada = etapa WHERE id = ${d.ref.id}`;
  // La entrega queda enviada solo si el mensaje salió con el enlace al documento.
  if (d.ref?.tipo === "entrega") {
    if (!entregado) throw new ErrorMensaje("El mensaje tiene que llevar el documento.");
    await tx`UPDATE tramites SET entrega_enviada = now(), etapa_avisada = etapa WHERE id = ${d.ref.id}`;
  }
  // La solicitud queda entregada solo si el mensaje salió con el enlace a su documento.
  if (d.ref?.tipo === "entrega_solicitud") {
    if (!entregado) throw new ErrorMensaje("El mensaje tiene que llevar el documento.");
    await tx`UPDATE solicitudes SET estado = 'entregada', entregada_en = now() WHERE id = ${d.ref.id} AND estado = 'completada'`;
  }
  // Pedirle los datos al cliente deja la solicitud «esperando al cliente».
  if (d.ref?.tipo === "pedido") await tx`UPDATE solicitudes SET estado = 'esperando' WHERE id = ${d.ref.id} AND estado IN ('recibida', 'en_proceso')`;
  if (d.ref?.tipo === "pedido_tramite") await tx`UPDATE tramites SET etapa = 'esperando' WHERE id = ${d.ref.id} AND etapa IN ('pendiente', 'en_proceso')`;
  if (d.ref?.tipo === "cita") await tx`UPDATE citas SET recordatorio_enviado = now() WHERE id = ${d.ref.id}`;
  if (d.ref?.tipo === "programado") await tx`UPDATE mensajes_programados SET estado = 'enviado', enviado_en = now(), error = NULL WHERE id = ${d.ref.id}`;
  if (d.ref?.tipo === "propuesta" && entregado) await tx`UPDATE propuestas SET estado = 'enviada' WHERE id = ${d.ref.id} AND estado = 'borrador'`;
  if (d.ref?.tipo === "reporte") await tx`UPDATE reportes_mensuales SET estado = 'enviado', enviado_en = now() WHERE id = ${d.ref.id} AND estado = 'aprobado'`;
  if (d.ref?.tipo === "notificacion") {
    const [n] = await tx<{ estado: string }[]>`SELECT estado FROM notificaciones_pago WHERE id = ${d.ref.id}`;
    if (n?.estado === "pendiente") await cambiarNotificacion(tx, d.ref.id, "enviada", d.usuarioId);
  }
  return id;
}

// Deshacer (el mismo día, quien lo envió o un administrador): quita el envío y su gestión, retira el enlace y, si la notificación
// quedó «enviada» por este mensaje, la devuelve a pendiente.
export async function deshacerEnvio(tx: Tx, d: { mensajeId: string; usuarioId: string; administrador: boolean }) {
  const [m] = await tx<{ enviado_por: string; enlace_id: string | null; adjunto: boolean; ref_tipo: string | null; ref_id: string | null; viejo: boolean; empresa_id: string }[]>`
    SELECT empresa_id, enviado_por, enlace_id, adjunto, ref_tipo, ref_id, enviado_en < now() - make_interval(hours => ${HORAS_DESHACER}) AS viejo
      FROM mensajes_enviados WHERE id = ${d.mensajeId} FOR UPDATE`;
  if (!m) throw new ErrorMensaje("Ese envío ya no está.");
  if (m.enviado_por !== d.usuarioId && !d.administrador) throw new ErrorMensaje("Solo quien lo envió (o un administrador) puede deshacerlo.");
  if (m.viejo) throw new ErrorMensaje(`Solo se deshace dentro de las ${HORAS_DESHACER} horas del envío.`);
  await tx`DELETE FROM mensajes_enviados WHERE id = ${d.mensajeId}`;
  if (m.enlace_id) await tx`UPDATE enlaces_documento SET revocado_en = now(), revocado_por = ${d.usuarioId} WHERE id = ${m.enlace_id} AND revocado_en IS NULL`;
  if (m.ref_tipo === "factura" && m.ref_id && (m.enlace_id || m.adjunto)) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'factura' AND ref_id = ${m.ref_id} AND (enlace_id IS NOT NULL OR adjunto)`;
    const reporte = otro ? null : await reporteDelCobro(m.empresa_id, m.ref_id);
    if (reporte) await devolverReporte(tx, reporte);
  }
  if (m.ref_tipo === "tramite" && m.ref_id) {
    // No se sabe de qué estado era el aviso que queda: se vuelve a pedir el aviso del estado de hoy.
    await tx`UPDATE tramites SET etapa_avisada = NULL WHERE id = ${m.ref_id}`;
  }
  if (m.ref_tipo === "entrega" && m.ref_id) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'entrega' AND ref_id = ${m.ref_id}`;
    if (!otro) await tx`UPDATE tramites SET entrega_enviada = NULL, etapa_avisada = NULL WHERE id = ${m.ref_id}`;
  }
  if (m.ref_tipo === "entrega_solicitud" && m.ref_id) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'entrega_solicitud' AND ref_id = ${m.ref_id}`;
    if (!otro) await tx`UPDATE solicitudes SET estado = 'completada', entregada_en = NULL WHERE id = ${m.ref_id} AND estado = 'entregada'`;
  }
  if (m.ref_tipo === "programado" && m.ref_id) await tx`UPDATE mensajes_programados SET estado = 'pendiente', enviado_en = NULL WHERE id = ${m.ref_id}`;
  if (m.ref_tipo === "cita" && m.ref_id) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'cita' AND ref_id = ${m.ref_id}`;
    if (!otro) await tx`UPDATE citas SET recordatorio_enviado = NULL WHERE id = ${m.ref_id}`;
  }
  if (m.ref_tipo === "propuesta" && m.ref_id && (m.enlace_id || m.adjunto)) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'propuesta' AND ref_id = ${m.ref_id}`;
    if (!otro) await tx`UPDATE propuestas SET estado = 'borrador' WHERE id = ${m.ref_id} AND estado = 'enviada'`;
  }
  if (m.ref_tipo === "reporte" && m.ref_id) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'reporte' AND ref_id = ${m.ref_id}`;
    if (!otro) await tx`UPDATE reportes_mensuales SET estado = 'aprobado', enviado_en = NULL WHERE id = ${m.ref_id} AND estado = 'enviado'`;
  }
  if (m.ref_tipo === "notificacion" && m.ref_id) {
    const [otro] = await tx`SELECT 1 FROM mensajes_enviados WHERE ref_tipo = 'notificacion' AND ref_id = ${m.ref_id}`;
    const [n] = await tx<{ estado: string }[]>`SELECT estado FROM notificaciones_pago WHERE id = ${m.ref_id}`;
    if (!otro && n?.estado === "enviada") await cambiarNotificacion(tx, m.ref_id, "pendiente", d.usuarioId);
  }
}

export async function quitarEnlace(tx: Tx, enlaceId: string, usuarioId: string) {
  const r = await tx`UPDATE enlaces_documento SET revocado_en = now(), revocado_por = ${usuarioId} WHERE id = ${enlaceId} AND revocado_en IS NULL`;
  if (!r.count) throw new ErrorMensaje("Ese enlace ya no está activo.");
}

// Para la descarga sin sesión: el enlace vigente que corresponde al token (se busca por su hash) y cuenta la descarga.
export async function enlaceVigente(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  const [e] = await db()<{ id: string; empresa_id: string; tipo: "factura" | "iguala" | "propuesta" | "documento" | "reporte" | "proyeccion" | "diagnostico" | "cronograma" | "bienvenida"; ref_id: string; titulo: string }[]>`
    UPDATE enlaces_documento SET descargas = descargas + 1, ultima_descarga = now()
     WHERE token_hash = ${hashToken(token)} AND revocado_en IS NULL AND vence > now()
     RETURNING id, empresa_id, tipo, ref_id, titulo`;
  return e ?? null;
}

export type EnlaceFila = { id: string; empresa_id: string; cliente: string; titulo: string; creado: string; vence: string; activo: boolean;
  estado: string; descargas: number; ultima: string | null; creado_por: string | null };

// Enlaces compartidos de todos los clientes de la firma (los más recientes primero).
export const enlacesDeFirma = (firmaId: string) => db()<EnlaceFila[]>`
  SELECT l.id, l.empresa_id, e.nombre AS cliente, l.titulo, to_char(l.creado AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI') AS creado,
         to_char(l.vence AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY') AS vence, (l.revocado_en IS NULL AND l.vence > now()) AS activo,
         CASE WHEN l.revocado_en IS NOT NULL THEN 'Retirado' WHEN l.vence <= now() THEN 'Vencido' ELSE 'Activo' END AS estado,
         l.descargas, to_char(l.ultima_descarga AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY HH24:MI') AS ultima, u.nombre AS creado_por
    FROM enlaces_documento l JOIN empresas e ON e.id = l.empresa_id LEFT JOIN usuarios u ON u.id = l.creado_por
   WHERE e.firma_id = ${firmaId} ORDER BY l.creado DESC LIMIT 200`;
