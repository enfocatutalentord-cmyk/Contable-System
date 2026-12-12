import { Zip, ZipDeflate, ZipPassThrough } from "fflate";
import { db, conEmpresa } from "./db.ts";

// Ajustes del 11-dic, entrega 7a: todos los datos de la firma en un solo archivo .zip. Se arma al vuelo desde las tablas de la base, así
// que una tabla nueva sale sola. No salen contraseñas, códigos, enlaces secretos ni el certificado de firma electrónica.

const FUERA = new Set(["certificados_ecf", "subidas_partes", "sesiones", "enlaces_acceso", "entradas_pendientes", "codigos_recuperacion", "push_suscripciones"]);
export const columnaSecreta = (c: string) => /(_hash|_secreto|p256dh)$|^auth$|^dos_pasos_ultimo$/.test(c);

type Columna = { tabla: string; columna: string; tipo: string; app: boolean };
type Tabla = { nombre: string; app: boolean; datos: string[]; archivos: string[] };

async function tablasDe(columnaDuena: "empresa_id" | "firma_id"): Promise<Tabla[]> {
  const cols = await db()<Columna[]>`
    SELECT c.table_name AS tabla, c.column_name AS columna, c.data_type AS tipo,
           has_table_privilege('contable_app', format('public.%I', c.table_name), 'SELECT') AS app
      FROM information_schema.columns c JOIN information_schema.tables t USING (table_schema, table_name)
     WHERE c.table_schema = 'public' AND t.table_type = 'BASE TABLE'
       AND EXISTS (SELECT 1 FROM information_schema.columns x WHERE x.table_schema = 'public' AND x.table_name = c.table_name AND x.column_name = ${columnaDuena})
     ORDER BY c.table_name, c.ordinal_position`;
  const tablas = new Map<string, Tabla>();
  for (const c of cols) {
    if (FUERA.has(c.tabla)) continue;
    const t = tablas.get(c.tabla) ?? { nombre: c.tabla, app: c.app, datos: [], archivos: [] };
    tablas.set(c.tabla, t);
    if (columnaSecreta(c.columna)) continue;
    (c.tipo === "bytea" ? t.archivos : t.datos).push(c.columna);
  }
  return [...tablas.values()];
}

function celda(v: unknown): string {
  if (v === null || v === undefined) return "";
  let s = v instanceof Date ? v.toISOString() : typeof v === "object" ? JSON.stringify(v) : String(v);
  // Un texto que empieza como fórmula no debe ejecutarse al abrirlo en Excel.
  if (typeof v === "string" && /^[=+@\t\r]|^-(?!\d)/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}
export const aCsvTodo = (columnas: string[], filas: Record<string, unknown>[]) =>
  "\uFEFF" + [columnas.join(","), ...filas.map((f) => columnas.map((c) => celda(f[c])).join(","))].join("\r\n") + "\r\n";

const limpio = (s: string) => s.replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").trim().slice(0, 80) || "sin nombre";

type Entrada = { ruta: string; datos: Uint8Array; comprimir: boolean };

async function* entradas(firmaId: string): AsyncGenerator<Entrada> {
  const texto = (ruta: string, s: string): Entrada => ({ ruta, datos: new TextEncoder().encode(s), comprimir: true });
  const sql = db();
  const empresas = await sql<{ id: string; nombre: string }[]>`SELECT id, nombre FROM empresas WHERE firma_id = ${firmaId} ORDER BY nombre`;
  yield texto("LEEME.txt", "Datos descargados del sistema de Empire Tax & Legal.\r\n\r\nfirma: lo que es de la firma.\r\nclientes: una carpeta por empresa, con sus datos (.csv, se abren en Excel) y sus archivos.\r\n");
  yield texto("firma/empresas.csv", aCsvTodo(["id", "nombre"], empresas));
  const equipo = await sql<Record<string, unknown>[]>`SELECT u.id, u.nombre, u.email, mf.administrador FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id WHERE mf.firma_id = ${firmaId}`;
  yield texto("firma/personas.csv", aCsvTodo(["id", "nombre", "email", "administrador"], equipo));

  // Una carpeta por dueño: la firma y después cada empresa. La empresa se lee con sus reglas de aislamiento.
  const nombres = new Set<string>();
  const duenos = [{ id: firmaId, carpeta: "firma", empresa: false }, ...empresas.map((e) => {
    let n = limpio(e.nombre);
    if (nombres.has(n.toLowerCase())) n = `${n} ${e.id.slice(0, 6)}`;
    nombres.add(n.toLowerCase());
    return { id: e.id, carpeta: `clientes/${n}`, empresa: true };
  })];
  const deFirma = await tablasDe("firma_id");
  const deEmpresa = await tablasDe("empresa_id");
  for (const d of duenos) {
    const columna = d.empresa ? "empresa_id" : "firma_id";
    for (const t of d.empresa ? deEmpresa : deFirma) {
      const leer = <T,>(fn: (q: typeof sql) => Promise<T>) =>
        d.empresa && t.app ? conEmpresa(d.id, (tx) => fn(tx as unknown as typeof sql)) : fn(sql);
      const clave = t.datos.includes("id") ? "id" : null;
      const filas = await leer((q) => q<Record<string, unknown>[]>`SELECT ${q(t.datos)} FROM ${q(t.nombre)} WHERE ${q(columna)} = ${d.id}`);
      if (!filas.length) continue;
      yield texto(`${d.carpeta}/datos/${t.nombre}.csv`, aCsvTodo(t.datos, [...filas]));
      for (const archivo of t.archivos) {
        // Uno a uno, para no cargar todos los archivos a la vez.
        for (const [i, f] of filas.entries()) {
          const donde = clave ? "id" : columna;
          const valor = clave ? (f.id as string) : d.id;
          const [r] = await leer((q) => q<{ contenido: Buffer | null }[]>`SELECT ${q(archivo)} AS contenido FROM ${q(t.nombre)} WHERE ${q(donde)} = ${valor}`);
          if (!r?.contenido?.length) continue;
          const nombre = typeof f.nombre === "string" ? limpio(f.nombre) : `${archivo}${extension(r.contenido)}`;
          yield { ruta: `${d.carpeta}/archivos/${t.nombre}/${String(clave ? f.id : i).slice(0, 8)}-${archivo === "contenido" ? "" : `${archivo}-`}${nombre}`, datos: new Uint8Array(r.contenido), comprimir: false };
        }
      }
    }
  }
}

function extension(b: Buffer): string {
  const inicio = b.subarray(0, 4).toString("latin1");
  return inicio === "%PDF" ? ".pdf" : inicio.startsWith("\x89PNG") ? ".png" : inicio.startsWith("\xff\xd8") ? ".jpg" : inicio.startsWith("PK") ? ".zip" : "";
}

// El .zip sale por partes a medida que se lee la base.
export function zipDeFirma(firmaId: string): ReadableStream<Uint8Array> {
  const salida: Uint8Array[] = [];
  let fallo: Error | null = null;
  const zip = new Zip((error, parte) => { if (error) fallo = error; else salida.push(parte); });
  const fuente = entradas(firmaId);
  return new ReadableStream({
    async pull(c) {
      while (!salida.length) {
        const { value, done } = await fuente.next();
        if (done) {
          zip.end();
          for (const p of salida.splice(0)) c.enqueue(p);
          return c.close();
        }
        const f = value.comprimir ? new ZipDeflate(value.ruta) : new ZipPassThrough(value.ruta);
        zip.add(f);
        f.push(value.datos, true);
        if (fallo) throw fallo;
      }
      for (const p of salida.splice(0)) c.enqueue(p);
    },
  });
}
