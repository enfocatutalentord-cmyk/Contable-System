import { randomBytes } from "node:crypto";
import type { Tx } from "./db.ts";
import { huella } from "./documentos.ts";
import { hoyISO } from "./montos.ts";
import { ErrorAula, participantesDe } from "./talleres-aula.ts";

// Encuestas de los talleres (fase 3, entrega 16): una por taller. La letra que más se repite decide el resultado, y las acciones de
// seguimiento de ese resultado quedan en la agenda de quien da seguimiento.

const mal = (m: string) => new ErrorAula(m);
const txt = (v: unknown) => String(v ?? "").trim();
export const LETRAS = ["A", "B", "C", "D", "E"] as const;

export type Pregunta = { texto: string; opciones: Record<string, string> };
export type ResultadoEncuesta = { letra: string; nombre: string; descripcion: string; acciones: string[] };
export type Encuesta = { titulo: string; preguntas: Pregunta[]; resultados: ResultadoEncuesta[] };

export async function encuestaDe(tx: Tx, tallerId: string): Promise<Encuesta | null> {
  const [e] = await tx<Encuesta[]>`SELECT titulo, preguntas, resultados FROM taller_encuestas WHERE taller_id = ${tallerId}`;
  return e ?? null;
}

export function limpiarPregunta(texto: unknown, opciones: Record<string, unknown>): Pregunta {
  const p = { texto: txt(texto).slice(0, 300), opciones: {} as Record<string, string> };
  for (const l of LETRAS) if (txt(opciones[l])) p.opciones[l] = txt(opciones[l]).slice(0, 200);
  if (!p.texto) throw mal("Escribe la pregunta.");
  if (Object.keys(p.opciones).length < 2) throw mal(`La pregunta «${p.texto}» necesita al menos dos opciones.`);
  return p;
}

export function limpiarResultado(letra: unknown, nombre: unknown, descripcion: unknown, acciones: unknown): ResultadoEncuesta {
  const r = {
    letra: txt(letra).toUpperCase(), nombre: txt(nombre).slice(0, 120), descripcion: txt(descripcion).slice(0, 1000),
    acciones: txt(acciones).split(/[;\n]/).map((a) => a.trim().slice(0, 200)).filter(Boolean).slice(0, 10),
  };
  if (!(LETRAS as readonly string[]).includes(r.letra)) throw mal("El resultado va con una letra de la A a la E.");
  if (!r.nombre) throw mal(`Escribe el nombre del resultado ${r.letra}.`);
  return r;
}

export async function guardarEncuesta(tx: Tx, empresaId: string, tallerId: string, e: Encuesta) {
  if (e.preguntas.length > 60) throw mal("La encuesta puede tener hasta 60 preguntas.");
  const titulo = e.titulo.trim().slice(0, 120) || "Encuesta del taller";
  await tx`INSERT INTO taller_encuestas (taller_id, empresa_id, titulo, preguntas, resultados)
           VALUES (${tallerId}, ${empresaId}, ${titulo}, ${tx.json(e.preguntas)}, ${tx.json(e.resultados)})
           ON CONFLICT (taller_id) DO UPDATE SET titulo = EXCLUDED.titulo, preguntas = EXCLUDED.preguntas, resultados = EXCLUDED.resultados`;
}

// La letra que más se repite; si hay empate, la primera en orden.
export function calcularResultado(respuestas: string[]): string {
  const cuenta = new Map<string, number>();
  for (const r of respuestas) cuenta.set(r, (cuenta.get(r) ?? 0) + 1);
  return [...cuenta].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? "";
}

export type Envio = { inscripcion_id: string; respondida_en: string | null; resultado: string | null };

export const enviosDe = (tx: Tx, edicionId: string) => tx<Envio[]>`
  SELECT v.inscripcion_id, to_char(v.respondida_en, 'YYYY-MM-DD') AS respondida_en, v.resultado
    FROM encuesta_envios v JOIN taller_inscripciones i ON i.id = v.inscripcion_id WHERE v.empresa_id = empresa_actual() AND i.edicion_id = ${edicionId}`;

// Un enlace nuevo para una persona (el anterior deja de servir). Quien ya respondió no recibe otro.
export async function enlaceDeEncuesta(tx: Tx, empresaId: string, edicionId: string, inscripcionId: string): Promise<string> {
  const persona = (await participantesDe(tx, edicionId)).find((p) => p.id === inscripcionId);
  if (!persona) throw mal("Esa persona no está en este grupo.");
  const e = persona.taller_id ? await encuestaDe(tx, persona.taller_id) : null;
  if (!e?.preguntas.length) throw mal("Este taller todavía no tiene encuesta: créala en Configuración de talleres.");
  const token = randomBytes(24).toString("base64url");
  const r = await tx`INSERT INTO encuesta_envios (empresa_id, inscripcion_id, token_hash) VALUES (${empresaId}, ${inscripcionId}, ${huella(Buffer.from(token))})
                     ON CONFLICT (inscripcion_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, enviado_en = now() WHERE encuesta_envios.respondida_en IS NULL`;
  if (r.count === 0) throw mal("Esa persona ya respondió.");
  return token;
}

// Lo que ve quien abre el enlace. Sin sesión: `tx` es la conexión dueña y se filtra por el código.
export async function encuestaPublica(tx: Tx, token: string) {
  const [v] = await tx<{ id: string; empresa_id: string; firma_id: string; respondida_en: Date | null; resultado: string | null; nombre: string; taller: string; titulo: string | null; preguntas: Pregunta[] | null; resultados: ResultadoEncuesta[] | null }[]>`
    SELECT v.id, v.empresa_id, emp.firma_id, v.respondida_en, v.resultado, c.nombre, t.nombre AS taller, q.titulo, q.preguntas, q.resultados
      FROM encuesta_envios v
      JOIN taller_inscripciones i ON i.id = v.inscripcion_id JOIN taller_contactos c ON c.id = i.contacto_id
      JOIN talleres t ON t.id = i.taller_id JOIN empresas emp ON emp.id = v.empresa_id
      LEFT JOIN taller_encuestas q ON q.taller_id = t.id
     WHERE v.token_hash = ${huella(Buffer.from(token))}`;
  return v ?? null;
}

export async function responder(tx: Tx, token: string, respuestas: string[]) {
  const v = await encuestaPublica(tx, token);
  if (!v?.preguntas?.length) throw mal("Este enlace ya no sirve.");
  if (v.respondida_en) throw mal("Esta encuesta ya fue respondida.");
  if (respuestas.length !== v.preguntas.length || v.preguntas.some((p, n) => !(respuestas[n] in p.opciones))) throw mal("Responda todas las preguntas.");
  const resultado = calcularResultado(respuestas);
  const r = await tx`UPDATE encuesta_envios SET respondida_en = now(), respuestas = ${tx.json(respuestas)}, resultado = ${resultado} WHERE id = ${v.id} AND respondida_en IS NULL`;
  if (r.count === 0) throw mal("Esta encuesta ya fue respondida.");
  const detalle = v.resultados?.find((x) => x.letra === resultado) ?? null;
  // Las acciones de seguimiento quedan en la agenda de quien se eligió en la configuración; si no, de la primera administradora.
  const [quien] = await tx<{ id: string }[]>`
    SELECT m.usuario_id AS id FROM miembros_firma m
      LEFT JOIN talleres_reglas g ON g.empresa_id = ${v.empresa_id}
     WHERE m.firma_id = ${v.firma_id} AND (m.usuario_id = g.seguimiento_usuario_id OR m.administrador)
     ORDER BY COALESCE(m.usuario_id = g.seguimiento_usuario_id, false) DESC, m.usuario_id LIMIT 1`;
  const hoy = hoyISO();
  for (const accion of detalle?.acciones ?? []) {
    await tx`INSERT INTO tareas (firma_id, empresa_id, titulo, desde, hasta, periodo, responsable_id, tipo, comentario)
             VALUES (${v.firma_id}, ${v.empresa_id}, ${`${accion} · ${v.nombre}`.slice(0, 200)}, ${hoy}, ${hoy}, ${hoy}, ${quien?.id ?? null}, 'asignada',
                     ${`Encuesta de «${v.taller}»: ${detalle!.nombre}`.slice(0, 500)})`;
  }
  return detalle;
}
