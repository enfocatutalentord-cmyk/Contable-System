import { alertasDeEmpresa, type Alerta } from "./alertas";
import { estadoDelMes } from "./impuestos-mes";
import { conEmpresa, db } from "./db";
import { hoyISO, verFecha, verMonto } from "./montos";

// Lo que la firma ve en «Inicio de la firma»: sus clientes con lo pendiente y la actividad del equipo y de los clientes.

export type ClienteFirma = {
  id: string; nombre: string; rnc: string | null; activa: boolean; fecha_bloqueo: string | null;
  responsable_id: string | null; responsable: string | null;
  propia: boolean; // una empresa de la dueña: va en Contabilidad, no es un cliente (Prioridad 1.1)
  usa_retenciones?: boolean; // Empire: sus pantallas de cobro piden retenciones (migración 131)
  empire: boolean; // la propia que factura a los clientes de la firma (bloque 1b)
  // Lista maestra (ficha del cliente, bloque 1a).
  categoria: string | null; tipo_cliente: string | null; estado_cliente: string; modalidad: string | null; origen: "vendario" | "aplicacion" | "manual"; nombre_provisional: boolean; en_constitucion: boolean;
  fecha_inicio_contrato: string | null; formalizado: boolean; creada: string;
  como_llego: string | null; referido_por: string | null;
};

// El equipo de la firma (para elegir responsables).
// El equipo de la firma, sin los usuarios de los clientes (rediseño R6: no aparecen en las listas de responsables).
export const equipoDe = (firmaId: string) => db()<{ id: string; nombre: string }[]>`
  SELECT u.id, u.nombre FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id
   WHERE mf.firma_id = ${firmaId}
     AND (mf.administrador OR mf.permisos_clientes IS NOT NULL OR mf.permisos_empire IS NOT NULL
          OR EXISTS (SELECT 1 FROM miembros m JOIN empresas e ON e.id = m.empresa_id JOIN perfiles p ON p.id = m.perfil_id
                      WHERE m.usuario_id = mf.usuario_id AND e.firma_id = mf.firma_id AND NOT p.para_clientes)
          OR NOT EXISTS (SELECT 1 FROM miembros m JOIN empresas e ON e.id = m.empresa_id WHERE m.usuario_id = mf.usuario_id AND e.firma_id = mf.firma_id))
   ORDER BY u.nombre`;

// El administrador de la firma ve todos los clientes; el resto, los que tiene asignados.
export async function clientesDeFirma(firmaId: string, usuarioId: string, administrador: boolean, conInactivos = false): Promise<ClienteFirma[]> {
  return db()<ClienteFirma[]>`
    SELECT e.id, e.nombre, e.rnc, e.activa, to_char(e.fecha_bloqueo, 'YYYY-MM-DD') AS fecha_bloqueo, e.responsable_id, r.nombre AS responsable,
           e.contabilidad_propia AS propia, e.id IS NOT DISTINCT FROM f.empresa_propia_id AS empire, e.usa_retenciones, e.categoria, e.tipo_cliente, e.estado_cliente, e.modalidad, e.como_llego, e.referido_por,
           CASE WHEN EXISTS (SELECT 1 FROM vendario_clientes v WHERE v.empresa_id = e.id) THEN 'vendario' WHEN e.alta_app IS NOT NULL THEN 'aplicacion' ELSE 'manual' END AS origen,
           e.nombre_provisional, e.en_constitucion, to_char(e.fecha_inicio_contrato, 'YYYY-MM-DD') AS fecha_inicio_contrato,
           (e.ficha_firmada IS NOT NULL AND e.hoja_firmada IS NOT NULL AND e.contrato_firmado IS NOT NULL) AS formalizado,
           to_char(e.creada AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS creada
      FROM empresas e
      JOIN firmas f ON f.id = e.firma_id
      LEFT JOIN usuarios r ON r.id = e.responsable_id
     WHERE e.firma_id = ${firmaId} AND (${conInactivos} OR e.activa)
       -- Con módulos marcados, de las empresas propias solo se abre Empire y solo con Facturación (fase 2, entrega 11).
       AND NOT (e.contabilidad_propia AND EXISTS (SELECT 1 FROM miembros_firma x WHERE x.firma_id = e.firma_id AND x.usuario_id = ${usuarioId} AND NOT x.administrador
                  AND x.modulos IS NOT NULL AND (e.id IS DISTINCT FROM f.empresa_propia_id OR x.permisos_empire IS NULL)))
       -- Quien lleva la marca «sin negocio» no ve las empresas propias que no facturan (Contabilidad aparte), aunque administre la firma; Empire sí (solo su facturación).
       AND NOT (e.contabilidad_propia AND e.id IS DISTINCT FROM f.empresa_propia_id AND EXISTS (SELECT 1 FROM miembros_firma x WHERE x.firma_id = e.firma_id AND x.usuario_id = ${usuarioId} AND x.sin_negocio))
       AND (${administrador} OR EXISTS (SELECT 1 FROM miembros m WHERE m.empresa_id = e.id AND m.usuario_id = ${usuarioId})
            OR EXISTS (SELECT 1 FROM miembros_firma mf WHERE mf.firma_id = e.firma_id AND mf.usuario_id = ${usuarioId}
                        AND CASE WHEN e.contabilidad_propia THEN mf.permisos_empire IS NOT NULL
                                 ELSE mf.permisos_clientes IS NOT NULL AND (mf.alcance = 'todos' OR (mf.alcance = 'mis_clientes' AND e.responsable_id = ${usuarioId})
                                                                            OR e.id = ANY (mf.clientes)) END))
     ORDER BY e.id IS NOT DISTINCT FROM f.empresa_propia_id DESC, e.contabilidad_propia DESC, e.activa DESC, e.nombre`;
}

// Las alertas de todos los clientes de la firma (bloque 3b), con el cliente de cada una.
export async function alertasDeFirma(todos: ClienteFirma[], hoy: string): Promise<(Alerta & { cliente: ClienteFirma })[]> {
  const clientes = todos.filter((c) => c.estado_cliente !== "retirado"); // al retirado ya no se le lleva nada
  const listas = await Promise.all(clientes.map((c) => conEmpresa(c.id, (tx) => alertasDeEmpresa(tx, { empresaId: c.id, hoy, propia: c.propia }))));
  return clientes.flatMap((c, i) => listas[i].map((a) => ({ ...a, cliente: c })))
    .sort((x, y) => (x.nivel === y.nivel ? x.orden.localeCompare(y.orden) : x.nivel === "urgente" ? -1 : 1));
}

// Impuestos del mes de cada cliente (bloque 4a): qué declara, qué ya presentó, cuánto paga y si su mes se puede cerrar.
export async function impuestosDeFirma(clientes: ClienteFirma[], periodo: string, hoy: string) {
  const estados = await Promise.all(clientes.map((c) => conEmpresa(c.id, (tx) => estadoDelMes(tx, periodo, hoy))));
  return clientes.map((c, i) => ({ cliente: c, ...estados[i] }));
}

export type Resumen = {
  documentosPorProcesar: number; facturasPorRevisar: number; pendientesDeRegistrar: number; tramitesPorVencer: number; solicitudesAbiertas: number;
  notificaciones: number; notificacionesPorVencer: number; gestionesVencidas: number; // bloque 3a
  porEnviar: number; solicitudesSinRespuesta: number; // 5c
};

export async function resumenCliente(empresaId: string): Promise<Resumen> {
  const hoy = hoyISO();
  // El trabajo pendiente del cliente (Prioridad 1.3 del prompt de Patricia): sin saldos, asientos ni bancos, que no se le llevan.
  return conEmpresa(empresaId, async (tx) => {
    const [r] = await tx<{ documentos: number; subidas: number; pendientes_registro: number; tramites: number; solicitudes: number;
      notificaciones: number; por_vencer: number; gestiones_vencidas: number; por_enviar: number; sin_respuesta: number }[]>`
      SELECT (SELECT count(*)::int FROM recepciones WHERE estado IN ('nuevo', 'en_proceso')) AS documentos,
             (SELECT count(*)::int FROM facturas_subidas WHERE estado = 'recibida') AS subidas,
             (SELECT count(*)::int FROM facturas WHERE estado = 'borrador') + (SELECT count(*)::int FROM compras WHERE estado = 'borrador') AS pendientes_registro,
             (SELECT count(*)::int FROM tramites WHERE estado = 'abierto' AND plazo <= ${hoy}::date + 5) AS tramites,
             (SELECT count(*)::int FROM solicitudes WHERE estado IN ('recibida', 'cotizada', 'en_proceso', 'completada')) AS solicitudes,
             (SELECT count(*)::int FROM notificaciones_pago WHERE estado = 'pendiente') AS notificaciones,
             (SELECT count(*)::int FROM notificaciones_pago WHERE estado <> 'pagada' AND fecha_limite <= ${hoy}::date + 3) AS por_vencer,
             (SELECT count(*)::int FROM gestiones WHERE estado <> 'hecha' AND entrega < ${hoy}::date) AS gestiones_vencidas,
             -- Terminado y esperando salir: solicitudes completadas y trámites completados con su documento sin entregar.
             (SELECT count(*)::int FROM solicitudes WHERE estado = 'completada')
               + (SELECT count(*)::int FROM tramites WHERE etapa = 'completado' AND entrega_documento_id IS NOT NULL AND entrega_enviada IS NULL) AS por_enviar,
             (SELECT count(*)::int FROM solicitudes WHERE estado = 'recibida') AS sin_respuesta`;
    return {
      documentosPorProcesar: r.documentos, facturasPorRevisar: r.subidas, pendientesDeRegistrar: r.pendientes_registro, tramitesPorVencer: r.tramites,
      solicitudesAbiertas: r.solicitudes, notificaciones: r.notificaciones, notificacionesPorVencer: r.por_vencer, gestionesVencidas: r.gestiones_vencidas,
      porEnviar: r.por_enviar, solicitudesSinRespuesta: r.sin_respuesta,
    };
  });
}

export type Evento = { fecha: Date; quien: string; texto: string; cliente: string; clienteId: string; enlace: string | null };

type Fila = { tabla: string; registro_id: string | null; accion: string; antes: Record<string, string> | null; despues: Record<string, string> | null; fecha: Date; usuario: string | null };

const pesos = (f: Record<string, string>) => (f.total ? ` por ${f.moneda === "USD" ? "US$" : "RD$"} ${verMonto(f.total)}` : "");

// Convierte un cambio del historial en una frase («emitió la factura B0100000003…»). Lo que no es un hecho importante se omite.
function frase(eid: string, f: Fila): { texto: string; enlace: string | null } | null {
  const a = f.antes ?? {}, d = f.despues ?? {};
  const cambio = (k: string) => f.accion === "update" && JSON.stringify(a[k]) !== JSON.stringify(d[k]);
  const base = `/e/${eid}`;
  switch (f.tabla) {
    case "facturas": {
      const nota = d.tipo_ncf === "B04" || d.tipo_ncf === "E34";
      const que = nota ? "la nota de crédito" : "la factura";
      const enlace = `${base}/facturas/${f.registro_id}`;
      if (f.accion === "insert") return { texto: `creó un borrador de ${nota ? "nota de crédito" : "factura"}`, enlace };
      if (cambio("estado") && d.estado === "emitida") return { texto: `emitió ${que} ${d.ncf ?? ""}${pesos(d)}`, enlace };
      if (cambio("anulada") && String(d.anulada) === "true") return { texto: `anuló ${que} ${d.ncf ?? ""}`, enlace };
      return null;
    }
    case "compras": {
      const enlace = `${base}/compras/${f.registro_id}`;
      if (f.accion === "insert") return { texto: "creó un borrador de compra", enlace };
      if (cambio("estado") && d.estado === "registrada") return { texto: `registró la compra ${d.ncf ?? ""}${pesos(d)}`, enlace };
      if (cambio("anulada") && String(d.anulada) === "true") return { texto: `anuló la compra ${d.ncf ?? ""}`, enlace };
      return null;
    }
    case "cobros":
      if (f.accion === "insert") return { texto: `registró el cobro n.º ${d.numero}`, enlace: `${base}/cobros/${d.numero}` };
      if (cambio("anulado") && String(d.anulado) === "true") return { texto: `anuló el cobro n.º ${d.numero}`, enlace: `${base}/cobros/${d.numero}` };
      return null;
    case "pagos":
      if (f.accion === "insert") return { texto: `registró el pago n.º ${d.numero}`, enlace: `${base}/pagos/${d.numero}` };
      if (cambio("anulado") && String(d.anulado) === "true") return { texto: `anuló el pago n.º ${d.numero}`, enlace: `${base}/pagos/${d.numero}` };
      return null;
    case "asientos": {
      if (d.origen && d.origen !== "manual") return null; // los de documentos ya se cuentan arriba
      const enlace = `${base}/asientos/${f.registro_id}`;
      if (f.accion === "insert") return { texto: `creó un asiento en borrador${d.concepto ? `: ${d.concepto}` : ""}`, enlace };
      if (cambio("estado") && d.estado === "contabilizado") return { texto: `contabilizó el asiento n.º ${d.numero}${d.concepto ? `: ${d.concepto}` : ""}`, enlace };
      return null;
    }
    case "documentos":
      return f.accion === "insert" ? { texto: `adjuntó «${d.nombre}»`, enlace: null } : null;
    case "empresas":
      if (cambio("fecha_bloqueo")) {
        return d.fecha_bloqueo
          ? { texto: `cerró el período hasta el ${verFecha(String(d.fecha_bloqueo).slice(0, 10))}`, enlace: `${base}/cierres` }
          : { texto: "reabrió el período", enlace: `${base}/cierres` };
      }
      return null;
    case "recepciones":
      if (f.accion === "insert") return { texto: `subió «${d.nombre}»`, enlace: `${base}/recepcion` };
      if (cambio("estado") && d.estado === "procesado") return { texto: `procesó «${d.nombre}»`, enlace: `${base}/recepcion?estado=procesado` };
      if (cambio("estado") && d.estado === "descartado") return { texto: `descartó «${d.nombre}»`, enlace: `${base}/recepcion?estado=descartado` };
      return null;
    case "clientes":
      return f.accion === "insert" ? { texto: `agregó al cliente ${d.nombre}`, enlace: `${base}/clientes` } : null;
    case "proveedores":
      return f.accion === "insert" ? { texto: `agregó al proveedor ${d.nombre}`, enlace: `${base}/proveedores` } : null;
  }
  return null;
}

// Actividad reciente de varios clientes, la más nueva primero.
export async function actividad(clientes: { id: string; nombre: string }[], limite = 30, desde?: string): Promise<Evento[]> {
  const listas = await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => {
    const filas = await tx<Fila[]>`
      SELECT h.tabla, h.registro_id, h.accion, h.antes, h.despues, h.fecha, u.nombre AS usuario
        FROM auditoria h LEFT JOIN usuarios u ON u.id = h.usuario_id
       WHERE h.tabla IN ('facturas', 'compras', 'cobros', 'pagos', 'asientos', 'documentos', 'empresas', 'clientes', 'proveedores', 'recepciones')
         AND (h.accion = 'insert' OR (h.accion = 'update' AND (
               h.antes->'estado' IS DISTINCT FROM h.despues->'estado' OR h.antes->'anulada' IS DISTINCT FROM h.despues->'anulada'
               OR h.antes->'anulado' IS DISTINCT FROM h.despues->'anulado' OR h.antes->'fecha_bloqueo' IS DISTINCT FROM h.despues->'fecha_bloqueo')))
         AND (${desde ?? null}::date IS NULL OR h.fecha >= ${desde ?? null}::date)
       ORDER BY h.fecha DESC, h.id DESC LIMIT ${limite * 3}`;
    return filas.flatMap((f) => {
      const x = frase(c.id, f);
      return x ? [{ fecha: f.fecha, quien: f.usuario ?? "El sistema", cliente: c.nombre, clienteId: c.id, ...x }] : [];
    });
  })));
  return listas.flat().sort((a, b) => b.fecha.getTime() - a.fecha.getTime()).slice(0, limite);
}

export function hace(fecha: Date): string {
  const min = Math.round((Date.now() - fecha.getTime()) / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  if (min < 24 * 60) return `hace ${Math.round(min / 60)} h`;
  return fecha.toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo", day: "numeric", month: "short" });
}

// Lo que se muestra donde va el RNC: una empresa que se está creando todavía no lo tiene (6c: provisional hasta que ONAPI apruebe el nombre).
export const textoRnc = (c: { nombre_provisional: boolean; en_constitucion: boolean; rnc: string | null }) =>
  c.nombre_provisional ? "Nombre provisional · en constitución" : c.en_constitucion && !c.rnc ? "Nombre aprobado · RNC en trámite" : (c.rnc ?? "Sin RNC");
