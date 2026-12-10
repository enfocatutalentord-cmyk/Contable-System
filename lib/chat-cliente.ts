import { leerTexto } from "./chat.ts";
import type { Tx } from "./db";

// Reconstrucción 10c: el chat de cada cliente con la firma, aparte del chat del equipo. Todo corre dentro de conEmpresa: la base
// no deja ver la conversación de otro cliente.

export type MensajeCliente = { id: string; autor_id: string; autor: string; de_equipo: boolean; texto: string; creado: Date };

export const mensajesCliente = async (tx: Tx, empresaId: string, limite = 200) => [...await tx<MensajeCliente[]>`
  SELECT * FROM (
    SELECT id, autor_id, autor, de_equipo, texto, creado FROM chat_cliente WHERE empresa_id = ${empresaId} ORDER BY creado DESC LIMIT ${limite}) x
  ORDER BY creado`];

export async function escribirAlChat(tx: Tx, d: { empresaId: string; autorId: string; autor: string; deEquipo: boolean; texto: string }) {
  const texto = leerTexto(d.texto);
  await tx`INSERT INTO chat_cliente (empresa_id, autor_id, autor, de_equipo, texto) VALUES (${d.empresaId}, ${d.autorId}, ${d.autor}, ${d.deEquipo}, ${texto})`;
  await marcarLeidoCliente(tx, d.empresaId, d.autorId);
}

// Solo si hay mensajes: abrir un chat vacío no deja ningún registro en el cliente.
export async function marcarLeidoCliente(tx: Tx, empresaId: string, usuarioId: string) {
  await tx`
    INSERT INTO chat_cliente_lecturas (usuario_id, empresa_id, leido_hasta)
    SELECT ${usuarioId}, ${empresaId}, clock_timestamp() WHERE EXISTS (SELECT 1 FROM chat_cliente WHERE empresa_id = ${empresaId})
    ON CONFLICT (usuario_id, empresa_id) DO UPDATE SET leido_hasta = clock_timestamp()`;
}

// Cuántos mensajes del otro lado no ha visto esta persona.
export async function sinLeerCliente(tx: Tx, empresaId: string, usuarioId: string, deEquipo: boolean): Promise<number> {
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT count(*)::int AS n FROM chat_cliente m
     WHERE m.empresa_id = ${empresaId} AND m.de_equipo <> ${deEquipo}
       AND m.creado > COALESCE((SELECT leido_hasta FROM chat_cliente_lecturas WHERE empresa_id = ${empresaId} AND usuario_id = ${usuarioId}), '-infinity')`;
  return n;
}

// El último mensaje, para la lista del equipo: si es del cliente, está esperando respuesta.
export async function ultimoDelChat(tx: Tx, empresaId: string) {
  const [m] = await tx<{ texto: string; de_equipo: boolean; creado: Date }[]>`
    SELECT texto, de_equipo, creado FROM chat_cliente WHERE empresa_id = ${empresaId} ORDER BY creado DESC LIMIT 1`;
  return m ?? null;
}
