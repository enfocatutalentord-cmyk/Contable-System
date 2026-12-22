import { verHora } from "./agenda.ts";
import { antesDelArranque, arranqueDeEmpresa } from "./arranque.ts";
import { porVencer } from "./bitacora.ts";
import type { Tx } from "./db";
import { avisosDe, ir2PorCobrar, listarAcuerdos, listarMensualidades } from "./igualas-db.ts";
import { DIA_MAXIMO, DIA_MINIMO, fechaFacturacion, igualaDelMes, nombrePeriodo, periodoDe, sumarMeses } from "./igualas.ts";
import { verFecha, verMonto } from "./montos.ts";
import { avisosDePrecios } from "./precios-cliente.ts";
import { emprendedoresPorTerminar, igualasBajoLista } from "./condiciones-precio.ts";
import { CATEGORIAS } from "./ficha.ts";
import { avisoVacaciones, empleadosConVacaciones, vacacionesDe } from "./vacaciones.ts";
import { sumarLaborables } from "./dias-laborables.ts";
import { sumarDias } from "./tramites.ts";

// Bloque 3, entrega 3b: las alertas por cliente de la sección 9 del Documento maestro, calculadas con lo que ya registra el
// sistema. No se guardan: desaparecen solas cuando se resuelve lo que avisan (se carga el rango, se marca presentada, etc.).

// mensaje: el mensaje de WhatsApp que corresponde a la alerta (bloque 3c), con lo que hace falta para llenarlo.
export type Mensaje = { clave: string; extra?: Record<string, string>; ref?: { tipo: "notificacion" | "cita" | "pedido" | "pedido_tramite"; id: string } };
export type Alerta = { tipo: string; nivel: "urgente" | "aviso"; texto: string; enlace: string; orden: string; mensaje?: Mensaje };

export const TIPOS_ALERTA: Record<string, string> = {
  comprobantes: "Comprobantes", declaracion: "Declaraciones", notificacion: "Notificaciones de pago", documentos: "Documentos del cliente",
  prospecto: "Prospecto", facturas_subidas: "Facturas subidas", formalizacion: "Formalización", registro: "Registro mercantil y ONAPI", contrato: "Contrato e iguala", fidelidad: "Fidelidad",
  tramite: "Trámites", solicitud: "Solicitudes y formularios", ecf: "Factura electrónica", propuesta: "Propuestas por vencer",
  vencimiento: "Documentos que vencen", cita: "Citas",
  reporte: "Reporte mensual", cobro: "Seguimiento de cobro", descuento: "Descuentos por autorizar",
  fuera_606: "Facturas fuera del 606", suspension: "Clientes suspendidos", pedido: "Pedidos sin respuesta", deuda: "Cuotas de deudas", agenda: "Agenda", sin_impuestos: "Impuestos sin confirmar",
};
// Las dos campanas de la barra de arriba (reconstrucción, entrega 1): «Impuestos del mes» (las declaraciones por presentar) y «Pendientes» (todo lo demás).
export type GrupoAlerta = "impuestos" | "pendientes";
export const grupoDeAlerta = (tipo: string): GrupoAlerta => (tipo === "declaracion" || tipo === "sin_impuestos" || tipo === "fuera_606" ? "impuestos" : "pendientes");
// Días laborables que se espera la respuesta del cliente antes de volver a pedirle lo que falta (6b).
export const DIAS_RECORDATORIO = 3;
// Último plazo de la factura electrónica para micro, pequeños y no clasificados (Aviso DGII 14-25 + prórroga del Aviso 06-26).
export const FECHA_ECF = "2026-11-15";

// Declaraciones mensuales que el sistema puede ver presentadas («Marcar como presentado» en Reportes DGII) y su día de vencimiento.
const MENSUALES: Record<string, { formato: string; dia: number }> = {
  ir17: { formato: "IR-17", dia: 10 }, f606: { formato: "606", dia: 15 }, f607: { formato: "607", dia: 15 }, f608: { formato: "608", dia: 15 },
  it1: { formato: "IT-1", dia: 20 },
};
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const dias = (desde: string, hasta: string) => Math.round((Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`)) / 86400000);
const mas = (f: string, n: number) => { const d = new Date(`${f}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const faltan = (hoy: string, f: string) => { const n = dias(hoy, f); return n < 0 ? `venció el ${verFecha(f)}` : n === 0 ? "vence hoy" : `vence el ${verFecha(f)} (faltan ${n} día${n === 1 ? "" : "s"})`; };
// El próximo aniversario (mes y día de una fecha) desde hoy.
function proximo(fecha: string, hoy: string): string {
  const a = Number(hoy.slice(0, 4));
  const en = (anio: number) => `${anio}${fecha.slice(4)}`;
  return en(a) >= hoy ? en(a) : en(a + 1);
}

export async function alertasDeEmpresa(tx: Tx, d: { empresaId: string; hoy: string; propia: boolean }): Promise<Alerta[]> {
  const { empresaId: id, hoy } = d;
  const base = `/e/${id}`;
  const alertas: Alerta[] = [];
  const poner = (tipo: string, nivel: Alerta["nivel"], texto: string, enlace: string, orden = hoy, mensaje?: Mensaje) => alertas.push({ tipo, nivel, texto, enlace, orden, mensaje });

  // Lo periódico que vencía antes de la fecha de arranque de la firma no se avisa.
  const arranque = await arranqueDeEmpresa(tx);

  // Comprobantes: quedan 10 o menos, o el rango vence en 30 días.
  for (const s of await tx<{ tipo: string; quedan: number; vence: string }[]>`
      SELECT tipo, (hasta - siguiente + 1)::int AS quedan, to_char(vence, 'YYYY-MM-DD') AS vence FROM secuencias_ncf WHERE activa`) {
    if (s.vence < hoy) continue; // vencidos: no se usan
    if (s.quedan <= 10) poner("comprobantes", s.quedan <= 0 ? "urgente" : "aviso", s.quedan <= 0 ? `Se agotaron los comprobantes ${s.tipo}` : `Quedan ${s.quedan} comprobantes ${s.tipo}`, `${base}/comprobantes`, hoy,
      { clave: "comprobantes", extra: { cantidad: String(Math.max(0, s.quedan)), tipo: s.tipo } });
    else if (dias(hoy, s.vence) <= 30) poner("comprobantes", "aviso", `El rango de comprobantes ${s.tipo} ${faltan(hoy, s.vence)}`, `${base}/comprobantes`, s.vence);
  }

  // Declaraciones confirmadas en el perfil fiscal (reconstrucción 5c): la del mes anterior avisa 7 días antes, y una declaración deja de
  // avisar solo cuando está presentada y tiene su acuse o la notificación de la DGII. Los meses más viejos que queden así se siguen
  // avisando (hasta 12), desde que la empresa está en el sistema.
  const [a, m] = [Number(hoy.slice(0, 4)), Number(hoy.slice(5, 7))];
  const periodos = Array.from({ length: 12 }, (_, i) => { const f = new Date(Date.UTC(a, m - 2 - i, 1)); return f.toISOString().slice(0, 7).replace("-", ""); });
  const obligaciones = await tx<{ clave: string; activa: boolean }[]>`SELECT clave, activa FROM obligaciones_empresa`;
  const confirmadas = obligaciones.filter((o) => o.activa).map((o) => o.clave);
  const presentadas = new Map((await tx<{ formato: string; periodo: string; acuse: boolean }[]>`
    SELECT v.formato, v.periodo,
           EXISTS (SELECT 1 FROM documentos x WHERE NOT x.eliminado
                     AND (x.id = v.constancia_id OR (x.entidad = 'notificacion' AND x.entidad_id = v.notificacion_id))) AS acuse
      FROM envios_dgii v`).map((e) => [`${e.formato}:${e.periodo}`, e.acuse]));
  const [{ creada }] = await tx<{ creada: string }[]>`
    SELECT to_char(creada AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS creada FROM empresas WHERE id = ${id}`;
  // Fechas del calendario fiscal de la firma y sus prórrogas (entrega B · Normas y tasas).
  const fechas = Object.fromEntries((await tx<{ formato: string; periodo: string; vence: string }[]>`
    SELECT f AS formato, p AS periodo, to_char(vencimiento_fiscal(f, p), 'YYYY-MM-DD') AS vence
      FROM unnest(ARRAY['606', '607', '608', 'IT-1', 'IR-17']) AS f CROSS JOIN unnest(${periodos}::text[]) AS p`)
    .map((f) => [`${f.formato}:${f.periodo}`, f.vence]));
  const sinAcuse = "presentado: falta cargar el acuse o la notificación de la DGII";
  for (const clave of confirmadas) {
    const x = MENSUALES[clave];
    if (!x) continue;
    for (const [i, periodo] of periodos.entries()) {
      const acuse = presentadas.get(`${x.formato}:${periodo}`);
      if (acuse) continue;
      const vence = fechas[`${x.formato}:${periodo}`] ?? `${hoy.slice(0, 7)}-${String(x.dia).padStart(2, "0")}`;
      if (antesDelArranque(vence, arranque) || (i > 0 && vence < creada)) continue;
      if (acuse === undefined && dias(hoy, vence) > 7) continue;
      const anio = periodo.slice(0, 4) === hoy.slice(0, 4) || i === 0 ? "" : ` de ${periodo.slice(0, 4)}`;
      const cual = `${x.formato} de ${MESES[Number(periodo.slice(4)) - 1]}${anio}`;
      const mes = `?mes=${periodo.slice(0, 4)}-${periodo.slice(4)}`;
      const ruta = x.formato === "IT-1" ? `/dgii/it1${mes}` : x.formato === "IR-17" ? `/dgii/ir17${mes}` : `/dgii${mes}#f${x.formato}`;
      if (acuse === false) poner("declaracion", "aviso", `${cual} ${sinAcuse}`, base + ruta, vence);
      else poner("declaracion", dias(hoy, vence) < 0 ? "urgente" : "aviso", `${cual} sin presentar: ${faltan(hoy, vence)}`, base + ruta, vence);
    }
  }
  // IR-2: 120 días después del cierre del ejercicio; avisa 30 días antes.
  const [e] = await tx<{ activa: boolean; mes_cierre: number; estado_cliente: string; formalizado: boolean; vence_registro_mercantil: string | null;
    vence_nombre_comercial: string | null; fecha_asamblea: string | null; fecha_inicio_contrato: string | null; nombre: string }[]>`
    SELECT activa, mes_cierre, estado_cliente, (ficha_firmada IS NOT NULL AND hoja_firmada IS NOT NULL AND contrato_firmado IS NOT NULL) AS formalizado,
           to_char(vence_registro_mercantil, 'YYYY-MM-DD') AS vence_registro_mercantil, to_char(vence_nombre_comercial, 'YYYY-MM-DD') AS vence_nombre_comercial,
           to_char(fecha_asamblea, 'YYYY-MM-DD') AS fecha_asamblea, to_char(fecha_inicio_contrato, 'YYYY-MM-DD') AS fecha_inicio_contrato, nombre
      FROM empresas WHERE id = ${id}`;
  // Factura electrónica (entrega E1): sin la fecha de emisor electrónico en el perfil fiscal, avisa 30 días antes y urgente desde el plazo.
  const [ef] = await tx<{ emisor_ecf: boolean }[]>`SELECT emisor_ecf FROM empresas WHERE id = ${id}`;
  if (ef && !ef.emisor_ecf && e?.estado_cliente !== "prospecto" && e?.estado_cliente !== "retirado" && dias(hoy, FECHA_ECF) <= 30) {
    poner("ecf", hoy >= FECHA_ECF ? "urgente" : "aviso",
      hoy >= FECHA_ECF
        ? "Factura electrónica obligatoria desde el 15-nov-2026: marca en el perfil fiscal desde cuándo emite y por dónde"
        : `Factura electrónica obligatoria: ${faltan(hoy, FECHA_ECF)}. Marca en el perfil fiscal desde cuándo emite`,
      `${base}/fiscal`, FECHA_ECF);
  }
  // Certificados de firma de e-CF (entrega E3a): avisa 30 días antes de que venza cada uno y urgente si ya venció.
  for (const c of await tx<{ titular: string; vence: string }[]>`
      SELECT titular, to_char(vence, 'YYYY-MM-DD') AS vence FROM certificados_ecf WHERE activo ORDER BY vence`) {
    if (dias(hoy, c.vence) <= 30) {
      poner("ecf", c.vence < hoy ? "urgente" : "aviso", `Certificado de firma de ${c.titular}: ${faltan(hoy, c.vence)}. Pide la renovación y súbelo en Mi certificado`, `${base}/fiscal/ecf`, c.vence);
    }
  }
  // Solo se avisan los impuestos confirmados: si no confirmó ninguno, se avisa que falta confirmarlos.
  if (obligaciones.length === 0 && e?.activa && e.estado_cliente !== "prospecto" && e.estado_cliente !== "retirado") {
    poner("sin_impuestos", "aviso", "Falta confirmar sus impuestos en el perfil fiscal: mientras tanto no se avisan sus declaraciones", `${base}/fiscal`);
  }
  if (confirmadas.includes("ir2") && e) {
    const mc = e.mes_cierre;
    const anioFin = Number(hoy.slice(5, 7)) > mc ? a : a - 1;
    const fin = new Date(Date.UTC(anioFin, mc, 0)).toISOString().slice(0, 10);
    const periodo = fin.slice(0, 4) + fin.slice(5, 7);
    const [{ v }] = await tx<{ v: string }[]>`SELECT to_char(vencimiento_fiscal('IR-2', ${periodo}), 'YYYY-MM-DD') AS v`;
    const vence = v ?? mas(fin, 120);
    const acuse = presentadas.get(`IR-2:${periodo}`);
    if (!acuse && !antesDelArranque(vence, arranque)) {
      if (acuse === false) poner("declaracion", "aviso", `IR-2 del ejercicio ${fin.slice(0, 4)} ${sinAcuse}`, `${base}/dgii/ir2?ejercicio=${fin.slice(0, 4)}&anexo=liq`, vence);
      else if (dias(hoy, vence) <= 30) {
        poner("declaracion", dias(hoy, vence) < 0 ? "urgente" : "aviso", `IR-2 del ejercicio ${fin.slice(0, 4)} sin presentar: ${faltan(hoy, vence)}`, `${base}/dgii/ir2`, vence);
      }
    }
  }

  // Trámites abiertos (bloque 5a): 5 días antes del plazo y cuando vence sin respuesta. Prioridad 1.5: también cuando termina el tiempo
  // de espera y cuando toca un paso que no se ha tachado. Cada aviso abre el trámite en «Trámites abiertos».
  const [{ firma_id: firmaTramites }] = await tx<{ firma_id: string }[]>`SELECT firma_id FROM empresas WHERE id = ${d.empresaId}`;
  const enlaceTramite = (id: string) => `/firma/${firmaTramites}/tramites/${d.empresaId}/${id}`;
  for (const t of await tx<{ id: string; institucion: string; tipo: string; plazo: string; espera_hasta: string | null; espera_motivo: string | null }[]>`
      SELECT id, institucion, tipo, to_char(plazo, 'YYYY-MM-DD') AS plazo, to_char(espera_hasta, 'YYYY-MM-DD') AS espera_hasta, espera_motivo
        FROM tramites WHERE estado = 'abierto' AND (plazo <= ${hoy}::date + 5 OR (etapa = 'en_espera' AND espera_hasta <= ${hoy}::date))`) {
    const inst = ({ dgii: "DGII", tss: "TSS", camara: "Cámara de Comercio", onapi: "ONAPI" } as Record<string, string>)[t.institucion];
    const que = inst ? `Trámite ante ${inst} (${t.tipo})` : `Trámite «${t.tipo}»`;
    if (t.plazo <= sumarDias(hoy, 5)) {
      poner("tramite", t.plazo < hoy ? "urgente" : "aviso",
        `${que} ${t.plazo < hoy ? `venció sin respuesta el ${verFecha(t.plazo)}` : faltan(hoy, t.plazo).replace("vence", "vence el plazo")}`,
        enlaceTramite(t.id), t.plazo);
    }
    if (t.espera_hasta && t.espera_hasta <= hoy) {
      poner("tramite", "aviso", `${que}: terminó el tiempo de espera (${t.espera_motivo ?? "respuesta"}) el ${verFecha(t.espera_hasta)}`, enlaceTramite(t.id), t.espera_hasta);
    }
  }
  // La entrega de un trámite terminado que todavía no ha salido (entrega D).
  for (const t of await tx<{ id: string; tipo: string }[]>`
      SELECT id, tipo FROM tramites WHERE etapa = 'completado' AND entrega_documento_id IS NOT NULL AND entrega_enviada IS NULL`) {
    poner("tramite", "aviso", `Trámite «${t.tipo}»: está listo, falta enviarle la entrega al cliente`, enlaceTramite(t.id));
  }
  for (const p of await tx<{ tramite_id: string; tipo: string; texto: string; vence: string }[]>`
      SELECT p.tramite_id, t.tipo, p.texto, to_char(p.vence, 'YYYY-MM-DD') AS vence
        FROM pendientes_tramite p JOIN tramites t ON t.id = p.tramite_id
       WHERE NOT p.hecho AND t.estado = 'abierto' AND p.vence <= ${hoy}::date`) {
    poner("tramite", p.vence < hoy ? "urgente" : "aviso", `Trámite «${p.tipo}»: toca «${p.texto}» (desde el ${verFecha(p.vence)})`, enlaceTramite(p.tramite_id), p.vence);
  }

  // Pedidos al cliente sin respuesta (6b): a los 3 días laborables de pedirle lo que falta, y cada 3 días hasta que llegue, sale la alerta para volver a
  // pedírselo. Enviar el mensaje de nuevo la apaga hasta que pasen otros 3. Vale para los trámites y para las solicitudes.
  const feriadosPedido = new Set((await tx<{ f: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM feriados WHERE firma_id = ${firmaTramites}`).map((r) => r.f));
  const tocaRecordar = (ultimo: string) => sumarLaborables(ultimo, DIAS_RECORDATORIO, feriadosPedido) <= hoy;
  for (const t of await tx<{ id: string; tipo: string; ultimo: string; faltan: number }[]>`
      SELECT t.id, t.tipo, to_char(m.ultimo AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS ultimo,
             (SELECT count(*)::int FROM requisitos_tramite r WHERE r.tramite_id = t.id AND r.obligatorio AND r.estado = 'pendiente') AS faltan
        FROM tramites t JOIN LATERAL (SELECT max(enviado_en) AS ultimo FROM mensajes_enviados WHERE ref_tipo = 'pedido_tramite' AND ref_id = t.id) m ON m.ultimo IS NOT NULL
       WHERE t.estado = 'abierto'`) {
    if (t.faltan > 0 && tocaRecordar(t.ultimo)) {
      poner("pedido", "aviso", `Trámite «${t.tipo}»: el cliente no ha respondido lo que se le pidió el ${verFecha(t.ultimo)} (${t.faltan === 1 ? "falta 1 requisito" : `faltan ${t.faltan} requisitos`}): volver a pedírselo`,
        enlaceTramite(t.id), t.ultimo, { clave: "requisitos_servicio", ref: { tipo: "pedido_tramite", id: t.id } });
    }
  }
  for (const s of await tx<{ id: string; servicio: string | null; descripcion: string; ultimo: string; faltan: number }[]>`
      SELECT s.id, s.servicio, s.descripcion, to_char(m.ultimo AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS ultimo,
             (SELECT count(*)::int FROM requisitos_solicitud r WHERE r.solicitud_id = s.id AND r.obligatorio AND r.estado = 'pendiente') AS faltan
        FROM solicitudes s JOIN LATERAL (SELECT max(enviado_en) AS ultimo FROM mensajes_enviados WHERE ref_tipo = 'pedido' AND ref_id = s.id) m ON m.ultimo IS NOT NULL
       WHERE s.estado NOT IN ('completada', 'entregada', 'descartada', 'cancelada')`) {
    if (s.faltan > 0 && tocaRecordar(s.ultimo)) {
      poner("pedido", "aviso", `«${s.servicio ?? s.descripcion.slice(0, 80)}»: el cliente no ha respondido lo que se le pidió el ${verFecha(s.ultimo)} (${s.faltan === 1 ? "falta 1 requisito" : `faltan ${s.faltan} requisitos`}): volver a pedírselo`,
        `${base}/solicitudes/${s.id}`, s.ultimo, { clave: "requisitos_servicio", ref: { tipo: "pedido", id: s.id } });
    }
  }

  // Citas (P3c): las de hoy y mañana, con el recordatorio por WhatsApp si todavía no salió, y las que pasaron sin marcarse realizadas o canceladas.
  for (const c of await tx<{ id: string; titulo: string; fecha: string; hora: string; avisada: boolean }[]>`
      SELECT id, titulo, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora, 'HH24:MI') AS hora, recordatorio_enviado IS NOT NULL AS avisada
        FROM citas WHERE estado = 'programada' AND fecha <= ${hoy}::date + 1 ORDER BY fecha, hora`) {
    const enlace = `/firma/${firmaTramites}/mi-agenda?dia=${c.fecha}`;
    if (c.fecha < hoy) poner("cita", "urgente", `Cita «${c.titulo}» del ${verFecha(c.fecha)}: márcala como realizada o cancélala`, enlace, c.fecha);
    else {
      poner("cita", "aviso", `Cita «${c.titulo}» ${c.fecha === hoy ? "hoy" : "mañana"} a las ${verHora(c.hora)}${c.avisada ? "" : ": falta enviarle el recordatorio"}`, enlace, c.fecha,
        c.avisada ? undefined : { clave: "cita", ref: { tipo: "cita", id: c.id } });
    }
  }

  // Solicitudes del cliente con su fecha pasada y formularios en línea recibidos sin revisar (bloque 6a).
  for (const s of await tx<{ id: string; descripcion: string; servicio: string | null; fecha: string }[]>`
      SELECT id, descripcion, servicio, to_char(fecha_requerida, 'YYYY-MM-DD') AS fecha FROM solicitudes
       WHERE estado NOT IN ('completada', 'entregada', 'descartada', 'cancelada') AND fecha_requerida < ${hoy}::date`) {
    poner("solicitud", "urgente", `Solicitud atrasada (era para el ${verFecha(s.fecha)}): ${s.servicio ?? s.descripcion.slice(0, 80)}`, `${base}/solicitudes/${s.id}`, s.fecha);
  }
  // Terminada y sin enviar (5b): se le manda al cliente desde la misma solicitud.
  for (const s of await tx<{ id: string; descripcion: string; servicio: string | null }[]>`
      SELECT id, descripcion, servicio FROM solicitudes WHERE estado = 'completada' ORDER BY completada_en`) {
    poner("solicitud", "aviso", `«${s.servicio ?? s.descripcion.slice(0, 80)}» está lista: falta enviársela al cliente`, `${base}/solicitudes/${s.id}`);
  }
  const [{ recibidos }] = await tx<{ recibidos: number }[]>`SELECT count(*)::int AS recibidos FROM formularios WHERE estado = 'recibido'`;
  if (recibidos) poner("solicitud", "aviso", `${recibidos === 1 ? "Un formulario en línea recibido" : `${recibidos} formularios en línea recibidos`} por revisar`, `${base}/solicitudes`);

  // Notificaciones de pago sin pagar cerca de la fecha límite.
  for (const n of await tx<{ id: string; tipo: string; periodo: string; monto: string; fecha_limite: string; estado: string }[]>`
      SELECT id, tipo, periodo, monto::text, to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite, estado FROM notificaciones_pago WHERE estado <> 'pagada'`) {
    const p = porVencer(n, hoy);
    if (p) poner("notificacion", p === "vencida" ? "urgente" : "aviso", `Notificación ${n.tipo.toUpperCase()} de ${n.periodo.slice(4)}/${n.periodo.slice(0, 4)} por RD$${verMonto(n.monto)} sin pagar: ${faltan(hoy, n.fecha_limite)}`, `${base}/notificaciones`, n.fecha_limite,
      { clave: n.tipo === "tss" ? "notificacion_tss" : "constancia", ref: { tipo: "notificacion", id: n.id } });
  }

  // Facturas que subió el cliente por la aplicación y esperan revisión (bloque 8b).
  const [{ subidas }] = await tx<{ subidas: number }[]>`SELECT count(*)::int AS subidas FROM facturas_subidas WHERE estado = 'recibida'`;
  if (subidas) poner("facturas_subidas", "aviso", `${subidas} ${subidas === 1 ? "factura subida" : "facturas subidas"} por el cliente esperando revisión`, `${base}/facturas-subidas`);
  // Entrega 7: facturas de gasto que no pasaron la verificación y quedaron fuera del 606 hasta resolverse.
  const [{ fuera }] = await tx<{ fuera: number }[]>`
    SELECT count(*)::int AS fuera FROM verificaciones_compra v JOIN compras c ON c.id = v.compra_id WHERE v.fuera_606 AND NOT c.anulada AND v.gestion <> 'descartada'`;
  if (fuera) poner("fuera_606", "aviso", `${fuera} ${fuera === 1 ? "factura de gasto fuera" : "facturas de gasto fuera"} del 606 por no pasar la verificación`, `${base}/dgii/fuera-606`);
  // Prospecto que se registró por la aplicación (bloque 8a): solo el seguimiento; lo demás empieza cuando pase a cliente.
  // La empresa que se está constituyendo en un trámite no es un prospecto al que dar seguimiento: se sigue en su trámite.
  const constituyendo = e?.estado_cliente === "prospecto" && (await tx`SELECT 1 FROM tramites WHERE crea_empresa AND etapa NOT IN ('descartado', 'cancelado') LIMIT 1`).length > 0;
  if (constituyendo) { /* nada */ } else if (!d.propia && e?.estado_cliente === "prospecto") {
    poner("prospecto", "aviso", "Prospecto: dar seguimiento y, cuando firme el contrato, pasarlo a cliente", `${base}/solicitudes`);
  } else if (!d.propia && e && e.estado_cliente !== "retirado") {
    // Documentos del cliente no recibidos: desde el día 10, nada subido en el mes.
    if (Number(hoy.slice(8)) >= 10 && !antesDelArranque(hoy, arranque)) {
      const [{ n }] = await tx<{ n: number }[]>`SELECT (SELECT count(*) FROM recepciones WHERE subido_en >= date_trunc('month', ${hoy}::date))
           + (SELECT count(*) FROM mensajes_enviados WHERE clave = 'facturas_606' AND enviado_en >= date_trunc('month', ${hoy}::date))::int AS n`;
      if (Number(n) === 0) poner("documentos", "aviso", "No ha enviado documentos este mes (facturas de compras para el 606)", `${base}/recepcion`, hoy,
        { clave: "facturas_606", extra: { mes: `${MESES[Number(periodos[0].slice(4)) - 1]} ${periodos[0].slice(0, 4)}` } });
    }
    // Reporte mensual del día 30 (P2e.2): desde dos días antes del 30 (o del último día del mes) avisa si el reporte del mes no está generado.
    {
      const anio = Number(hoy.slice(0, 4)), mes = Number(hoy.slice(5, 7));
      const diaReporte = Math.min(30, new Date(Date.UTC(anio, mes, 0)).getUTCDate());
      if (Number(hoy.slice(8)) >= diaReporte - 2 && !antesDelArranque(`${hoy.slice(0, 7)}-${String(diaReporte).padStart(2, "0")}`, arranque)) {
        const [r] = await tx<{ estado: string }[]>`SELECT estado FROM reportes_mensuales WHERE periodo = ${hoy.slice(0, 7).replace("-", "")}`;
        if (!r || !["aprobado", "enviado"].includes(r.estado)) {
          poner("reporte", Number(hoy.slice(8)) >= diaReporte ? "urgente" : "aviso", `Reporte mensual de ${MESES[mes - 1]}: ${r ? "falta generar el PDF y enviarlo" : "sin preparar"} (sale el ${diaReporte})`, `${base}/bitacora/reporte?mes=${hoy.slice(0, 7)}`);
        }
      }
    }
    if (!e.formalizado) poner("formalizacion", "aviso", "Sin formalizar: falta la fecha de la ficha, la hoja de acuerdo o el contrato firmados", `${base}/empresa?seccion=relacion`);
    // Registro mercantil y nombre comercial: 60 días antes. Asamblea ordinaria: 30 días antes.
    for (const [f, que, antes] of [[e.vence_registro_mercantil, "El registro mercantil", 60], [e.vence_nombre_comercial, "El nombre comercial (ONAPI)", 60], [e.fecha_asamblea, "La asamblea ordinaria anual", 30]] as const) {
      if (f && dias(hoy, f) <= antes) poner("registro", dias(hoy, f) < 0 ? "urgente" : "aviso", `${que} ${que.startsWith("La asamblea") ? (dias(hoy, f) < 0 ? `era el ${verFecha(f)}` : `es el ${verFecha(f)}`) : faltan(hoy, f)}`, `${base}/empresa?seccion=sociedad`, f);
    }
    // Otros documentos que vencen (P2c.4): cada uno con sus días de aviso.
    for (const x of await tx<{ nombre: string; vence: string; avisar_dias: number }[]>`
        SELECT nombre, to_char(vence, 'YYYY-MM-DD') AS vence, avisar_dias FROM vencimientos_empresa WHERE activo`) {
      if (dias(hoy, x.vence) <= x.avisar_dias) poner("vencimiento", dias(hoy, x.vence) < 0 ? "urgente" : "aviso", `${x.nombre}: ${faltan(hoy, x.vence)}`, `${base}/empresa?seccion=vencimientos`, x.vence);
    }
    // Vacaciones de sus empleados (ajustes del 11-dic): desde 30 días antes, hasta que se anoten.
    for (const x of await empleadosConVacaciones(tx)) {
      const v = avisoVacaciones(vacacionesDe(x, hoy), hoy);
      if (v) poner("vacaciones", "aviso", v.texto, `/firma/${firmaTramites}/vacaciones?empresa=${id}`, v.fecha);
    }
    // Fidelidad: cumpleaños de los contactos (hoy o mañana) y aniversario con Empire (en los próximos 7 días).
    for (const c of await tx<{ nombre: string; nacimiento: string }[]>`
        SELECT nombre, to_char(nacimiento, 'YYYY-MM-DD') AS nacimiento FROM contactos_empresa WHERE nacimiento IS NOT NULL`) {
      const cumple = proximo(c.nacimiento, hoy);
      if (dias(hoy, cumple) <= 1) poner("fidelidad", "aviso", `${dias(hoy, cumple) === 0 ? "Hoy" : "Mañana"} cumple años ${c.nombre}`, `${base}/empresa?seccion=contactos`, cumple,
        { clave: "cumpleanos", extra: { nombre: c.nombre } });
    }
    if (e.fecha_inicio_contrato) {
      const aniv = proximo(e.fecha_inicio_contrato, hoy);
      const anios = Number(aniv.slice(0, 4)) - Number(e.fecha_inicio_contrato.slice(0, 4));
      if (anios > 0 && dias(hoy, aniv) <= 7) poner("fidelidad", "aviso", `${dias(hoy, aniv) === 0 ? "Hoy" : `El ${verFecha(aniv)}`} cumple ${anios} año${anios > 1 ? "s" : ""} con la firma`, `${base}/empresa?seccion=relacion`, aniv,
        { clave: "aniversario", extra: { años: String(anios) } });
    }
  }

  // Propuestas enviadas y sin respuesta a punto de vencer (rediseño, entrega 6).
  if (d.propia) {
    for (const p of await tx<{ id: string; numero: number; cliente: string; vence: string }[]>`
        SELECT p.id, p.numero, c.nombre AS cliente, to_char(p.valida_hasta, 'YYYY-MM-DD') AS vence FROM propuestas p JOIN clientes c ON c.id = p.cliente_id
         WHERE p.empresa_id = ${d.empresaId} AND p.estado = 'enviada' AND p.valida_hasta BETWEEN ${hoy}::date AND ${hoy}::date + 3`) {
      poner("propuesta", p.vence === hoy ? "urgente" : "aviso", `La propuesta n.º ${p.numero} a ${p.cliente} vence el ${verFecha(p.vence)} sin respuesta`, `${base}/propuestas/${p.id}`, p.vence);
    }
  }
  if (d.propia) alertas.push(...await alertasDeIgualas(tx, { hoy, base, arranque }));
  return alertas.sort((x, y) => (x.nivel === y.nivel ? x.orden.localeCompare(y.orden) : x.nivel === "urgente" ? -1 : 1));
}

// Lo de la facturación mensual, que vive en la empresa que factura: atrasadas, avisos de los acuerdos, IR-2 por cobrar aparte, lo que no se
// pudo preparar y el ciclo del mes.
export async function alertasDeIgualas(tx: Tx, d: { hoy: string; base: string; arranque: string | null }): Promise<Alerta[]> {
  const { hoy, base, arranque } = d;
  const alertas: Alerta[] = [];
  const poner = (nivel: Alerta["nivel"], texto: string, enlace: string, orden = hoy) => alertas.push({ tipo: "contrato", nivel, texto, enlace, orden });

  for (const f of await tx<{ cliente: string; saldo: string; vence: string; iguala: boolean }[]>`
      SELECT c.nombre AS cliente, s.saldo::text, to_char(f.vence, 'YYYY-MM-DD') AS vence, f.acuerdo_id IS NOT NULL AS iguala
        FROM facturas f JOIN saldos_factura s ON s.factura_id = f.id JOIN clientes c ON c.id = f.cliente_id
       WHERE (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL) AND f.estado = 'emitida' AND NOT f.anulada AND s.saldo > 0 AND f.vence < ${hoy}::date`) {
    poner("urgente", `${f.iguala ? "Iguala atrasada" : "Mensualidad del sistema atrasada"} de ${f.cliente}: RD$${verMonto(f.saldo)} (venció el ${verFecha(f.vence)})`, `${base}/cxc`, f.vence);
  }
  for (const x of await avisosDePrecios(tx, hoy)) poner("aviso", x.texto, `${base}/igualas/precios`, x.hasta);
  const ficha = (empresaId: string | null) => (empresaId ? `/e/${empresaId}/empresa?seccion=relacion` : `${base}/igualas`);
  for (const x of await igualasBajoLista(tx, hoy)) {
    poner("aviso", `${x.cliente}: la iguala de RD$${verMonto(x.monto)} está por debajo del precio de su categoría (RD$${verMonto(x.lista)})`, ficha(x.empresaId));
  }
  for (const x of await emprendedoresPorTerminar(tx, hoy)) {
    const despues = CATEGORIAS[x.despues as keyof typeof CATEGORIAS];
    poner("aviso", x.hasta >= hoy
      ? `${x.cliente}: deja de ser emprendedor el ${verFecha(x.hasta)} y pasa a ${despues}; avísale el precio nuevo`
      : `${x.cliente}: terminó su plazo de emprendedor el ${verFecha(x.hasta)}; ya se le cobra como ${despues}`, ficha(x.empresa_id), x.hasta);
  }
  const acuerdos = await listarAcuerdos(tx);
  for (const x of avisosDe(acuerdos, hoy, arranque)) poner("aviso", `${x.acuerdo.cliente}: ${x.texto}`, `${base}/igualas`);
  for (const x of await ir2PorCobrar(tx, acuerdos, hoy, arranque)) {
    poner(x.vence < hoy ? "urgente" : "aviso", `${x.cliente}: cobrar aparte el IR-2 del ejercicio cerrado el ${verFecha(x.cierre)} (mínimo RD$${verMonto(x.iguala)})`, `${base}/igualas`, x.vence);
  }
  const [ultima] = await tx<{ errores: string[] }[]>`SELECT errores FROM generaciones_igualas ORDER BY fecha DESC LIMIT 1`;
  if (ultima?.errores.length) poner("urgente", `No se pudieron preparar facturas del mes: ${ultima.errores.join("; ")}`, `${base}/igualas`);

  // El ciclo (rediseño por menú, entrega B): facturar del 25 al 30, verificar y enviar el cobro el 30. Se mira el mes pasado, por lo que haya
  // quedado, y el mes en curso desde el 25.
  const actual = periodoDe(hoy);
  for (const periodo of [sumarMeses(actual, -1), actual]) {
    const desde = fechaFacturacion(periodo, DIA_MINIMO), cobro = fechaFacturacion(periodo, DIA_MAXIMO);
    if (hoy < desde || antesDelArranque(cobro, arranque)) continue;
    const mes = nombrePeriodo(periodo), enlace = `${base}/igualas?periodo=${periodo}`;
    const facturas = await tx<{ acuerdo_id: string | null; mensualidad_id: string | null; estado: string; verificada: boolean; enviada: boolean; saldo: string }[]>`
      SELECT f.acuerdo_id, f.mensualidad_id, f.estado, s.saldo::text,
             EXISTS (SELECT 1 FROM verificaciones_iguala v WHERE v.factura_id = f.id AND v.total = f.total) AS verificada,
             EXISTS (SELECT 1 FROM mensajes_enviados m WHERE m.ref_tipo = 'factura' AND m.ref_id = f.id) AS enviada
        FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id
       WHERE (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL) AND f.periodo = ${periodo} AND NOT f.anulada`;
    const emitidas = facturas.filter((f) => f.estado === "emitida");
    const hechas = new Set(emitidas.flatMap((f) => [f.acuerdo_id, f.mensualidad_id]));
    const sinIguala = acuerdos.filter((a) => a.activo && !a.cliente_inactivo && !a.cliente_no_fijo && !a.cliente_suspendido && !hechas.has(a.id) && (igualaDelMes(a, periodo)?.total ?? 0n) > 0n);
    const conIguala = new Set(sinIguala.map((a) => a.cliente_id));
    const sinSistema = (await listarMensualidades(tx, true))
      .filter((m) => !m.cliente_inactivo && !m.cliente_suspendido && periodoDe(m.desde) <= periodo && !hechas.has(m.id) && !conIguala.has(m.cliente_id));
    const faltan = sinIguala.length + sinSistema.length;
    if (faltan) poner(hoy >= cobro ? "urgente" : "aviso", `Igualas de ${mes}: ${faltan === 1 ? "falta 1 por facturar" : `faltan ${faltan} por facturar`} (del ${DIA_MINIMO} al ${DIA_MAXIMO})`, enlace, cobro);
    const sinVerificar = emitidas.filter((f) => !f.verificada && Number(f.saldo) > 0).length;
    if (sinVerificar) poner(hoy >= cobro ? "urgente" : "aviso", `Igualas de ${mes}: ${sinVerificar} por verificar antes de enviar`, enlace, cobro);
    const sinEnviar = emitidas.filter((f) => f.verificada && !f.enviada && Number(f.saldo) > 0).length;
    if (sinEnviar && hoy >= cobro) poner("urgente", `Igualas de ${mes}: ${sinEnviar === 1 ? "1 cobro por enviar" : `${sinEnviar} cobros por enviar`} por WhatsApp`, enlace, cobro);
  }
  return alertas;
}
