import { db, type Tx } from "./db.ts";
import { sumarLaborables } from "./dias-laborables.ts";
import { cerrarCreacion, clasificarDocumentoDelPaso, reabrirCreacion } from "./empresa-nueva.ts";
import { CLASES_LEGALES } from "./legales.ts";
import { ponerDocumento } from "./tipos-solicitud.ts";
import { pideDocumento, type PasoPlantilla } from "./tramites-pasos.ts";

// Bloque 5, entrega 5a: trámites ante la DGII, la TSS, la Cámara de Comercio u ONAPI (Fase 2, sección 7) y la lista de pasos de
// una empresa nueva (Documento maestro, sección 5).

export const INSTITUCIONES: Record<string, string> = { dgii: "DGII", tss: "TSS", camara: "Cámara de Comercio", onapi: "ONAPI", otra: "Otra institución" };

export const PLAZO_DIAS = 30; // si el volante no trae plazo
export const AVISO_DIAS = 5;  // alerta antes de que venza

export const sumarDias = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const diasEntre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);

export class ErrorTramite extends Error {}

export type Tramite = {
  id: string; empresa_id: string; institucion: string; tipo: string; numero: string | null; descripcion: string | null; fecha: string; plazo: string;
  estado: "abierto" | "cerrado"; respuesta: string | null; responsable_id: string | null; responsable: string | null; cerrado_en: Date | null;
  volantes: { id: string; nombre: string; descripcion: string | null }[];
};

export const listarTramites = (tx: Tx, abiertos = false) => tx<Tramite[]>`
  SELECT t.id, t.empresa_id, t.institucion, t.tipo, t.numero, t.descripcion, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, to_char(t.plazo, 'YYYY-MM-DD') AS plazo,
         t.estado, t.respuesta, t.responsable_id, u.nombre AS responsable, t.cerrado_en,
         COALESCE((SELECT json_agg(json_build_object('id', d.id, 'nombre', d.nombre, 'descripcion', d.descripcion) ORDER BY d.subido_en)
                     FROM documentos d WHERE d.entidad = 'tramite' AND d.entidad_id = t.id AND NOT d.eliminado), '[]') AS volantes
    FROM tramites t LEFT JOIN usuarios u ON u.id = t.responsable_id
   WHERE (NOT ${abiertos} OR t.estado = 'abierto')
   ORDER BY t.estado, t.plazo`;

// ───── Empresa nueva ─────
export const PASOS: string[] = [
  "Nombre comercial en ONAPI (certificado)",
  "Estatutos (por Formalízate o con el formato del sistema)",
  "Acta de asamblea constitutiva y nómina de socios",
  "Registro mercantil",
  "RNC",
  "Oficina Virtual de la DGII",
  "Solicitud de comprobantes (NCF o e-CF)",
  "Registro en TSS y Ministerio de Trabajo (si tendrá empleados)",
  "Cuenta bancaria",
];
export const ESTADOS_PASO: Record<string, string> = { pendiente: "Pendiente", en_proceso: "En proceso", hecho: "Hecho", no_aplica: "No aplica" };

export type Paso = { paso: number; estado: string; fecha: string | null; responsable_id: string | null; responsable: string | null;
  documento_id: string | null; documento: string | null; nota: string | null };

export const listarPasos = (tx: Tx) => tx<Paso[]>`
  SELECT p.paso, p.estado, to_char(p.fecha, 'YYYY-MM-DD') AS fecha, p.responsable_id, u.nombre AS responsable, p.documento_id, d.nombre AS documento, p.nota
    FROM pasos_constitucion p LEFT JOIN usuarios u ON u.id = p.responsable_id LEFT JOIN documentos d ON d.id = p.documento_id AND NOT d.eliminado
   ORDER BY p.paso`;

export async function abrirConstitucion(tx: Tx, empresaId: string) {
  await tx`UPDATE empresas SET en_constitucion = true WHERE id = ${empresaId}`;
  for (let i = 1; i <= PASOS.length; i++) {
    await tx`INSERT INTO pasos_constitucion (empresa_id, paso) VALUES (${empresaId}, ${i}) ON CONFLICT DO NOTHING`;
  }
}

// ───── Prioridad 1.5 del prompt de Patricia (20-nov-2026): seguimiento de trámites ─────
// Estados, notas con fecha, pendientes que se tachan, tiempos en días laborables y plantillas por firma.

export const ETAPAS: Record<string, string> = {
  pendiente: "Recibido", en_proceso: "En proceso", esperando: "Esperando al cliente", en_espera: "En espera de respuesta", completado: "Completado",
  descartado: "Descartado por el cliente", cancelado: "Cancelado por la firma",
};
export type Etapa = "pendiente" | "en_proceso" | "esperando" | "en_espera" | "completado" | "descartado" | "cancelado";
export const esEtapa = (v: string): v is Etapa => v in ETAPAS;
// Las que se eligen a mano; descartar y cancelar piden motivo (`cerrarTramite`).
export const ETAPAS_ELEGIBLES = (["pendiente", "en_proceso", "esperando", "en_espera", "completado"] as const).map((k) => [k, ETAPAS[k]] as const);
export const tramiteCerrado = (etapa: string) => etapa === "completado" || etapa === "descartado" || etapa === "cancelado";
export const TONO_TRAMITE: Record<string, "neutro" | "ok" | "aviso" | "info" | "espera" | "dorado"> = {
  pendiente: "aviso", en_proceso: "info", esperando: "espera", en_espera: "dorado", completado: "ok", descartado: "neutro", cancelado: "neutro",
};

export type { PasoPlantilla };
// El estado de cada paso (entrega D) y, al marcarlo hecho, cuántos días laborables hay que esperar antes del siguiente.
// «No aplica» (6a) solo lo pone quien autoriza, con su motivo; cuenta como cerrado.
export const ESTADOS_PENDIENTE: Record<string, string> = { pendiente: "Pendiente", en_proceso: "En proceso", espera_cliente: "Esperando al cliente", hecho: "Hecho", no_aplica: "No aplica" };

export { leerPasos, pasosATexto } from "./tramites-pasos.ts";

export const feriadosDe = async (firmaId: string): Promise<Set<string>> =>
  new Set((await db()<{ f: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM feriados WHERE firma_id = ${firmaId}`).map((r) => r.f));

function esperaDe(desde: string, motivo: string | null, dias: number | null, feriados: Set<string>) {
  if (!motivo || motivo.length < 3) throw new ErrorTramite("En espera: escribe el motivo (qué se espera y de quién).");
  if (!dias || dias < 1 || dias > 365) throw new ErrorTramite("En espera: escribe cuántos días laborables se espera.");
  return { motivo: motivo.slice(0, 300), dias, hasta: sumarLaborables(desde, dias, feriados) };
}

export async function crearTramiteNuevo(tx: Tx, d: {
  empresaId: string; usuarioId: string; nombre: string; institucion: string; fecha: string; dias: number; etapa: Etapa;
  esperaMotivo: string | null; esperaDias: number | null; responsable: string | null; pasos: PasoPlantilla[]; plantillaId: string | null; feriados: Set<string>;
  solicitudId?: string | null; // la solicitud de la que nace (entrega D)
  requisitos?: { texto: string; obligatorio: boolean }[]; numero?: string | null; // 6a: lo que se le pide al cliente y el n.º de volante
  sinDefinitivo?: boolean; // 6b: este trámite no entrega documento al final
  creaEmpresa?: boolean; // 6c: el trámite crea una empresa nueva (nombre provisional, nombre aprobado, cierre como cliente)
  descripcion?: string | null; notas?: string | null; contacto?: string | null; telefono?: string | null;
}): Promise<string> {
  const plazo = sumarLaborables(d.fecha, d.dias, d.feriados);
  const espera = d.etapa === "en_espera" ? esperaDe(d.fecha, d.esperaMotivo, d.esperaDias, d.feriados) : null;
  const completado = d.etapa === "completado";
  const requisitos = d.requisitos ?? [];
  if (completado && (d.pasos.length || requisitos.some((r) => r.obligatorio))) {
    throw new ErrorTramite("Un trámite con pasos o requisitos no se registra ya completado: créalo y ciérralos uno por uno.");
  }
  if (completado && d.creaEmpresa) {
    throw new ErrorTramite("Un trámite que crea una empresa no se registra ya completado: créalo y ciérralo paso por paso.");
  }
  if (completado && !d.sinDefinitivo) {
    throw new ErrorTramite("Un trámite que entrega documento no se registra ya completado: créalo y cárgale su definitivo, o marca que no entrega documento.");
  }
  // Todo trámite nuevo va con las reglas de la 6a: pasos en orden y con su documento.
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO tramites (empresa_id, institucion, tipo, numero, fecha, plazo, responsable_id, creado_por, etapa, dias_estimados, plantilla_id,
                          espera_motivo, espera_dias, espera_desde, espera_hasta, estado, cerrado_por, cerrado_en, solicitud_id, con_reglas, pide_definitivo, crea_empresa,
                          descripcion, notas, contacto_nombre, contacto_telefono)
    VALUES (${d.empresaId}, ${d.institucion}, ${d.nombre}, ${d.numero ?? null}, ${d.fecha}, ${plazo}, ${d.responsable}, ${d.usuarioId}, ${d.etapa}, ${d.dias}, ${d.plantillaId},
            ${espera?.motivo ?? null}, ${espera?.dias ?? null}, ${espera ? d.fecha : null}, ${espera?.hasta ?? null},
            ${completado ? "cerrado" : "abierto"}, ${completado ? d.usuarioId : null}, ${completado ? new Date() : null}, ${d.solicitudId ?? null}, true, ${!d.sinDefinitivo}, ${!!d.creaEmpresa},
            ${d.descripcion ?? null}, ${d.notas ?? null}, ${d.contacto ?? null}, ${d.telefono ?? null})
    RETURNING id`;
  let orden = 0;
  for (const p of d.pasos) {
    await tx`INSERT INTO pendientes_tramite (empresa_id, tramite_id, orden, texto, dia, vence, espera_dias, pide_documento, formato_id, creado_por)
             VALUES (${d.empresaId}, ${id}, ${orden++}, ${p.texto}, ${p.dia}, ${p.dia === null ? null : sumarLaborables(d.fecha, p.dia, d.feriados)}, ${p.espera ?? null},
                     ${pideDocumento(p)}, ${p.formato ?? null}, ${d.usuarioId})`;
  }
  for (const [i, r] of requisitos.entries()) {
    await tx`INSERT INTO requisitos_tramite (empresa_id, tramite_id, texto, obligatorio, orden) VALUES (${d.empresaId}, ${id}, ${r.texto}, ${r.obligatorio}, ${i})`;
  }
  return id;
}

// Lo que se le cuenta al cliente de su trámite (P2e.3): el estado en palabras suyas y una frase de detalle.
export const ESTADO_PARA_CLIENTE: Record<string, string> = {
  pendiente: "ya lo registramos", en_proceso: "lo estamos trabajando", esperando: "esperamos sus datos", en_espera: "estamos esperando respuesta", completado: "quedó listo",
  descartado: "quedó cerrado", cancelado: "quedó cancelado",
};
// Mientras no está listo, el cliente sabe cuándo se le entrega (el plazo del trámite).
export function detalleParaCliente(t: { etapa: string; espera_motivo: string | null; espera_hasta: string | null; respuesta: string | null; plazo?: string | null }): string {
  const fecha = (f: string) => f.split("-").reverse().join("/");
  const entrega = t.plazo ? ` Estimamos entregárselo el ${fecha(t.plazo)}.` : "";
  if (t.etapa === "pendiente") return `Lo iniciaremos en los próximos días y le avisamos cada avance.${entrega}`;
  if (t.etapa === "en_proceso") return `Ya estamos trabajando en él y le avisamos en cuanto haya novedades.${entrega}`;
  if (t.etapa === "en_espera") return `Estamos esperando ${t.espera_motivo ? t.espera_motivo.charAt(0).toLowerCase() + t.espera_motivo.slice(1) : "la respuesta de la institución"}${t.espera_hasta ? `; contamos con una respuesta hacia el ${fecha(t.espera_hasta)}` : ""}.${entrega}`;
  if (t.etapa === "esperando") return `Para continuar necesitamos que nos envíe lo que le pedimos.${entrega}`;
  if (t.etapa === "descartado" || t.etapa === "cancelado") return "Este trámite no continúa.";
  return `Ya terminó.${t.respuesta ? ` ${t.respuesta.trim()}` : ""}`.slice(0, 500);
}

// Un trámite completado está «por entregar» mientras no haya salido su documento o, si no tiene documento, mientras no se le haya avisado
// al cliente que quedó listo ni se haya marcado como entregado.
export const porEntregar = (t: { etapa: string; etapa_avisada: string | null; entrega_documento_id: string | null; entrega_enviada: Date | string | null }) =>
  t.etapa === "completado" && !t.entrega_enviada && (!!t.entrega_documento_id || t.etapa_avisada !== "completado");

// Cambiar el estado de un paso. Al marcarlo hecho, si tiene días de espera, el siguiente paso no toca antes de que pasen.
export async function cambiarPendiente(tx: Tx, d: {
  tramiteId: string; pendienteId: string; estado: string; usuarioId: string; hoy: string; feriados: Set<string>;
  documentoId?: string | null; motivo?: string | null; autoriza?: boolean; // 6a: el documento del paso y, si no aplica, por qué
}): Promise<{ siguiente: string; vence: string } | null> {
  if (!(d.estado in ESTADOS_PENDIENTE)) throw new ErrorTramite("Elige el estado del paso.");
  const [p] = await tx<{ estado: string; espera_dias: number | null; orden: number }[]>`
    SELECT estado, espera_dias, orden FROM pendientes_tramite WHERE id = ${d.pendienteId} AND tramite_id = ${d.tramiteId} FOR UPDATE`;
  if (!p) throw new ErrorTramite("Ese paso no existe.");
  if (p.estado === d.estado) {
    if (d.documentoId) await tx`UPDATE pendientes_tramite SET documento_id = ${d.documentoId} WHERE id = ${d.pendienteId}`;
    return null;
  }
  const cerrado = d.estado === "hecho" || d.estado === "no_aplica";
  // La base solo acepta «No aplica» si en esta transacción lo dice quien autoriza.
  if (d.estado === "no_aplica" && d.autoriza) await tx`SELECT set_config('app.paso_no_aplica', '1', true)`;
  await tx`UPDATE pendientes_tramite SET estado = ${d.estado}, hecho = ${cerrado}, hecho_por = ${cerrado ? d.usuarioId : null}, hecho_en = ${cerrado ? new Date() : null},
                  documento_id = COALESCE(${d.documentoId ?? null}, documento_id), motivo = ${d.estado === "no_aplica" ? (d.motivo ?? "").trim().slice(0, 300) || null : null}
            WHERE id = ${d.pendienteId}`;
  // 6c: en la creación de una empresa, el documento del paso sale en «Documentos del cliente» con su clase (ONAPI, estatutos, acta…).
  if (d.estado === "hecho") await clasificarDocumentoDelPaso(tx, d.pendienteId);
  if (d.estado !== "hecho" || !p.espera_dias) return null;
  const desde = sumarLaborables(d.hoy, p.espera_dias, d.feriados);
  const [sig] = await tx<{ texto: string; vence: string }[]>`
    UPDATE pendientes_tramite SET vence = GREATEST(COALESCE(vence, ${desde}::date), ${desde}::date)
     WHERE id = (SELECT id FROM pendientes_tramite WHERE tramite_id = ${d.tramiteId} AND NOT hecho AND orden > ${p.orden} ORDER BY orden, creado LIMIT 1)
    RETURNING texto, to_char(vence, 'YYYY-MM-DD') AS vence`;
  return sig ? { siguiente: sig.texto, vence: sig.vence } : null;
}

export async function cambiarEtapa(tx: Tx, d: {
  id: string; etapa: Etapa; esperaMotivo: string | null; esperaDias: number | null; usuarioId: string; hoy: string; feriados: Set<string>; respuesta: string | null;
  entregaDocumento?: string | null; // al completar, el documento que se le entrega al cliente
}) {
  const [t] = await tx<{ estado: string; etapa: string; crea_empresa: boolean; empresa_id: string }[]>`SELECT estado, etapa, crea_empresa, empresa_id FROM tramites WHERE id = ${d.id} FOR UPDATE`;
  if (!t) throw new ErrorTramite("Ese trámite no existe.");
  if (d.etapa === "descartado" || d.etapa === "cancelado") throw new ErrorTramite("Para cerrarlo sin completar, usa «Cerrar sin completar».");
  if (t.etapa === d.etapa && d.etapa !== "en_espera") throw new ErrorTramite(`El trámite ya está «${ETAPAS[d.etapa]}».`);
  const espera = d.etapa === "en_espera" ? esperaDe(d.hoy, d.esperaMotivo, d.esperaDias, d.feriados) : null;
  if (d.etapa === "completado") {
    await tx`UPDATE tramites SET etapa = 'completado', estado = 'cerrado', respuesta = COALESCE(${d.respuesta}, respuesta),
                                 cerrado_por = ${d.usuarioId}, cerrado_en = now(), entrega_documento_id = COALESCE(${d.entregaDocumento ?? null}, entrega_documento_id)
              WHERE id = ${d.id}`;
  } else {
    await tx`UPDATE tramites SET etapa = ${d.etapa}, estado = 'abierto', cerrado_por = NULL, cerrado_en = NULL, entrega_enviada = NULL,
                                 espera_motivo = ${espera?.motivo ?? null}, espera_dias = ${espera?.dias ?? null},
                                 espera_desde = ${espera ? d.hoy : null}, espera_hasta = ${espera?.hasta ?? null}
              WHERE id = ${d.id}`;
    // Si se reabre, su solicitud deja de estar «por enviar» (lo ya entregado no se toca).
    if (t.etapa === "completado") {
      await tx`UPDATE solicitudes SET estado = 'en_proceso', completada_en = NULL
                WHERE estado = 'completada' AND id = (SELECT solicitud_id FROM tramites WHERE id = ${d.id})`;
    }
  }
  // 6c: completar el trámite que crea una empresa la deja como cliente por trabajo; reabrirlo la devuelve a «en constitución».
  if (t.crea_empresa && d.etapa === "completado") await cerrarCreacion(tx, { empresaId: t.empresa_id, tramiteId: d.id, usuarioId: d.usuarioId, hoy: d.hoy });
  else if (t.crea_empresa && t.etapa === "completado") await reabrirCreacion(tx, t.empresa_id);
  // Cada cambio de estado queda en la cronología del trámite.
  const fecha = (f: string) => f.split("-").reverse().join("/");
  const texto = `Estado: ${ETAPAS[d.etapa]}${espera ? ` · ${espera.motivo} (se espera hasta el ${fecha(espera.hasta)})` : ""}${d.respuesta ? ` · ${d.respuesta}` : ""}`;
  await tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por)
           SELECT empresa_id, id, ${d.hoy}, ${texto.slice(0, 1000)}, ${d.usuarioId} FROM tramites WHERE id = ${d.id}`;
}

// Descartado por el cliente o cancelado por la firma: queda cerrado con su motivo. Se reabre cambiando el estado.
export async function cerrarTramite(tx: Tx, d: { id: string; como: "descartado" | "cancelado"; motivo: string; usuarioId: string; hoy: string }) {
  const motivo = d.motivo.trim().replace(/\s+/g, " ").slice(0, 500);
  if (motivo.length < 3) throw new ErrorTramite("Escribe el motivo.");
  const texto = `${ETAPAS[d.como]}: ${motivo}`;
  const r = await tx`UPDATE tramites SET etapa = ${d.como}, estado = 'cerrado', respuesta = ${texto.slice(0, 1000)}, cerrado_por = ${d.usuarioId}, cerrado_en = now(),
                            espera_motivo = NULL, espera_dias = NULL, espera_desde = NULL, espera_hasta = NULL
                      WHERE id = ${d.id} AND etapa NOT IN ('completado', 'descartado', 'cancelado')`;
  if (!r.count) throw new ErrorTramite("Solo se cierra así un trámite abierto.");
  await tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por)
           SELECT empresa_id, id, ${d.hoy}, ${texto.slice(0, 1000)}, ${d.usuarioId} FROM tramites WHERE id = ${d.id}`;
}

// ───── Los pasos se agregan, se quitan, se mueven y se cambian en cualquier momento ─────
export async function editarPaso(tx: Tx, d: {
  tramiteId: string; pendienteId: string; texto: string; vence: string | null; espera: number | null; responsable: string | null; notas: string | null;
}) {
  const texto = d.texto.trim().replace(/\s+/g, " ").slice(0, 300);
  if (texto.length < 1) throw new ErrorTramite("Escribe el nombre del paso.");
  if (d.vence && (!/^\d{4}-\d{2}-\d{2}$/.test(d.vence) || Number.isNaN(Date.parse(`${d.vence}T00:00:00Z`)))) throw new ErrorTramite("La fecha del paso no es válida.");
  if (d.espera && (d.espera < 1 || d.espera > 365)) throw new ErrorTramite("La espera va de 1 a 365 días.");
  const r = await tx`UPDATE pendientes_tramite SET texto = ${texto}, vence = ${d.vence}, espera_dias = ${d.espera}, responsable_id = ${d.responsable}, notas = ${d.notas?.slice(0, 1000) || null}
                      WHERE id = ${d.pendienteId} AND tramite_id = ${d.tramiteId}`;
  if (!r.count) throw new ErrorTramite("Ese paso no existe.");
}

export async function moverPaso(tx: Tx, tramiteId: string, pendienteId: string, hacia: "arriba" | "abajo") {
  const pasos = (await tx<{ id: string }[]>`SELECT id FROM pendientes_tramite WHERE tramite_id = ${tramiteId} ORDER BY orden, creado FOR UPDATE`).map((p) => p.id);
  const i = pasos.indexOf(pendienteId), j = hacia === "arriba" ? i - 1 : i + 1;
  if (i < 0) throw new ErrorTramite("Ese paso no existe.");
  if (j < 0 || j >= pasos.length) return;
  [pasos[i], pasos[j]] = [pasos[j], pasos[i]];
  for (const [n, id] of pasos.entries()) await tx`UPDATE pendientes_tramite SET orden = ${n} WHERE id = ${id}`;
}

export async function quitarPaso(tx: Tx, tramiteId: string, pendienteId: string) {
  const r = await tx`DELETE FROM pendientes_tramite WHERE id = ${pendienteId} AND tramite_id = ${tramiteId}`;
  if (!r.count) throw new ErrorTramite("Ese paso no existe.");
}

export type NotaTramite = { id: string; fecha: string; texto: string; autor: string; creado: Date };
export type PendienteTramite = {
  id: string; texto: string; dia: number | null; vence: string | null; hecho: boolean; quien: string | null; hecho_en: Date | null; estado: string; espera_dias: number | null;
  pide_documento: boolean; documento_id: string | null; documento: string | null; formato_id: string | null; motivo: string | null;
  responsable_id: string | null; responsable: string | null; notas: string | null;
};
export type RequisitoTramite = { id: string; texto: string; obligatorio: boolean; estado: "pendiente" | "recibido" | "no_aplica"; recibido_en: Date | null; quien: string | null };
export type DetalleTramite = Tramite & {
  etapa_avisada: Etapa | null; etapa: Etapa; espera_motivo: string | null; espera_hasta: string | null; dias_estimados: number | null; plantilla_id: string | null;
  solicitud_id: string | null; solicitud: string | null; entrega_documento_id: string | null; entrega_enviada: Date | null; con_reglas: boolean;
  pide_definitivo: boolean; definitivo_clase: string | null; crea_empresa: boolean; nota_interna: string | null; contacto: string | null; telefono: string | null;
  notas: NotaTramite[]; pendientes: PendienteTramite[]; requisitos: RequisitoTramite[];
};

export async function detalleTramite(tx: Tx, id: string): Promise<DetalleTramite | null> {
  const [t] = await tx<DetalleTramite[]>`
    SELECT t.id, t.empresa_id, t.institucion, t.tipo, t.numero, t.descripcion, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, to_char(t.plazo, 'YYYY-MM-DD') AS plazo,
           t.estado, t.respuesta, t.responsable_id, u.nombre AS responsable, t.cerrado_en, t.etapa, t.etapa_avisada, t.espera_motivo,
           to_char(t.espera_hasta, 'YYYY-MM-DD') AS espera_hasta, t.dias_estimados, t.plantilla_id, t.solicitud_id, t.entrega_documento_id, t.entrega_enviada, t.con_reglas,
           t.pide_definitivo, t.crea_empresa, t.notas AS nota_interna, t.contacto_nombre AS contacto, t.contacto_telefono AS telefono, (SELECT d.clase_legal FROM documentos d WHERE d.id = t.entrega_documento_id) AS definitivo_clase,
           (SELECT COALESCE(NULLIF(btrim(s.servicio), ''), left(s.descripcion, 80)) FROM solicitudes s WHERE s.id = t.solicitud_id) AS solicitud,
           COALESCE((SELECT json_agg(json_build_object('id', d.id, 'nombre', d.nombre, 'descripcion', d.descripcion) ORDER BY d.subido_en)
                       FROM documentos d
                      WHERE NOT d.eliminado AND ((d.entidad = 'tramite' AND d.entidad_id = t.id)
                             OR d.id = t.entrega_documento_id OR d.id IN (SELECT p.documento_id FROM pendientes_tramite p WHERE p.tramite_id = t.id))), '[]') AS volantes
      FROM tramites t LEFT JOIN usuarios u ON u.id = t.responsable_id WHERE t.id = ${id}`;
  if (!t) return null;
  t.notas = await tx<NotaTramite[]>`
    SELECT n.id, to_char(n.fecha, 'YYYY-MM-DD') AS fecha, n.texto, u.nombre AS autor, n.creado
      FROM notas_tramite n JOIN usuarios u ON u.id = n.creado_por WHERE n.tramite_id = ${id} ORDER BY n.creado DESC`;
  t.pendientes = await tx<PendienteTramite[]>`
    SELECT p.id, p.texto, p.dia, to_char(p.vence, 'YYYY-MM-DD') AS vence, p.hecho, u.nombre AS quien, p.hecho_en, p.estado, p.espera_dias,
           p.pide_documento, d.id AS documento_id, d.nombre AS documento, p.formato_id, p.motivo, p.responsable_id, r.nombre AS responsable, p.notas
      FROM pendientes_tramite p LEFT JOIN usuarios u ON u.id = p.hecho_por LEFT JOIN usuarios r ON r.id = p.responsable_id LEFT JOIN documentos d ON d.id = p.documento_id AND NOT d.eliminado
     WHERE p.tramite_id = ${id} ORDER BY p.orden, p.creado`;
  t.requisitos = await listarRequisitosTramite(tx, id);
  return t;
}

export const listarRequisitosTramite = (tx: Tx, tramiteId: string) => tx<RequisitoTramite[]>`
  SELECT r.id, r.texto, r.obligatorio, r.estado, r.recibido_en, u.nombre AS quien
    FROM requisitos_tramite r LEFT JOIN usuarios u ON u.id = r.recibido_por WHERE r.tramite_id = ${tramiteId} ORDER BY r.orden, r.creado`;

export async function marcarRequisitoTramite(tx: Tx, d: { tramiteId: string; requisitoId: string; estado: string; usuarioId: string }) {
  if (!["pendiente", "recibido", "no_aplica"].includes(d.estado)) throw new ErrorTramite("Elige si se recibió.");
  const recibido = d.estado === "recibido";
  const r = await tx`UPDATE requisitos_tramite SET estado = ${d.estado}, recibido_en = ${recibido ? new Date() : null}, recibido_por = ${recibido ? d.usuarioId : null}
                      WHERE id = ${d.requisitoId} AND tramite_id = ${d.tramiteId}`;
  if (!r.count) throw new ErrorTramite("Ese requisito no existe.");
  // Cuando ya no falta nada de lo que se le pidió, deja de estar «esperando al cliente».
  await tx`UPDATE tramites t SET etapa = 'en_proceso' WHERE t.id = ${d.tramiteId} AND t.etapa = 'esperando'
              AND NOT EXISTS (SELECT 1 FROM requisitos_tramite x WHERE x.tramite_id = t.id AND x.obligatorio AND x.estado = 'pendiente')`;
}

// 6b: el definitivo (el documento final, el que se le entrega). Si es un documento legal del cliente (estatutos, acta…), se marca y sale
// además en «Documentos del cliente». Se escoge entre los del trámite y los de sus pasos.
export async function ponerDefinitivo(tx: Tx, d: { tramiteId: string; documentoId: string | null; clase: string | null }) {
  const documento = d.documentoId;
  const clase = d.clase || null;
  if (clase && !(clase in CLASES_LEGALES)) throw new ErrorTramite("Elige qué documento legal es.");
  const r = await tx`
    UPDATE tramites SET entrega_documento_id = ${documento} WHERE id = ${d.tramiteId}
       AND (${documento}::uuid IS NULL OR EXISTS (SELECT 1 FROM documentos x WHERE x.id = ${documento}::uuid AND NOT x.eliminado
              AND ((x.entidad = 'tramite' AND x.entidad_id = ${d.tramiteId}) OR x.id = tramites.entrega_documento_id
                   OR x.id IN (SELECT p.documento_id FROM pendientes_tramite p WHERE p.tramite_id = ${d.tramiteId}))))`;
  if (!r.count) throw new ErrorTramite("Ese documento no está en este trámite.");
  if (!documento) return;
  // Quitar la marca solo a lo que es del trámite: lo que ya estaba clasificado en el expediente se cambia desde «Documentos del cliente».
  await tx`UPDATE documentos SET clase_legal = ${clase} WHERE id = ${documento} AND (${clase}::text IS NOT NULL OR entidad = 'tramite')`;
}

// 6b: hay trámites que al final no entregan nada. Lo decide quien autoriza y queda en la cronología.
export async function quitarDefinitivo(tx: Tx, d: { tramiteId: string; usuarioId: string; hoy: string; autoriza: boolean }) {
  if (!d.autoriza) throw new ErrorTramite("Solo quien autoriza puede decir que este trámite no entrega documento.");
  const r = await tx`UPDATE tramites SET pide_definitivo = false WHERE id = ${d.tramiteId} AND pide_definitivo`;
  if (!r.count) throw new ErrorTramite("Este trámite ya no pide definitivo.");
  await tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por)
           SELECT empresa_id, id, ${d.hoy}, 'Este trámite no entrega documento: se completa sin definitivo.', ${d.usuarioId} FROM tramites WHERE id = ${d.tramiteId}`;
}

export type SolicitudDelTramite = "completada" | "sin_documento" | "requisitos" | "otros" | null;

// 6a: al terminar su último trámite, la solicitud queda «Completada, por enviar» con el documento que se entrega.
export async function completarSolicitudDelTramite(tx: Tx, tramiteId: string): Promise<SolicitudDelTramite> {
  const [t] = await tx<{ solicitud_id: string | null; entrega_documento_id: string | null; etapa: string; entrega_enviada: Date | null; estado: string | null }[]>`
    SELECT t.solicitud_id, t.entrega_documento_id, t.etapa, t.entrega_enviada, s.estado
      FROM tramites t LEFT JOIN solicitudes s ON s.id = t.solicitud_id WHERE t.id = ${tramiteId}`;
  if (!t?.solicitud_id || t.etapa !== "completado" || t.entrega_enviada || !t.estado || t.estado === "entregada" || t.estado === "descartada" || t.estado === "cancelada") return null;
  const [otro] = await tx`SELECT 1 FROM tramites WHERE solicitud_id = ${t.solicitud_id} AND id <> ${tramiteId} AND etapa NOT IN ('completado', 'descartado', 'cancelado')`;
  if (otro) return "otros";
  if (!t.entrega_documento_id) return "sin_documento";
  const r = await ponerDocumento(tx, t.solicitud_id, t.entrega_documento_id);
  return r.faltan ? "requisitos" : "completada";
}

export type FilaTramite = Tramite & {
  etapa_avisada: Etapa | null; etapa: Etapa; espera_hasta: string | null; espera_motivo: string | null; pendientes: number; hechos: number; proximo: string | null; proximo_vence: string | null;
  proximo_estado: string | null; entrega_documento_id: string | null; entrega_enviada: Date | null;
};

// Para la lista de la firma: estado, plazo, cuántos pendientes van hechos y el próximo paso.
export const resumenTramites = (tx: Tx, abiertos: boolean) => tx<FilaTramite[]>`
  SELECT t.id, t.empresa_id, t.institucion, t.tipo, t.numero, t.descripcion, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, to_char(t.plazo, 'YYYY-MM-DD') AS plazo,
         t.estado, t.respuesta, t.responsable_id, u.nombre AS responsable, t.cerrado_en, t.etapa, t.etapa_avisada, t.espera_motivo,
         to_char(t.espera_hasta, 'YYYY-MM-DD') AS espera_hasta, '[]'::json AS volantes,
         (SELECT count(*)::int FROM pendientes_tramite p WHERE p.tramite_id = t.id) AS pendientes,
         (SELECT count(*)::int FROM pendientes_tramite p WHERE p.tramite_id = t.id AND p.hecho) AS hechos,
         (SELECT p.texto FROM pendientes_tramite p WHERE p.tramite_id = t.id AND NOT p.hecho ORDER BY p.vence NULLS LAST, p.orden LIMIT 1) AS proximo,
         (SELECT to_char(p.vence, 'YYYY-MM-DD') FROM pendientes_tramite p WHERE p.tramite_id = t.id AND NOT p.hecho ORDER BY p.vence NULLS LAST, p.orden LIMIT 1) AS proximo_vence,
         (SELECT p.estado FROM pendientes_tramite p WHERE p.tramite_id = t.id AND NOT p.hecho ORDER BY p.vence NULLS LAST, p.orden LIMIT 1) AS proximo_estado,
         t.entrega_documento_id, t.entrega_enviada
    FROM tramites t LEFT JOIN usuarios u ON u.id = t.responsable_id
   WHERE (NOT ${abiertos} OR t.estado = 'abierto'
          OR (t.etapa = 'completado' AND t.entrega_enviada IS NULL AND (t.entrega_documento_id IS NOT NULL OR t.etapa_avisada IS DISTINCT FROM 'completado')))
   ORDER BY t.estado, t.plazo`;

export type DocumentoDeTramite = {
  tramite_id: string; tipo: string; estado: string; etapa: Etapa; entrega_enviada: Date | null; id: string; nombre: string; descripcion: string | null;
  fecha: string; definitivo: boolean; clase_legal: string | null;
};
export type TramiteSinDefinitivo = { id: string; tipo: string; etapa: Etapa };

// 6b: lo que se trabaja en los trámites de un cliente (volantes, documentos de los pasos y notas con archivo) y sus definitivos. Corre en conEmpresa.
export async function documentosDeTramites(tx: Tx): Promise<{ documentos: DocumentoDeTramite[]; faltan: TramiteSinDefinitivo[] }> {
  const documentos = await tx<DocumentoDeTramite[]>`
    SELECT t.id AS tramite_id, t.tipo, t.estado, t.etapa, t.entrega_enviada, d.id, d.nombre, d.descripcion,
           to_char(d.subido_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha, (d.id = t.entrega_documento_id) AS definitivo, d.clase_legal
      FROM tramites t
      JOIN documentos d ON NOT d.eliminado AND ((d.entidad = 'tramite' AND d.entidad_id = t.id) OR d.id = t.entrega_documento_id
                                                OR d.id IN (SELECT p.documento_id FROM pendientes_tramite p WHERE p.tramite_id = t.id))
     ORDER BY d.subido_en DESC`;
  const faltan = await tx<TramiteSinDefinitivo[]>`
    SELECT id, tipo, etapa FROM tramites WHERE pide_definitivo AND entrega_documento_id IS NULL AND estado = 'abierto' ORDER BY plazo`;
  return { documentos, faltan };
}

export type PasoCronograma = { texto: string; estado: "hecho" | "en_proceso" | "espera_cliente" | "pendiente"; fecha: string | null };
export type CronogramaTramite = {
  id: string; tipo: string; empresa: string; etapa: Etapa; estado: string; entrega: string | null; // fecha estimada de entrega
  entregado: boolean; definitivoId: string | null; // el definitivo solo aparece cuando ya se le envió
  pasos: PasoCronograma[]; detalle: string;
};

// 6b: lo que ve el cliente de su trámite: los pasos con su nombre (como están escritos en el tipo), cuáles van hechos y la fecha estimada de entrega.
// Nunca lleva notas, documentos de trabajo ni nombres del equipo. El definitivo se da solo después de enviado. Corre en conEmpresa.
export async function cronogramaDeTramite(tx: Tx, tramiteId: string, hoy: string): Promise<CronogramaTramite | null> {
  const [t] = await tx<{ id: string; tipo: string; empresa: string; etapa: Etapa; estado: string; plazo: string; entrega_enviada: Date | null; entrega_documento_id: string | null;
                          espera_motivo: string | null; espera_hasta: string | null; respuesta: string | null }[]>`
    SELECT t.id, t.tipo, e.nombre AS empresa, t.etapa, t.estado, to_char(t.plazo, 'YYYY-MM-DD') AS plazo, t.entrega_enviada, t.entrega_documento_id,
           t.espera_motivo, to_char(t.espera_hasta, 'YYYY-MM-DD') AS espera_hasta, t.respuesta
      FROM tramites t JOIN empresas e ON e.id = t.empresa_id WHERE t.id = ${tramiteId}`;
  if (!t) return null;
  const pasos = await tx<PasoCronograma[]>`
    SELECT texto, estado, to_char(vence, 'YYYY-MM-DD') AS fecha FROM pendientes_tramite WHERE tramite_id = ${tramiteId} AND estado <> 'no_aplica' ORDER BY orden, creado`;
  const entregado = t.entrega_enviada !== null;
  return {
    id: t.id, tipo: t.tipo, empresa: t.empresa, etapa: t.etapa, estado: t.estado, entrega: !entregado && t.estado === "abierto" ? t.plazo : null,
    entregado, definitivoId: entregado ? t.entrega_documento_id : null, pasos,
    detalle: detalleParaCliente({ etapa: t.etapa, espera_motivo: t.espera_motivo, espera_hasta: t.espera_hasta, respuesta: t.respuesta, plazo: t.plazo >= hoy ? t.plazo : null }),
  };
}

// Los trámites que el cliente ve en su aplicación: los abiertos y los que se le entregaron hace menos de dos meses.
export const tramitesDelCliente = (tx: Tx) => tx<{ id: string }[]>`
  SELECT id FROM tramites WHERE estado = 'abierto' OR entrega_enviada > now() - interval '60 days' ORDER BY (estado = 'abierto') DESC, plazo`;
