import { db } from "./db.ts";
import { MAXIMO_ENVIO } from "./limites.ts";
import { huella, nombreSeguro, TAMANO_MAXIMO, tipoPorContenido } from "./documentos.ts";
import { guardarPlantilla, plantillasDeFirma } from "./plantillas-documento.ts";
import { leerEspacios } from "./plantillas-word.ts";

// Rediseño por menú, entrega H: «Cargar formatos». Cualquier formato de trabajo de la firma guardado como respaldo; los Word con
// espacios {{así}} se pueden usar como plantilla para generar documentos.

// Los tipos de formato son de la firma (tabla tipos_formato): empiezan con una lista sugerida y Patricia agrega, cambia de nombre o esconde.
export type TipoFormato = { id: string; nombre: string; activo: boolean; formatos: number };

export class ErrorFormato extends Error {}

// Los tipos de la firma. Si todavía no tiene (firma nueva), se crean los sugeridos. Con «todos» también salen los escondidos.
export async function tiposDeFormato(firmaId: string, todos = false): Promise<TipoFormato[]> {
  await db()`SELECT crear_tipos_formato(${firmaId})`;
  return db()<TipoFormato[]>`
    SELECT t.id, t.nombre, t.activo, (SELECT count(*)::int FROM formatos_firma x WHERE x.tipo_id = t.id AND x.activo) AS formatos
      FROM tipos_formato t WHERE t.firma_id = ${firmaId} AND (${todos} OR t.activo) ORDER BY t.activo DESC, t.orden, lower(t.nombre)`;
}

const nombreDeTipo = (v: string) => {
  const n = v.trim().replace(/\s+/g, " ");
  if (n.length < 2 || n.length > 60) throw new ErrorFormato("El nombre del tipo lleva de 2 a 60 letras.");
  return n;
};
const choqueDeNombre = (e: unknown) => (e as { code?: string })?.code === "23505" ? new ErrorFormato("Ya hay un tipo con ese nombre.") : e;

export async function agregarTipo(firmaId: string, nombre: string) {
  const n = nombreDeTipo(nombre);
  await tiposDeFormato(firmaId, true);
  try {
    await db()`INSERT INTO tipos_formato (firma_id, nombre, orden) SELECT ${firmaId}, ${n}, coalesce(max(orden), 0) + 1 FROM tipos_formato WHERE firma_id = ${firmaId}`;
  } catch (e) { throw choqueDeNombre(e); }
}

export async function renombrarTipo(firmaId: string, id: string, nombre: string) {
  const n = nombreDeTipo(nombre);
  try {
    const r = await db()`UPDATE tipos_formato SET nombre = ${n} WHERE id = ${id} AND firma_id = ${firmaId}`;
    if (!r.count) throw new ErrorFormato("Ese tipo no existe.");
  } catch (e) { throw choqueDeNombre(e); }
}

// Esconder un tipo no toca a los formatos que ya lo tienen: solo deja de ofrecerse para los nuevos.
export async function cambiarActivoTipo(firmaId: string, id: string, activo: boolean) {
  const r = await db()`UPDATE tipos_formato SET activo = ${activo} WHERE id = ${id} AND firma_id = ${firmaId}`;
  if (!r.count) throw new ErrorFormato("Ese tipo no existe.");
}

// Qué se acepta: documentos de oficina, PDF, imágenes y texto. El tipo se comprueba por el contenido y la terminación del nombre.
const ZIP: Record<string, string> = {
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation", odt: "application/vnd.oasis.opendocument.text",
  ods: "application/vnd.oasis.opendocument.spreadsheet", odp: "application/vnd.oasis.opendocument.presentation",
};
const ANTIGUOS: Record<string, string> = { doc: "application/msword", xls: "application/vnd.ms-excel", ppt: "application/vnd.ms-powerpoint" };
const TEXTO: Record<string, string> = { csv: "text/csv", txt: "text/plain", rtf: "application/rtf" };
export const TERMINACIONES_FORMATO = ["pdf", "jpg", "jpeg", "png", ...Object.keys(ZIP), ...Object.keys(ANTIGUOS), ...Object.keys(TEXTO)];

export function tipoDeFormato(bytes: Uint8Array, nombre: string): string | null {
  const ext = nombre.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "";
  const visto = tipoPorContenido(bytes);
  if (visto) return visto;
  const empieza = (...m: number[]) => m.every((b, i) => bytes[i] === b);
  if (empieza(0x50, 0x4b, 0x03, 0x04)) return ZIP[ext] ?? null;
  if (empieza(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1)) return ANTIGUOS[ext] ?? null;
  // Texto: sin bytes nulos (un programa los tiene).
  return TEXTO[ext] && !bytes.subarray(0, 8192).includes(0) ? TEXTO[ext] : null;
}

export type Formato = {
  id: string; tipo_id: string; tipo_nombre: string; nombre: string; descripcion: string | null; archivo_nombre: string; tipo: string; tamano: number;
  espacios: number; plantilla_id: string | null; activo: boolean; creado: string; por: string | null;
};

// Los formatos de la firma: los guardados o los quitados, por tipo y texto.
export const formatosDeFirma = (firmaId: string, f: { tipoId?: string | null; texto?: string | null; quitados?: boolean } = {}) => db()<Formato[]>`
  SELECT x.id, x.tipo_id, t.nombre AS tipo_nombre, x.nombre, x.descripcion, x.archivo_nombre, x.tipo, x.tamano, x.espacios, p.id AS plantilla_id, x.activo,
         to_char(x.creado AT TIME ZONE 'America/Santo_Domingo', 'DD/MM/YYYY') AS creado, u.nombre AS por
    FROM formatos_firma x
    JOIN tipos_formato t ON t.id = x.tipo_id
    LEFT JOIN usuarios u ON u.id = x.subido_por
    LEFT JOIN plantillas_documento p ON p.id = x.plantilla_id AND p.activa
   WHERE x.firma_id = ${firmaId} AND x.activo = ${!f.quitados}
     AND (${f.tipoId ?? null}::uuid IS NULL OR x.tipo_id = ${f.tipoId ?? null})
     AND (${f.texto ?? null}::text IS NULL OR position(lower(${f.texto ?? ""}) IN lower(x.nombre || ' ' || COALESCE(x.descripcion, '') || ' ' || x.archivo_nombre)) > 0)
   ORDER BY t.activo DESC, t.orden, lower(x.nombre), x.creado DESC`;

export async function formatoArchivo(firmaId: string, id: string): Promise<{ nombre: string; tipo: string; archivo: Uint8Array } | null> {
  const [f] = await db()<{ archivo_nombre: string; tipo: string; archivo: Buffer }[]>`
    SELECT archivo_nombre, tipo, archivo FROM formatos_firma WHERE id = ${id} AND firma_id = ${firmaId}`;
  return f ? { nombre: f.archivo_nombre, tipo: f.tipo, archivo: new Uint8Array(f.archivo) } : null;
}

const sinTerminacion = (n: string) => n.replace(/\.[A-Za-z0-9]+$/, "");

// Guarda uno o varios archivos. Con uno solo se puede ponerle nombre; con varios, cada uno toma el de su archivo.
export async function guardarFormatos(firmaId: string, usuarioId: string, d: {
  tipoId: string; nombre: string | null; descripcion: string | null; archivos: { nombre: string; bytes: Uint8Array }[];
}): Promise<number> {
  const esId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(d.tipoId);
  const [tipo] = esId ? await db()<{ id: string }[]>`SELECT id FROM tipos_formato WHERE id = ${d.tipoId} AND firma_id = ${firmaId} AND activo` : [];
  if (!tipo) throw new ErrorFormato("Elige el tipo del formato.");
  if (!d.archivos.length) throw new ErrorFormato("Elige el archivo.");
  if (d.archivos.length > 10) throw new ErrorFormato("Sube hasta 10 archivos a la vez.");
  if (d.archivos.some((a) => a.bytes.length > TAMANO_MAXIMO)) throw new ErrorFormato("Cada archivo puede pesar hasta 25 MB.");
  if (d.archivos.reduce((s, a) => s + a.bytes.length, 0) > MAXIMO_ENVIO) throw new ErrorFormato("Entre todos pasan de 60 MB: súbelos en varias veces.");
  const listos = d.archivos.map((a) => {
    const tipo = tipoDeFormato(a.bytes, a.nombre);
    if (!tipo) throw new ErrorFormato(`«${a.nombre}» no se puede guardar aquí: sube Word, Excel, PowerPoint, PDF, imágenes o texto.`);
    let espacios = 0;
    if (tipo === ZIP.docx) {
      try { espacios = leerEspacios(a.bytes).length; } catch { espacios = 0; } // un Word que no se puede leer se guarda igual, como respaldo
    }
    const nombre = (d.archivos.length === 1 && d.nombre?.trim() ? d.nombre.trim() : sinTerminacion(a.nombre).trim() || a.nombre).slice(0, 150);
    return { ...a, tipo, espacios, nombre_formato: nombre };
  });
  await db().begin(async (tx) => {
    for (const a of listos) {
      const [repetido] = await tx<{ nombre: string }[]>`SELECT nombre FROM formatos_firma WHERE firma_id = ${firmaId} AND sha256 = ${huella(a.bytes)} AND activo`;
      if (repetido) throw new ErrorFormato(`«${a.nombre}» ya está guardado como «${repetido.nombre}».`);
      await tx`INSERT INTO formatos_firma (firma_id, tipo_id, nombre, descripcion, archivo_nombre, tipo, tamano, sha256, archivo, espacios, subido_por)
               VALUES (${firmaId}, ${tipo.id}, ${a.nombre_formato}, ${d.descripcion?.trim().slice(0, 500) || null}, ${nombreSeguro(a.nombre)}, ${a.tipo},
                       ${a.bytes.length}, ${huella(a.bytes)}, ${Buffer.from(a.bytes)}, ${a.espacios}, ${usuarioId})`;
    }
  });
  return listos.length;
}

// Quitar solo lo esconde; devolverlo lo vuelve a la lista (salvo que ya esté otra vez el mismo archivo).
export async function quitarFormato(firmaId: string, usuarioId: string, id: string) {
  const r = await db()`UPDATE formatos_firma SET activo = false, quitado_por = ${usuarioId}, quitado_en = now() WHERE id = ${id} AND firma_id = ${firmaId} AND activo`;
  if (!r.count) throw new ErrorFormato("Ese formato ya no está.");
}

export async function devolverFormato(firmaId: string, id: string) {
  const [f] = await db()<{ sha256: string }[]>`SELECT sha256 FROM formatos_firma WHERE id = ${id} AND firma_id = ${firmaId} AND NOT activo`;
  if (!f) throw new ErrorFormato("Ese formato no está entre los quitados.");
  const [otro] = await db()<{ nombre: string }[]>`SELECT nombre FROM formatos_firma WHERE firma_id = ${firmaId} AND sha256 = ${f.sha256} AND activo`;
  if (otro) throw new ErrorFormato(`Ese archivo ya está guardado como «${otro.nombre}».`);
  await db()`UPDATE formatos_firma SET activo = true, quitado_por = NULL, quitado_en = NULL WHERE id = ${id} AND firma_id = ${firmaId}`;
}

// Un Word guardado con espacios pasa a ser plantilla para generar documentos (con su código y su carpeta del expediente).
export async function formatoComoPlantilla(firmaId: string, usuarioId: string, id: string, d: { codigo: string; carpeta: string }): Promise<{ campos: string[] }> {
  const codigo = d.codigo.trim().toUpperCase();
  if (!/^[A-Z]{2,3}$/.test(codigo)) throw new ErrorFormato("El código son dos o tres letras (por ejemplo, CA para cartas).");
  if (!/^0[1-6]$/.test(d.carpeta)) throw new ErrorFormato("Elige la carpeta del expediente.");
  const [f] = await db()<{ nombre: string; descripcion: string | null; archivo_nombre: string; archivo: Buffer; espacios: number; plantilla_id: string | null; tipo_id: string }[]>`
    SELECT x.tipo_id, x.nombre, x.descripcion, x.archivo_nombre, x.archivo, x.espacios, p.id AS plantilla_id FROM formatos_firma x
      LEFT JOIN plantillas_documento p ON p.id = x.plantilla_id AND p.activa WHERE x.id = ${id} AND x.firma_id = ${firmaId} AND x.activo`;
  if (!f) throw new ErrorFormato("Ese formato ya no está.");
  if (f.plantilla_id) throw new ErrorFormato("Ese formato ya es una plantilla.");
  if (!f.espacios) throw new ErrorFormato("El documento no tiene espacios para llenar. Escríbelos entre llaves dobles, por ejemplo {{nombre_empresa}}, y súbelo de nuevo.");
  const nombre = (f.nombre.length >= 3 ? f.nombre : `Formato ${f.nombre}`).slice(0, 120);
  const r = await guardarPlantilla(firmaId, usuarioId, {
    nombre, codigo, carpeta: d.carpeta, descripcion: f.descripcion, archivo: { nombre: f.archivo_nombre, bytes: new Uint8Array(f.archivo) },
  });
  await db()`UPDATE plantillas_documento SET tipo_id = ${f.tipo_id} WHERE id = ${r.id}`;
  await db()`UPDATE formatos_firma SET plantilla_id = ${r.id} WHERE id = ${id} AND firma_id = ${firmaId}`;
  return { campos: r.campos };
}

// Lo que necesita un selector de formato (plantilla de Word): cada uno con su tipo, y solo los tipos que tienen alguno, para poder filtrar.
export type OpcionFormato = { id: string; nombre: string; tipoId: string | null };
export async function formatosParaElegir(firmaId: string): Promise<{ formatos: OpcionFormato[]; tipos: { id: string; nombre: string }[] }> {
  const plantillas = await plantillasDeFirma(firmaId);
  const usados = new Set(plantillas.map((p) => p.tipo_id).filter((x): x is string => !!x));
  const tipos = usados.size ? (await tiposDeFormato(firmaId, true)).filter((t) => usados.has(t.id)).map((t) => ({ id: t.id, nombre: t.nombre })) : [];
  return { formatos: plantillas.map((p) => ({ id: p.id, nombre: p.nombre, tipoId: p.tipo_id })), tipos };
}
