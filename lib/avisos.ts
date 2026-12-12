import { db } from "./db.ts";

// Ajustes del 11-dic, entrega 6: los avisos de una persona (los anota la base cuando otra le asigna o le escribe algo).
export type Aviso = { id: string; titulo: string; texto: string; enlace: string };

export async function avisosDesde(firmaId: string, usuarioId: string, desde: Date): Promise<Aviso[]> {
  return [...await db()<Aviso[]>`
    SELECT id, titulo, texto, enlace FROM avisos_usuario
     WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId} AND creado > ${desde} ORDER BY creado LIMIT 5`];
}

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
