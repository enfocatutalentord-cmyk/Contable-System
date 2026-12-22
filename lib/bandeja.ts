import { DIAS_RECORDATORIO } from "./alertas.ts";
import { arranqueDeEmpresa } from "./arranque.ts";
import { db, type Tx } from "./db.ts";
import { sumarLaborables } from "./dias-laborables.ts";
import { DIAS_PENDIENTE } from "./mensajes-programados.ts";
import type { Ref } from "./mensajes-db.ts";
import { verFecha, verMonto } from "./montos.ts";

// Reconstrucción 10a: la bandeja de envíos. Todo lo que ya está terminado y falta mandarle al cliente. No guarda nada: cada cosa
// sale de la lista cuando se envía (por la misma marca que usan sus propias pantallas).

export const GRUPOS_ENVIO = {
  cobro: "Cobros", pago: "Notificaciones de pago", entrega: "Documentos terminados", reporte: "Reportes del mes", firma: "Documentos para firmar",
  pedido: "Pedidos de información", programado: "Mensajes programados",
} as const;
export type GrupoEnvio = keyof typeof GRUPOS_ENVIO;

export type PorEnviar = { grupo: GrupoEnvio; texto: string; detalle: string; desde: string; enlace: string; clave: string; ref: Ref; cliente?: string };

const FECHA = (columna: string) => `to_char(${columna} AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD')`;

// Lo de una empresa. «propia» es la que factura: ahí están los cobros de las igualas, que se muestran con el nombre de su cliente.
// Corre dentro de conEmpresa.
export async function porEnviarDe(tx: Tx, d: { empresaId: string; firmaId: string; hoy: string; propia: boolean }): Promise<PorEnviar[]> {
  const id = d.empresaId;
  const base = `/e/${id}`;
  const l: PorEnviar[] = [];

  if (d.propia) {
    const arranque = await arranqueDeEmpresa(tx);
    // Igualas verificadas, con saldo, que no han salido por WhatsApp ni por correo.
    for (const f of await tx<{ id: string; ncf: string; saldo: string; fecha: string; cliente: string }[]>`
        SELECT f.id, f.ncf, s.saldo::text, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, c.nombre AS cliente
          FROM facturas f
          JOIN saldos_factura s ON s.factura_id = f.id AND s.saldo > 0
          JOIN clientes c ON c.id = f.cliente_id
          JOIN verificaciones_iguala v ON v.factura_id = f.id AND v.total = f.total
         WHERE f.empresa_id = ${id} AND f.estado = 'emitida' AND NOT f.anulada AND (f.acuerdo_id IS NOT NULL OR f.mensualidad_id IS NOT NULL)
           AND f.fecha >= COALESCE(${arranque}::date, f.fecha)
           AND NOT EXISTS (SELECT 1 FROM mensajes_enviados m WHERE m.ref_tipo = 'factura' AND m.ref_id = f.id)
           AND NOT EXISTS (SELECT 1 FROM correos_enviados e WHERE e.ref_id = f.id AND e.estado = 'enviado')
         ORDER BY f.fecha`) {
      l.push({ grupo: "cobro", cliente: f.cliente, texto: `Cobro de la factura ${f.ncf}`, detalle: `Debe RD$${verMonto(f.saldo)}`, desde: f.fecha,
        enlace: `${base}/facturas/${f.id}`, clave: "cobro_iguala", ref: { tipo: "factura", id: f.id } });
    }
  }

  for (const n of await tx<{ id: string; tipo: string; concepto: string | null; monto: string; limite: string; creado: string }[]>`
      SELECT id, tipo, concepto, monto::text, to_char(fecha_limite, 'YYYY-MM-DD') AS limite, ${tx.unsafe(FECHA("creado"))} AS creado
        FROM notificaciones_pago WHERE empresa_id = ${id} AND estado = 'pendiente' ORDER BY fecha_limite`) {
    l.push({ grupo: "pago", texto: n.concepto ?? (n.tipo === "tss" ? "Notificación de la TSS" : "Pago a la DGII"),
      detalle: `RD$${verMonto(n.monto)} · se paga hasta el ${verFecha(n.limite)}`, desde: n.creado,
      enlace: `${base}/notificaciones`, clave: n.tipo === "tss" ? "notificacion_tss" : "constancia", ref: { tipo: "notificacion", id: n.id } });
  }

  const tramites = await tx<{ id: string; tipo: string; listo: string; solicitud_id: string | null }[]>`
    SELECT t.id, t.tipo, ${tx.unsafe(FECHA("COALESCE(t.cerrado_en, t.creado)"))} AS listo, t.solicitud_id
      FROM tramites t JOIN documentos x ON x.id = t.entrega_documento_id AND NOT x.eliminado
     WHERE t.empresa_id = ${id} AND t.etapa = 'completado' AND t.entrega_enviada IS NULL ORDER BY t.cerrado_en`;
  for (const t of tramites) {
    l.push({ grupo: "entrega", texto: t.tipo, detalle: "Trámite terminado", desde: t.listo,
      enlace: `/firma/${d.firmaId}/tramites/${id}/${t.id}`, clave: "entrega_tramite", ref: { tipo: "entrega", id: t.id } });
  }
  // Una solicitud que se completó por su trámite se envía una sola vez: sale por el trámite.
  const porTramite = new Set(tramites.map((t) => t.solicitud_id));
  for (const s of await tx<{ id: string; nombre: string; listo: string }[]>`
      SELECT s.id, COALESCE(NULLIF(s.servicio, ''), left(s.descripcion, 80)) AS nombre, ${tx.unsafe(FECHA("COALESCE(s.completada_en, s.creado)"))} AS listo
        FROM solicitudes s JOIN documentos x ON x.id = s.documento_id AND NOT x.eliminado
       WHERE s.empresa_id = ${id} AND s.estado = 'completada' ORDER BY s.completada_en`) {
    if (porTramite.has(s.id)) continue;
    l.push({ grupo: "entrega", texto: s.nombre, detalle: "Solicitud terminada", desde: s.listo,
      enlace: `${base}/solicitudes/${s.id}`, clave: "entrega_solicitud", ref: { tipo: "entrega_solicitud", id: s.id } });
  }

  for (const r of await tx<{ id: string; periodo: string; aprobado: string }[]>`
      SELECT id, periodo, ${tx.unsafe(FECHA("COALESCE(aprobado_en, preparado_en)"))} AS aprobado
        FROM reportes_mensuales WHERE empresa_id = ${id} AND estado = 'aprobado' ORDER BY periodo`) {
    const mes = `${r.periodo.slice(0, 4)}-${r.periodo.slice(4)}`;
    l.push({ grupo: "reporte", texto: `Reporte de ${r.periodo.slice(4)}/${r.periodo.slice(0, 4)}`, detalle: "PDF generado", desde: r.aprobado,
      enlace: `${base}/bitacora/reporte?mes=${mes}`, clave: "reporte_mensual", ref: { tipo: "reporte", id: r.id } });
  }

  for (const f of await tx<{ id: string; titulo: string; creado: string }[]>`
      SELECT id, titulo, ${tx.unsafe(FECHA("creado"))} AS creado FROM solicitudes_firma
       WHERE empresa_id = ${id} AND estado = 'pendiente' AND token_hash IS NULL ORDER BY creado`) {
    l.push({ grupo: "firma", texto: f.titulo, detalle: "Falta mandarle el enlace para firmar", desde: f.creado,
      enlace: `/firma/${d.firmaId}/firmas`, clave: "firma_documento", ref: { tipo: "firma", id: f.id } });
  }

  // Mensajes programados de estos días (también los automáticos que no salieron). Las plantillas son de la firma: conexión dueña, por empresa.
  for (const m of await db()<{ id: string; clave: string; nombre: string; fecha: string; persona: string | null; estado: string; error: string | null }[]>`
      SELECT m.id, p.clave, p.nombre, to_char(m.fecha, 'YYYY-MM-DD') AS fecha, m.persona, m.estado, m.error
        FROM mensajes_programados m JOIN plantillas_mensaje p ON p.id = m.plantilla_id
       WHERE m.empresa_id = ${id} AND m.firma_id = ${d.firmaId} AND m.estado IN ('pendiente', 'fallo') AND p.activo
         AND m.fecha > ${d.hoy}::date - ${DIAS_PENDIENTE}::int AND m.fecha <= ${d.hoy}::date
       ORDER BY m.fecha`) {
    l.push({ grupo: "programado", texto: m.persona ? `${m.nombre} · ${m.persona}` : m.nombre, detalle: m.estado === "fallo" ? `No salió: ${m.error}` : `Toca el ${verFecha(m.fecha)}`,
      desde: m.fecha, enlace: `/firma/${d.firmaId}/mensajes`, clave: m.clave, ref: { tipo: "programado", id: m.id } });
  }

  // Pedidos: lo que falta que el cliente entregue y nunca se le pidió, o se le pidió hace 3 días laborables sin respuesta.
  const feriados = new Set((await tx<{ f: string }[]>`SELECT to_char(fecha, 'YYYY-MM-DD') AS f FROM feriados WHERE firma_id = ${d.firmaId}`).map((r) => r.f));
  const pedidos = await tx<{ tipo: "pedido" | "pedido_tramite"; id: string; nombre: string; faltan: number; creado: string; ultimo: string | null }[]>`
    SELECT 'pedido' AS tipo, s.id, COALESCE(NULLIF(s.servicio, ''), left(s.descripcion, 80)) AS nombre, count(*)::int AS faltan,
           ${tx.unsafe(FECHA("s.creado"))} AS creado,
           (SELECT ${tx.unsafe(FECHA("max(m.enviado_en)"))} FROM mensajes_enviados m WHERE m.ref_tipo = 'pedido' AND m.ref_id = s.id) AS ultimo
      FROM solicitudes s JOIN requisitos_solicitud r ON r.solicitud_id = s.id AND r.obligatorio AND r.estado = 'pendiente'
     WHERE s.empresa_id = ${id} AND s.estado NOT IN ('completada', 'entregada', 'descartada', 'cancelada') GROUP BY s.id
    UNION ALL
    SELECT 'pedido_tramite', t.id, t.tipo, count(*)::int, ${tx.unsafe(FECHA("t.creado"))},
           (SELECT ${tx.unsafe(FECHA("max(m.enviado_en)"))} FROM mensajes_enviados m WHERE m.ref_tipo = 'pedido_tramite' AND m.ref_id = t.id)
      FROM tramites t JOIN requisitos_tramite r ON r.tramite_id = t.id AND r.obligatorio AND r.estado = 'pendiente'
     WHERE t.empresa_id = ${id} AND t.estado = 'abierto' GROUP BY t.id`;
  for (const p of pedidos) {
    if (p.ultimo && sumarLaborables(p.ultimo, DIAS_RECORDATORIO, feriados) > d.hoy) continue;
    const faltan = p.faltan === 1 ? "Falta 1 requisito" : `Faltan ${p.faltan} requisitos`;
    l.push({ grupo: "pedido", texto: p.nombre, detalle: p.ultimo ? `${faltan} · se le pidió el ${verFecha(p.ultimo)} y no ha respondido` : `${faltan} · todavía no se le ha pedido`,
      desde: p.ultimo ?? p.creado, enlace: p.tipo === "pedido" ? `${base}/solicitudes/${p.id}` : `/firma/${d.firmaId}/tramites/${id}/${p.id}`,
      clave: "requisitos_servicio", ref: { tipo: p.tipo, id: p.id } });
  }
  // Si se envió a aprobación desde su ficha, la bandeja dice en qué quedó.
  const revisiones = new Map((await tx<{ id: string; estado: string; por: string | null }[]>`
    SELECT a.referencia_id AS id, a.estado, u.nombre AS por FROM aprobaciones a LEFT JOIN usuarios u ON u.id = a.resuelto_por
     WHERE a.empresa_id = ${id} AND a.tipo IN ('solicitud', 'tramite')`).map((r) => [r.id, r]));
  return l.map((i) => {
    const r = i.grupo === "entrega" ? revisiones.get(i.ref.id) : undefined;
    if (!r) return i;
    const nota = r.estado === "aprobada" ? `aprobado por ${r.por}` : r.estado === "pendiente" ? "esperando aprobación" : r.estado === "rechazada" ? "rechazado" : "devuelto para corregir";
    return { ...i, detalle: `${i.detalle} · ${nota}` };
  });
}

// Historial (rediseño del 21-dic-2026): todo lo que ya se mandó por WhatsApp o correo, con su comprobante. No guarda nada nuevo: lee
// los mensajes y los correos que cada pantalla ya registraba.
export type Enviado = {
  id: string; empresa_id: string; cliente: string; que: string; texto: string; medio: "correo" | "whatsapp"; destino: string;
  fecha: string; hora: string; orden: string; quien: string; por: string; salio: boolean; error: string | null;
  deshecho: string | null; // quién lo deshizo y cuándo: el comprobante no se borra
};
export type FiltrosEnviados = { desde: string | null; hasta: string | null; medio: "" | "correo" | "whatsapp" };

export const LIMITE_ENVIADOS = 300;

// Lo de una empresa. Corre dentro de conEmpresa. En la que factura, el cliente es el de la factura, el cobro o la propuesta.
export async function enviadosDe(tx: Tx, empresaId: string, f: FiltrosEnviados): Promise<Enviado[]> {
  const DIA = (c: string) => tx.unsafe(`(${c} AT TIME ZONE 'America/Santo_Domingo')::date`);
  const HORA = (c: string) => tx.unsafe(`to_char(${c} AT TIME ZONE 'America/Santo_Domingo', 'HH12:MI:SS AM')`);
  const mensajes = await tx<Enviado[]>`
    SELECT m.id, m.empresa_id, COALESCE(cf.nombre, cc.nombre, cp.nombre, e.nombre) AS cliente,
           m.nombre || COALESCE(' · ' || d.titulo, '') AS que, m.texto,
           CASE WHEN m.destino = 'correo' THEN 'correo' ELSE 'whatsapp' END AS medio,
           CASE m.destino WHEN 'correo' THEN COALESCE(m.correo, '') WHEN 'contacto' THEN COALESCE(m.telefono, '') ELSE 'chat o grupo elegido' END AS destino,
           to_char(${DIA("m.enviado_en")}, 'YYYY-MM-DD') AS fecha, ${HORA("m.enviado_en")} AS hora, m.enviado_en::text AS orden,
           u.nombre AS quien, m.enviado_por AS por, true AS salio, NULL AS error, NULL AS deshecho
      FROM mensajes_enviados m
      JOIN empresas e ON e.id = m.empresa_id JOIN usuarios u ON u.id = m.enviado_por
      LEFT JOIN enlaces_documento d ON d.id = m.enlace_id
      LEFT JOIN facturas fa ON m.ref_tipo = 'factura' AND fa.id = m.ref_id LEFT JOIN clientes cf ON cf.id = fa.cliente_id
      LEFT JOIN cobros co ON m.ref_tipo = 'cobro' AND co.id = m.ref_id LEFT JOIN clientes cc ON cc.id = co.cliente_id
      LEFT JOIN propuestas pr ON m.ref_tipo = 'propuesta' AND pr.id = m.ref_id LEFT JOIN clientes cp ON cp.id = pr.cliente_id
     WHERE m.empresa_id = ${empresaId}
       AND (${f.desde}::date IS NULL OR ${DIA("m.enviado_en")} >= ${f.desde}::date)
       AND (${f.hasta}::date IS NULL OR ${DIA("m.enviado_en")} <= ${f.hasta}::date)
       AND (${f.medio} = '' OR ${f.medio} = CASE WHEN m.destino = 'correo' THEN 'correo' ELSE 'whatsapp' END)
     ORDER BY m.enviado_en DESC LIMIT ${LIMITE_ENVIADOS}`;
  const correos = f.medio === "whatsapp" ? [] : await tx<Enviado[]>`
    SELECT c.id, c.empresa_id, COALESCE(cl.nombre, e.nombre) AS cliente, c.asunto AS que, c.texto, 'correo' AS medio, c.para AS destino,
           to_char(${DIA("c.enviado_en")}, 'YYYY-MM-DD') AS fecha, ${HORA("c.enviado_en")} AS hora, c.enviado_en::text AS orden,
           u.nombre AS quien, c.enviado_por AS por, c.estado = 'enviado' AS salio, c.error, NULL AS deshecho
      FROM correos_enviados c
      JOIN empresas e ON e.id = c.empresa_id JOIN usuarios u ON u.id = c.enviado_por
      LEFT JOIN facturas fa ON fa.id = c.ref_id LEFT JOIN clientes cl ON cl.id = fa.cliente_id
     WHERE c.empresa_id = ${empresaId}
       AND (${f.desde}::date IS NULL OR ${DIA("c.enviado_en")} >= ${f.desde}::date)
       AND (${f.hasta}::date IS NULL OR ${DIA("c.enviado_en")} <= ${f.hasta}::date)
     ORDER BY c.enviado_en DESC LIMIT ${LIMITE_ENVIADOS}`;
  // Lo que se deshizo: salió de las listas, pero su comprobante se conserva.
  const enviadoEn = "(x.mensaje->>'enviado_en')::timestamptz";
  const deshechos = await tx<Enviado[]>`
    SELECT x.id, x.empresa_id, e.nombre AS cliente, x.mensaje->>'nombre' AS que, x.mensaje->>'texto' AS texto,
           CASE WHEN x.mensaje->>'destino' = 'correo' THEN 'correo' ELSE 'whatsapp' END AS medio,
           COALESCE(x.mensaje->>'correo', x.mensaje->>'telefono', 'chat o grupo elegido') AS destino,
           to_char(${DIA(enviadoEn)}, 'YYYY-MM-DD') AS fecha, ${HORA(enviadoEn)} AS hora, (${tx.unsafe(enviadoEn)})::text AS orden,
           u.nombre AS quien, u.id AS por, true AS salio, NULL AS error,
           COALESCE(d.nombre, 'alguien') || ', ' || to_char(x.deshecho_en AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY HH12:MI AM') AS deshecho
      FROM envios_deshechos x
      JOIN empresas e ON e.id = x.empresa_id JOIN usuarios u ON u.id = (x.mensaje->>'enviado_por')::uuid
      LEFT JOIN usuarios d ON d.id = x.deshecho_por
     WHERE x.empresa_id = ${empresaId}
       AND (${f.desde}::date IS NULL OR ${DIA(enviadoEn)} >= ${f.desde}::date)
       AND (${f.hasta}::date IS NULL OR ${DIA(enviadoEn)} <= ${f.hasta}::date)
       AND (${f.medio} = '' OR ${f.medio} = CASE WHEN x.mensaje->>'destino' = 'correo' THEN 'correo' ELSE 'whatsapp' END)
     ORDER BY x.deshecho_en DESC LIMIT ${LIMITE_ENVIADOS}`;
  return [...mensajes, ...correos, ...deshechos];
}
