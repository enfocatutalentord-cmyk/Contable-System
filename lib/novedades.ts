import type { Tx } from "./db";
import { esLaborable, laborablesEntre, sumarLaborables } from "./dias-laborables.ts";
import { verFecha } from "./montos.ts";

// Ajustes del 11-dic-2026, entrega 3: un comentario puede traer días extra (laborables). Se mueve la fecha de entrega y, con ella, las
// alertas y el calendario; en un trámite también los pasos que faltan y la espera en curso.

export class ErrorNovedad extends Error {}

export function leerComentario(fd: FormData): { texto: string; dias: number } {
  const texto = String(fd.get("texto") ?? "").trim().replace(/\s+/g, " ");
  if (texto.length < 2) throw new ErrorNovedad("Escribe el comentario.");
  if (texto.length > 800) throw new ErrorNovedad("El comentario es demasiado largo (hasta 800 letras).");
  const d = String(fd.get("dias") ?? "").trim();
  if (d && !/^\d{1,3}$/.test(d)) throw new ErrorNovedad("Los días extra son un número de días laborables.");
  return { texto, dias: Number(d || 0) };
}

export async function correrTramite(tx: Tx, tramiteId: string, dias: number, feriados: Set<string>): Promise<string> {
  const [t] = await tx<{ plazo: string; estado: string; espera: string | null }[]>`
    SELECT to_char(plazo, 'YYYY-MM-DD') AS plazo, estado, to_char(espera_hasta, 'YYYY-MM-DD') AS espera FROM tramites WHERE id = ${tramiteId} FOR UPDATE`;
  if (!t || t.estado !== "abierto") throw new ErrorNovedad("Solo se le suman días a un trámite abierto.");
  const plazo = sumarLaborables(t.plazo, dias, feriados);
  await tx`UPDATE tramites SET plazo = ${plazo}, espera_hasta = ${t.espera ? sumarLaborables(t.espera, dias, feriados) : null} WHERE id = ${tramiteId}`;
  await fechaDeSuSolicitud(tx, tramiteId, plazo);
  for (const p of await tx<{ id: string; vence: string }[]>`
      SELECT id, to_char(vence, 'YYYY-MM-DD') AS vence FROM pendientes_tramite WHERE tramite_id = ${tramiteId} AND NOT hecho AND vence IS NOT NULL`) {
    await tx`UPDATE pendientes_tramite SET vence = ${sumarLaborables(p.vence, dias, feriados)} WHERE id = ${p.id}`;
  }
  return plazo;
}

// Al cambiar la fecha de entrega, los pasos que faltan y la espera en curso se corren los mismos días laborables, hacia adelante o hacia
// atrás, sin quedar antes del inicio del trámite ni, si la entrega se adelanta, después de ella.
export async function moverEntrega(tx: Tx, tramiteId: string, nueva: string, feriados: Set<string>): Promise<void> {
  const [t] = await tx<{ plazo: string; fecha: string; espera: string | null }[]>`
    SELECT to_char(plazo, 'YYYY-MM-DD') AS plazo, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(espera_hasta, 'YYYY-MM-DD') AS espera
      FROM tramites WHERE id = ${tramiteId} FOR UPDATE`;
  if (!t || t.plazo === nueva) return;
  const dias = laborablesEntre(t.plazo, nueva, feriados);
  const mover = (f: string) => {
    if (dias >= 0) return sumarLaborables(f, dias, feriados);
    let r = f;
    for (let quedan = -dias; quedan > 0 && r > t.fecha; ) {
      const d = new Date(`${r}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - 1);
      r = d.toISOString().slice(0, 10);
      if (esLaborable(r, feriados)) quedan -= 1;
    }
    return r < t.fecha ? t.fecha : r > nueva ? nueva : r;
  };
  await tx`UPDATE tramites SET plazo = ${nueva}, espera_hasta = ${t.espera ? mover(t.espera) : null} WHERE id = ${tramiteId}`;
  await fechaDeSuSolicitud(tx, tramiteId, nueva);
  for (const p of await tx<{ id: string; vence: string }[]>`
      SELECT id, to_char(vence, 'YYYY-MM-DD') AS vence FROM pendientes_tramite WHERE tramite_id = ${tramiteId} AND NOT hecho AND vence IS NOT NULL`) {
    await tx`UPDATE pendientes_tramite SET vence = ${mover(p.vence)} WHERE id = ${p.id}`;
  }
}

// La solicitud de la que nació el trámite lleva la misma fecha de entrega, si tenía una y sigue abierta.
const fechaDeSuSolicitud = (tx: Tx, tramiteId: string, fecha: string) => tx`
  UPDATE solicitudes SET fecha_requerida = ${fecha}
   WHERE id = (SELECT solicitud_id FROM tramites WHERE id = ${tramiteId}) AND estado NOT IN ('entregada', 'descartada', 'cancelada') AND fecha_requerida IS NOT NULL`;

// Cambiar la fecha de entrega de una solicitud mueve también la de sus trámites abiertos.
export async function cambiarFecha(tx: Tx, solicitudId: string, fecha: string, feriados: Set<string>): Promise<string | null> {
  const [s] = await tx<{ fecha: string | null; estado: string }[]>`
    SELECT to_char(fecha_requerida, 'YYYY-MM-DD') AS fecha, estado FROM solicitudes WHERE id = ${solicitudId} FOR UPDATE`;
  if (!s || ["entregada", "descartada", "cancelada"].includes(s.estado)) throw new ErrorNovedad("Solo se cambia la fecha de una solicitud abierta.");
  await tx`UPDATE solicitudes SET fecha_requerida = ${fecha} WHERE id = ${solicitudId}`;
  for (const t of await tx<{ id: string }[]>`SELECT id FROM tramites WHERE solicitud_id = ${solicitudId} AND estado = 'abierto' AND fecha <= ${fecha}`) {
    await moverEntrega(tx, t.id, fecha, feriados);
  }
  return s.fecha;
}

// Sin fecha de entrega todavía, los días se cuentan desde hoy.
export async function correrSolicitud(tx: Tx, solicitudId: string, dias: number, feriados: Set<string>, hoy: string): Promise<string> {
  const [s] = await tx<{ fecha: string | null; estado: string }[]>`
    SELECT to_char(fecha_requerida, 'YYYY-MM-DD') AS fecha, estado FROM solicitudes WHERE id = ${solicitudId} FOR UPDATE`;
  if (!s || ["entregada", "descartada", "cancelada"].includes(s.estado)) throw new ErrorNovedad("Solo se le suman días a una solicitud abierta.");
  const fecha = sumarLaborables(s.fecha ?? hoy, dias, feriados);
  await tx`UPDATE solicitudes SET fecha_requerida = ${fecha} WHERE id = ${solicitudId}`;
  return fecha;
}

export const textoConDias = (texto: string, dias: number, fecha: string | null) =>
  dias && fecha ? `${texto} · ${dias} ${dias === 1 ? "día laborable" : "días laborables"} más: entrega el ${verFecha(fecha)}` : texto;

export function leerContacto(fd: FormData): { nombre: string | null; telefono: string | null } {
  const nombre = String(fd.get("contacto_nombre") ?? "").trim().replace(/\s+/g, " ").slice(0, 120) || null;
  const telefono = String(fd.get("contacto_telefono") ?? "").trim().slice(0, 40) || null;
  if (telefono && !/^[\d\s()+-]{7,}$/.test(telefono)) throw new ErrorNovedad("Escribe el teléfono solo con números.");
  return { nombre, telefono };
}

// La persona de contacto del trámite o la solicitud; si no se ha puesto, la principal de la ficha.
export async function contactoDe(tx: Tx, tabla: "tramites" | "solicitudes", id: string): Promise<{ nombre: string | null; telefono: string | null; propio: boolean }> {
  const [c] = await tx<{ nombre: string | null; telefono: string | null }[]>`
    SELECT contacto_nombre AS nombre, contacto_telefono AS telefono FROM ${tx(tabla)} WHERE id = ${id}`;
  if (c?.nombre || c?.telefono) return { ...c, propio: true };
  const [p] = await tx<{ nombre: string; telefono: string | null }[]>`
    SELECT nombre, COALESCE(NULLIF(telefono, ''), whatsapp) AS telefono FROM contactos_empresa ORDER BY (rol = 'principal') DESC LIMIT 1`;
  return { nombre: p?.nombre ?? null, telefono: p?.telefono ?? null, propio: false };
}

export type Comentario = { id: string; fecha: string; texto: string; autor: string | null };
export const comentariosDeSolicitud = (tx: Tx, solicitudId: string) => tx<(Comentario & { creado: Date })[]>`
  SELECT n.id, to_char(n.fecha, 'YYYY-MM-DD') AS fecha, n.texto, u.nombre AS autor, n.creado
    FROM notas_solicitud n LEFT JOIN usuarios u ON u.id = n.creado_por WHERE n.solicitud_id = ${solicitudId} ORDER BY n.creado DESC`;

// Para concluir una solicitud tiene que quedar lo que se le entregó: su documento, una constancia o el definitivo de su trámite.
export async function tieneConstancia(tx: Tx, solicitudId: string): Promise<boolean> {
  const [r] = await tx<{ hay: boolean }[]>`
    SELECT (documento_id IS NOT NULL
            OR EXISTS (SELECT 1 FROM documentos d WHERE d.entidad = 'solicitud' AND d.entidad_id = s.id AND NOT d.eliminado)
            OR EXISTS (SELECT 1 FROM tramites t WHERE t.solicitud_id = s.id AND (t.entrega_documento_id IS NOT NULL OR NOT t.pide_definitivo) AND t.etapa = 'completado')) AS hay
      FROM solicitudes s WHERE s.id = ${solicitudId}`;
  return r?.hay ?? false;
}
