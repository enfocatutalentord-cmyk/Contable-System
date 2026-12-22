import { db } from "./db.ts";

// Ajustes del 11-dic, entrega 6: los avisos de una persona (los anota la base cuando otra le asigna o le escribe algo).
export type Aviso = { id: string; titulo: string; texto: string; enlace: string };

export async function avisosDesde(firmaId: string, usuarioId: string, desde: Date): Promise<Aviso[]> {
  return [...await db()<Aviso[]>`
    SELECT id, titulo, texto, enlace FROM avisos_usuario
     WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId} AND creado > ${desde} ORDER BY creado LIMIT 5`];
}

// Rediseño, entrega 6: los recordatorios que nadie «hace» (la cita que empieza en menos de 30 minutos y lo que vence hoy). Se anotan una sola
// vez por persona (la clave no se repite); de ahí salen en pantalla y al celular como cualquier aviso. La hora es la de República Dominicana.
export async function anotarRecordatorios(firmaId: string | null = null, ahora: Date = new Date()): Promise<void> {
  const sql = db();
  const local = sql`(${ahora}::timestamptz AT TIME ZONE 'America/Santo_Domingo')`;
  await sql`
    INSERT INTO avisos_usuario (firma_id, usuario_id, titulo, texto, enlace, clave)
    SELECT e.firma_id, a.usuario_id, 'Tienes una cita en menos de 30 minutos', left(c.titulo || ' · ' || to_char(c.hora, 'HH12:MI AM') || ' · ' || e.nombre, 200),
           '/firma/' || e.firma_id || '/mi-agenda?dia=' || to_char(c.fecha, 'YYYY-MM-DD'), 'cita:' || c.id || ':' || to_char(c.fecha + c.hora, 'YYYYMMDDHH24MI')
      FROM citas c
      JOIN empresas e ON e.id = c.empresa_id
     CROSS JOIN LATERAL unnest(c.asistentes) AS a(usuario_id)
      JOIN miembros_firma m ON m.firma_id = e.firma_id AND m.usuario_id = a.usuario_id
     WHERE (${firmaId}::uuid IS NULL OR e.firma_id = ${firmaId}::uuid) AND c.estado = 'programada'
       AND c.fecha + c.hora > ${local} AND c.fecha + c.hora <= ${local} + interval '30 minutes'
    ON CONFLICT (usuario_id, clave) WHERE clave IS NOT NULL DO NOTHING`;
  await sql`
    INSERT INTO avisos_usuario (firma_id, usuario_id, titulo, texto, enlace, clave)
    SELECT t.firma_id, t.responsable_id, 'Pendientes para hoy',
           CASE count(*) WHEN 1 THEN 'Hoy vence: ' || left(min(t.titulo), 180) ELSE 'Hoy vencen ' || count(*) || ' pendientes tuyos.' END,
           '/firma/' || t.firma_id || '/mi-agenda', 'hoy:' || t.firma_id || ':' || to_char(${local}, 'YYYY-MM-DD')
      FROM tareas t
     WHERE (${firmaId}::uuid IS NULL OR t.firma_id = ${firmaId}::uuid) AND t.responsable_id IS NOT NULL AND t.tipo <> 'cronograma'
       AND t.estado IN ('pendiente', 'en_proceso') AND NOT t.cancelada AND t.hasta = ${local}::date AND EXTRACT(HOUR FROM ${local}) >= 7
     GROUP BY t.firma_id, t.responsable_id
    ON CONFLICT (usuario_id, clave) WHERE clave IS NOT NULL DO NOTHING`;
}

// Las últimas de una persona, para verlas después de que el aviso se cerró.
export type AvisoGuardado = Aviso & { creado: Date; nuevo: boolean };
export async function ultimosAvisos(firmaId: string, usuarioId: string, cuantos = 60): Promise<AvisoGuardado[]> {
  return [...await db()<AvisoGuardado[]>`
    SELECT id, titulo, texto, enlace, creado, leido_en IS NULL AS nuevo FROM avisos_usuario
     WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId} ORDER BY creado DESC LIMIT ${cuantos}`];
}

export async function avisosSinVer(firmaId: string, usuarioId: string): Promise<number> {
  const [{ n }] = await db()<{ n: number }[]>`SELECT count(*)::int AS n FROM avisos_usuario WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId} AND leido_en IS NULL`;
  return n;
}

export const marcarAvisosVistos = (firmaId: string, usuarioId: string) =>
  db()`UPDATE avisos_usuario SET leido_en = now() WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId} AND leido_en IS NULL`;

// Solo servicios de avisos conocidos: el servidor llama a esa dirección, así que no puede ser cualquiera.
const SERVICIOS = [/^fcm\.googleapis\.com$/, /\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /\.notify\.windows\.com$/];
export function endpointValido(endpoint: string): boolean {
  if (endpoint.length > 1000) return false;
  try {
    const u = new URL(endpoint);
    return u.protocol === "https:" && !u.port && !u.username && SERVICIOS.some((s) => s.test(u.hostname));
  } catch {
    return false;
  }
}

export async function guardarSuscripcion(usuarioId: string, s: { endpoint: string; p256dh: string; auth: string }) {
  const clave = /^[A-Za-z0-9_-]{10,200}={0,2}$/;
  if (!endpointValido(s.endpoint) || !clave.test(s.p256dh) || !clave.test(s.auth)) return false;
  await db()`INSERT INTO push_suscripciones (endpoint, usuario_id, p256dh, auth) VALUES (${s.endpoint}, ${usuarioId}, ${s.p256dh}, ${s.auth})
             ON CONFLICT (endpoint) DO UPDATE SET usuario_id = EXCLUDED.usuario_id, p256dh = EXCLUDED.p256dh, auth = EXCLUDED.auth`;
  return true;
}

export const quitarSuscripcion = (usuarioId: string, endpoint: string) =>
  db()`DELETE FROM push_suscripciones WHERE endpoint = ${endpoint} AND usuario_id = ${usuarioId}`;
