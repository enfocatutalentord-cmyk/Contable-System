import webpush from "web-push";
import { db } from "@/lib/db";

// El envío al celular. Sin las claves VAPID_PUBLICA y VAPID_PRIVADA no hace nada. Cada aviso se toma una sola vez.
export const clavePublica = () => process.env.VAPID_PUBLICA ?? "";

export async function enviarAvisosPendientes(): Promise<number> {
  const privada = process.env.VAPID_PRIVADA;
  if (!clavePublica() || !privada) return 0;
  const avisos = await db()<{ usuario_id: string; titulo: string; texto: string; enlace: string }[]>`
    UPDATE avisos_usuario SET push_en = now() WHERE push_en IS NULL AND creado > now() - interval '1 day'
    RETURNING usuario_id, titulo, texto, enlace`;
  if (!avisos.length) return 0;
  const subs = await db()<{ endpoint: string; usuario_id: string; p256dh: string; auth: string }[]>`
    SELECT endpoint, usuario_id, p256dh, auth FROM push_suscripciones WHERE usuario_id = ANY(${avisos.map((a) => a.usuario_id)}::uuid[])`;
  const opciones = { vapidDetails: { subject: "https://contable-system.vercel.app", publicKey: clavePublica(), privateKey: privada }, TTL: 86400, timeout: 8000 };
  let enviados = 0;
  await Promise.all(avisos.flatMap((a) => subs.filter((s) => s.usuario_id === a.usuario_id).map(async (s) => {
    try {
      await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        JSON.stringify({ titulo: a.titulo, texto: a.texto, enlace: a.enlace }), opciones);
      enviados++;
    } catch (e) {
      const codigo = (e as { statusCode?: number }).statusCode;
      if (codigo === 404 || codigo === 410) await db()`DELETE FROM push_suscripciones WHERE endpoint = ${s.endpoint}`;
      else console.error("No salió un aviso al celular", codigo ?? e);
    }
  })));
  return enviados;
}
