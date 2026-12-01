import { db } from "./db.ts";

// Chat interno del equipo. Desde el rediseño por menú (entrega C, 30-nov-2026) es una sola conversación para todo el equipo: si algo es de un
// cliente, se menciona en el mensaje. Lo escrito antes en conversaciones de un cliente o de un trabajo se conserva y se ve en la misma lista,
// con el nombre del cliente. No salen correos ni WhatsApp: el aviso es el número de mensajes sin leer. Los mensajes no se editan ni se borran.

export class ErrorChat extends Error {}

export const MAX_MENSAJE = 2000;

// El texto del mensaje: se conservan los saltos de línea, sin espacios de más al principio y al final.
export function leerTexto(bruto: string): string {
  const t = bruto.replace(/\r\n/g, "\n").trim();
  if (!t) throw new ErrorChat("Escribe el mensaje.");
  if (t.length > MAX_MENSAJE) throw new ErrorChat(`El mensaje va hasta ${MAX_MENSAJE.toLocaleString("es-DO")} caracteres.`);
  return t;
}

export type Mensaje = { id: string; autor_id: string; autor: string; texto: string; creado: Date; empresa_id: string | null; enlace: string | null };

// «de» lo llevan los avisos del sistema (una asignación, una entrega lista): el cliente del que se habla, que decide quién lo ve, y la
// pantalla a la que lleva.
export async function enviarMensaje(firmaId: string, autorId: string, texto: string, de: { empresaId?: string | null; enlace?: string } = {}): Promise<string> {
  const t = leerTexto(texto);
  const empresaId = de.empresaId ?? null;
  const [{ id }] = await db()<{ id: string }[]>`
    INSERT INTO chat_mensajes (firma_id, hilo, empresa_id, autor_id, texto, enlace)
    VALUES (${firmaId}, ${empresaId ? `c:${empresaId}` : "general"}, ${empresaId}, ${autorId}, ${t}, ${de.enlace ?? null}) RETURNING id`;
  // Quien escribe tiene la conversación a la vista: lo del equipo queda leído hasta aquí.
  await db()`
    INSERT INTO chat_lecturas (usuario_id, firma_id, hilo, leido_hasta) VALUES (${autorId}, ${firmaId}, 'general', clock_timestamp())
    ON CONFLICT (usuario_id, firma_id, hilo) DO UPDATE SET leido_hasta = clock_timestamp()`;
  if (empresaId) {
    await db()`
      INSERT INTO chat_lecturas (usuario_id, firma_id, hilo, leido_hasta) VALUES (${autorId}, ${firmaId}, ${`c:${empresaId}`}, clock_timestamp())
      ON CONFLICT (usuario_id, firma_id, hilo) DO UPDATE SET leido_hasta = clock_timestamp()`;
  }
  return id;
}

// Los últimos mensajes que la persona puede ver, del más viejo al más nuevo: los del equipo y los que antes se escribieron sobre un cliente
// que ella ve.
export const mensajesDelEquipo = (firmaId: string, empresaIds: string[], limite = 200) => db()<Mensaje[]>`
  SELECT * FROM (
    SELECT m.id, m.autor_id, u.nombre AS autor, m.texto, m.creado, m.empresa_id, m.enlace
      FROM chat_mensajes m JOIN usuarios u ON u.id = m.autor_id
     WHERE m.firma_id = ${firmaId} AND (m.empresa_id IS NULL OR m.empresa_id::text = ANY(${empresaIds}::text[]))
     ORDER BY m.creado DESC, m.id LIMIT ${limite}) x
  ORDER BY creado, id`;

// Deja leído hasta este momento todo lo que la persona puede ver.
export async function marcarLeido(firmaId: string, usuarioId: string, empresaIds: string[]): Promise<void> {
  await db()`
    INSERT INTO chat_lecturas (usuario_id, firma_id, hilo, leido_hasta)
    SELECT ${usuarioId}, ${firmaId}, x.hilo, clock_timestamp()
      FROM (SELECT DISTINCT hilo FROM chat_mensajes
             WHERE firma_id = ${firmaId} AND (empresa_id IS NULL OR empresa_id::text = ANY(${empresaIds}::text[]))) x
    ON CONFLICT (usuario_id, firma_id, hilo) DO UPDATE SET leido_hasta = clock_timestamp()`;
}

// Mensajes sin leer de lo que la persona puede ver.
export async function sinLeer(firmaId: string, usuarioId: string, empresaIds: string[]): Promise<number> {
  const [{ n }] = await db()<{ n: number }[]>`
    SELECT count(*)::int AS n
      FROM chat_mensajes m
      LEFT JOIN chat_lecturas l ON l.usuario_id = ${usuarioId} AND l.firma_id = m.firma_id AND l.hilo = m.hilo
     WHERE m.firma_id = ${firmaId} AND m.autor_id <> ${usuarioId}
       AND (m.empresa_id IS NULL OR m.empresa_id::text = ANY(${empresaIds}::text[]))
       AND (l.leido_hasta IS NULL OR m.creado > l.leido_hasta)`;
  return n;
}
