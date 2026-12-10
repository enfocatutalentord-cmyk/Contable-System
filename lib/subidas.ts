import { db } from "./db.ts";
import { MAXIMO_ARCHIVO, MAXIMO_ENVIO, PARTE, TIPO_SUBIDA } from "./limites.ts";

export class ErrorSubida extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function guardarParte(usuarioId: string, id: string, n: number, bytes: Uint8Array): Promise<void> {
  if (!UUID.test(id) || !Number.isInteger(n) || n < 0 || n >= Math.ceil(MAXIMO_ARCHIVO / PARTE)) throw new ErrorSubida("La parte del archivo no es válida.");
  if (!bytes.length || bytes.length > PARTE) throw new ErrorSubida("La parte del archivo no es válida.");
  await db()`DELETE FROM subidas_partes WHERE creado < now() - interval '1 day'`;
  const [{ total }] = await db()<{ total: number }[]>`SELECT COALESCE(sum(octet_length(contenido)), 0)::float8 AS total FROM subidas_partes WHERE usuario_id = ${usuarioId}`;
  if (total + bytes.length > MAXIMO_ENVIO * 3) throw new ErrorSubida("Hay demasiados archivos a medio subir. Intenta más tarde.");
  await db()`INSERT INTO subidas_partes (id, usuario_id, n, contenido) VALUES (${id}, ${usuarioId}, ${n}, ${Buffer.from(bytes)})
             ON CONFLICT (id, usuario_id, n) DO UPDATE SET contenido = EXCLUDED.contenido, creado = now()`;
}

// El archivo armado, solo para quien lo subió. Las partes se borran al leerlo.
export async function armarSubida(usuarioId: string, id: string): Promise<Uint8Array<ArrayBuffer>> {
  if (!UUID.test(id)) throw new ErrorSubida("El archivo no llegó completo. Elígelo otra vez.");
  const partes = await db()<{ n: number; contenido: Buffer }[]>`SELECT n, contenido FROM subidas_partes WHERE id = ${id} AND usuario_id = ${usuarioId} ORDER BY n`;
  if (!partes.length || partes.some((p, i) => p.n !== i)) throw new ErrorSubida("El archivo no llegó completo. Elígelo otra vez.");
  const todo = new Uint8Array(Buffer.concat(partes.map((p) => p.contenido)));
  if (todo.length > MAXIMO_ARCHIVO) throw new ErrorSubida("El archivo pasa de 25 MB.");
  await db()`DELETE FROM subidas_partes WHERE id = ${id} AND usuario_id = ${usuarioId}`;
  return todo;
}

// Cambia en el formulario cada marca por el archivo de verdad. Sin marcas no hace nada. Se llama antes de leer cualquier archivo grande.
export async function traerSubidas(fd: FormData, usuarioId?: string): Promise<void> {
  const claves = [...new Set([...fd.entries()].filter(([, v]) => v instanceof File && v.type === TIPO_SUBIDA).map(([k]) => k))];
  if (!claves.length) return;
  const quien = usuarioId ?? (await (await import("./auth")).usuarioActual())?.id;
  if (!quien) throw new ErrorSubida("Vuelve a entrar para subir el archivo.");
  for (const clave of claves) {
    const valores = fd.getAll(clave);
    fd.delete(clave);
    for (const v of valores) {
      if (v instanceof File && v.type === TIPO_SUBIDA) fd.append(clave, new File([await armarSubida(quien, await v.text())], v.name));
      else fd.append(clave, v);
    }
  }
}
