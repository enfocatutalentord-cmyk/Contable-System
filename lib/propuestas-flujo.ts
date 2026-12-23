import { ErrorContable } from "./asientos.ts";
import type { Tx } from "./db";
import { cambiarEstado } from "./propuestas.ts";

// Rediseño, entrega 11: de dónde vino cada propuesta, qué pasó después, y aceptarla o rechazarla con su solicitud. Las solicitudes viven en
// la empresa de cada cliente: se corre en una transacción de varias empresas (conEmpresas), y `en` cambia la empresa activa.

type En = (empresaId: string) => Promise<unknown>;

export type Rastro = {
  origen: "Directa" | "Solicitud" | "Trámite" | "Levantamiento";
  empresaId: string | null; solicitudId: string | null; tramiteId: string | null; formularioId: string | null; abierta: boolean;
  anticipo: { id: string; ncf: string | null } | null;
};

export async function rastroDePropuestas(tx: Tx, en: En, propiaId: string, filas: { id: string; vinculada: string | null }[]): Promise<Map<string, Rastro>> {
  const mapa = new Map<string, Rastro>(filas.map((f) => [f.id, {
    origen: "Directa", empresaId: f.vinculada, solicitudId: null, tramiteId: null, formularioId: null, abierta: false, anticipo: null,
  }]));
  if (!filas.length) return mapa;
  const ids = filas.map((f) => f.id);
  for (const empresa of new Set(filas.map((f) => f.vinculada).filter(Boolean) as string[])) {
    await en(empresa);
    const solicitudes = await tx<{ id: string; propuesta_id: string; origen: string; tramite_id: string | null }[]>`
      SELECT s.id, s.propuesta_id, s.origen, (SELECT t.id FROM tramites t WHERE t.solicitud_id = s.id LIMIT 1) AS tramite_id
        FROM solicitudes s WHERE s.empresa_id = ${empresa} AND s.propuesta_id IN ${tx(ids)}`;
    for (const s of solicitudes) {
      const r = mapa.get(s.propuesta_id)!;
      r.solicitudId = s.id;
      r.tramiteId = s.tramite_id;
      // La solicitud que se abrió al aceptar es lo que pasó después, no de dónde vino.
      if (s.origen === "propuesta") r.abierta = true;
      else r.origen = s.origen === "tramite" ? "Trámite" : "Solicitud";
    }
    const formularios = await tx<{ id: string; servicios: string | null; iguala: string | null }[]>`
      SELECT id, propuesta_servicios_id AS servicios, propuesta_iguala_id AS iguala FROM formularios
       WHERE empresa_id = ${empresa} AND (propuesta_servicios_id IN ${tx(ids)} OR propuesta_iguala_id IN ${tx(ids)})`;
    for (const f of formularios) {
      for (const p of [f.servicios, f.iguala]) {
        const r = p ? mapa.get(p) : undefined;
        if (r) { r.origen = "Levantamiento"; r.formularioId = f.id; }
      }
    }
  }
  await en(propiaId);
  const claves = new Map<string, string>(); // clave del anticipo (propuesta o solicitud) → propuesta
  for (const [p, r] of mapa) { claves.set(p, p); if (r.solicitudId) claves.set(r.solicitudId, p); }
  const anticipos = await tx<{ id: string; ncf: string | null; anticipo_de: string }[]>`
    SELECT id, ncf, anticipo_de FROM facturas WHERE anticipo_de IN ${tx([...claves.keys()])} AND NOT anulada`;
  for (const a of anticipos) mapa.get(claves.get(a.anticipo_de)!)!.anticipo = { id: a.id, ncf: a.ncf };
  return mapa;
}

// Al aceptarla: su solicitud (si tenía) deja de esperar la respuesta; si se pide y no tenía, se abre.
export async function aceptarPropuesta(tx: Tx, en: En, d: { propiaId: string; vinculada: string | null; propuestaId: string; usuarioId: string; abrirSolicitud: boolean }) {
  await en(d.propiaId);
  await cambiarEstado(tx, d.propuestaId, "aceptada");
  if (!d.vinculada) return;
  const [p] = await tx<{ numero: number; servicio_id: string | null; descripcion: string | null }[]>`
    SELECT p.numero, l.servicio_id, l.descripcion FROM propuestas p LEFT JOIN lineas_propuesta l ON l.propuesta_id = p.id
     WHERE p.id = ${d.propuestaId} ORDER BY l.orden LIMIT 1`;
  await en(d.vinculada);
  const ya = await tx`UPDATE solicitudes SET estado = CASE WHEN estado IN ('recibida', 'cotizada') THEN 'en_proceso' ELSE estado END
                       WHERE empresa_id = ${d.vinculada} AND propuesta_id = ${d.propuestaId} RETURNING id`;
  if (ya.length || !d.abrirSolicitud) return;
  const descripcion = p.descripcion ?? `Propuesta n.º ${p.numero}`;
  await tx`
    INSERT INTO solicitudes (empresa_id, origen, servicio_id, servicio, descripcion, estado, propuesta_id, propuesta_numero, cobro, creado_por)
    VALUES (${d.vinculada}, 'propuesta', ${p.servicio_id}, ${descripcion.slice(0, 200)}, ${`Propuesta n.º ${p.numero} aceptada: ${descripcion}`.slice(0, 1000)},
            'en_proceso', ${d.propuestaId}, ${p.numero}, 'aparte', ${d.usuarioId})`;
}

// Al rechazarla queda el motivo y la solicitud pasa a «Descartada por el cliente».
export async function rechazarPropuesta(tx: Tx, en: En, d: { propiaId: string; vinculada: string | null; propuestaId: string; motivo: string }) {
  const motivo = d.motivo.trim().slice(0, 500);
  if (!motivo) throw new ErrorContable("Escribe por qué la rechazó");
  await en(d.propiaId);
  await cambiarEstado(tx, d.propuestaId, "rechazada");
  await tx`UPDATE propuestas SET motivo_rechazo = ${motivo} WHERE id = ${d.propuestaId}`;
  if (!d.vinculada) return;
  await en(d.vinculada);
  await tx`UPDATE solicitudes SET estado = 'descartada', cerrada_motivo = ${motivo}
            WHERE empresa_id = ${d.vinculada} AND propuesta_id = ${d.propuestaId} AND factura_id IS NULL
              AND estado NOT IN ('completada', 'entregada', 'descartada', 'cancelada')`;
}
