import { PDFDocument } from "pdf-lib";
import { db } from "./db.ts";
import { aPdf } from "./exportar.ts";
import { membreteDe } from "./membrete.ts";
import { unirPdfs } from "./pdf-unir.ts";

// Reconstrucción 10c: la bienvenida del cliente nuevo. La firma escribe qué documentos pide (uno por línea) y cada cliente ve los
// que le tocan según su etapa y su tipo de negocio.

export const PARA = {
  todos: "A todos los clientes nuevos",
  prospecto: "Además, a quien todavía no ha firmado",
  fisica: "Además, a una persona física (negocio propio)",
  juridica: "Además, a una empresa (SRL u otra sociedad)",
} as const;
export type Para = keyof typeof PARA;
export const DIAS_DE_BIENVENIDA = 60;

export const lineas = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean);

export async function listasDe(firmaId: string): Promise<Partial<Record<Para, string>>> {
  const f = await db()<{ para: Para; lista: string }[]>`SELECT para, lista FROM bienvenida_documentos WHERE firma_id = ${firmaId}`;
  return Object.fromEntries(f.map((x) => [x.para, x.lista]));
}

export async function guardarListas(firmaId: string, listas: Partial<Record<Para, string>>) {
  for (const para of Object.keys(PARA) as Para[]) {
    const lista = lineas(listas[para] ?? "").join("\n").slice(0, 3000);
    if (!lista) await db()`DELETE FROM bienvenida_documentos WHERE firma_id = ${firmaId} AND para = ${para}`;
    else await db()`INSERT INTO bienvenida_documentos (firma_id, para, lista) VALUES (${firmaId}, ${para}, ${lista})
                    ON CONFLICT (firma_id, para) DO UPDATE SET lista = EXCLUDED.lista`;
  }
}

// Lo que ve un cliente: nada si ya pasó su etapa de nuevo (60 días desde que empezó).
export async function documentosDeBienvenida(firmaId: string, empresaId: string, hoy: string): Promise<string[]> {
  const [e] = await db()<{ prospecto: boolean; persona: string | null; desde: string }[]>`
    SELECT estado_cliente = 'prospecto' AS prospecto, tipo_persona AS persona,
           to_char(COALESCE(fecha_inicio_contrato, (creada AT TIME ZONE 'America/Santo_Domingo')::date), 'YYYY-MM-DD') AS desde
      FROM empresas WHERE id = ${empresaId} AND firma_id = ${firmaId}`;
  if (!e || (!e.prospecto && (Date.parse(hoy) - Date.parse(e.desde)) / 86400000 > DIAS_DE_BIENVENIDA)) return [];
  const listas = await listasDe(firmaId);
  const tocan: Para[] = ["todos", ...(e.prospecto ? ["prospecto" as const] : []), e.persona === "fisica" ? "fisica" : "juridica"];
  return [...new Set(tocan.flatMap((p) => lineas(listas[p] ?? "")))];
}

// ───── Ajustes del 11-dic, entrega 5: gastos por tipo de negocio, manual y el PDF que se envía ─────

export type TipoNegocio = { id: string; nombre: string; gastos: string };
export class ErrorBienvenida extends Error {}

export const tiposNegocio = (firmaId: string) => db()<TipoNegocio[]>`SELECT id, nombre, gastos FROM tipos_negocio WHERE firma_id = ${firmaId} ORDER BY nombre`;

export async function guardarTipoNegocio(firmaId: string, d: { id: string | null; nombre: string; gastos: string }) {
  const nombre = d.nombre.trim().slice(0, 80);
  const gastos = lineas(d.gastos).join("\n").slice(0, 4000);
  if (nombre.length < 2) throw new ErrorBienvenida("Escribe el nombre del tipo de negocio.");
  const [repetido] = await db()`SELECT 1 FROM tipos_negocio WHERE firma_id = ${firmaId} AND lower(nombre) = lower(${nombre}) AND id IS DISTINCT FROM ${d.id}`;
  if (repetido) throw new ErrorBienvenida("Ya hay un tipo de negocio con ese nombre.");
  if (d.id) await db()`UPDATE tipos_negocio SET nombre = ${nombre}, gastos = ${gastos} WHERE id = ${d.id} AND firma_id = ${firmaId}`;
  else await db()`INSERT INTO tipos_negocio (firma_id, nombre, gastos) VALUES (${firmaId}, ${nombre}, ${gastos})`;
}

export async function ponerTipoNegocio(firmaId: string, empresaId: string, tipoId: string | null) {
  if (tipoId) {
    const [t] = await db()`SELECT 1 FROM tipos_negocio WHERE id = ${tipoId} AND firma_id = ${firmaId}`;
    if (!t) throw new ErrorBienvenida("Ese tipo de negocio no existe.");
  }
  await db()`UPDATE empresas SET tipo_negocio_id = ${tipoId} WHERE id = ${empresaId} AND firma_id = ${firmaId}`;
}

export const manualDe = async (firmaId: string) =>
  (await db()<{ nombre: string; subido_en: Date }[]>`SELECT nombre, subido_en FROM bienvenida_manual WHERE firma_id = ${firmaId}`)[0] ?? null;

// Solo PDF: va pegado detrás de la carta de bienvenida.
export async function guardarManual(firmaId: string, nombre: string, bytes: Uint8Array) {
  if (bytes.length > 4 * 1024 * 1024) throw new ErrorBienvenida("El manual pasa de 4 MB.");
  try {
    await PDFDocument.load(bytes);
  } catch {
    throw new ErrorBienvenida("El manual tiene que ser un PDF que se pueda abrir (sin contraseña).");
  }
  await db()`INSERT INTO bienvenida_manual (firma_id, nombre, contenido) VALUES (${firmaId}, ${nombre.slice(0, 200)}, ${Buffer.from(bytes)})
             ON CONFLICT (firma_id) DO UPDATE SET nombre = EXCLUDED.nombre, contenido = EXCLUDED.contenido, subido_en = now()`;
}

// Lo que lleva la bienvenida de un cliente.
export async function datosBienvenida(empresaId: string) {
  const [e] = await db()<{ nombre: string; rnc: string | null; firma_id: string; propia: string | null; negocio: string | null; gastos: string | null; persona: string | null; prospecto: boolean }[]>`
    SELECT e.nombre, e.rnc, e.firma_id, f.empresa_propia_id AS propia, t.nombre AS negocio, t.gastos, e.tipo_persona AS persona, e.estado_cliente = 'prospecto' AS prospecto
      FROM empresas e JOIN firmas f ON f.id = e.firma_id LEFT JOIN tipos_negocio t ON t.id = e.tipo_negocio_id WHERE e.id = ${empresaId}`;
  if (!e) return null;
  const listas = await listasDe(e.firma_id);
  const tocan: Para[] = ["todos", ...(e.prospecto ? ["prospecto" as const] : []), e.persona === "fisica" ? "fisica" : "juridica"];
  return { ...e, gastos: lineas(e.gastos ?? ""), documentos: [...new Set(tocan.flatMap((p) => lineas(listas[p] ?? "")))] };
}

export async function pdfBienvenida(empresaId: string): Promise<{ nombre: string; datos: Uint8Array } | null> {
  const d = await datosBienvenida(empresaId);
  if (!d) return null;
  const membrete = d.propia
    ? await db().begin(async (tx) => {
        await tx`SELECT set_config('app.empresa_id', ${d.propia}, true)`;
        return membreteDe(tx, d.propia!);
      })
    : undefined;
  const filas: string[][] = [
    ...d.gastos.map((g, i) => [i ? "" : "Gastos y compras que puede hacer para su negocio", g]),
    ...d.documentos.map((x, i) => [i ? "" : "Documentos que necesitamos", x]),
  ];
  const carta = new Uint8Array(await aPdf({
    titulo: "Bienvenida a Empire Tax & Legal", empresa: d.nombre + (d.rnc ? ` · RNC ${d.rnc}` : ""), detalle: d.negocio ? `Tipo de negocio: ${d.negocio}` : "",
    generado: `Preparado el ${new Date().toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" })}`,
    columnas: [{ titulo: "Tema", ancho: 30 }, { titulo: "Detalle", ancho: 70 }], filas: filas.length ? filas : [["", "Todavía no hay listas cargadas."]], membrete,
  }));
  const [m] = await db()<{ contenido: Buffer }[]>`SELECT contenido FROM bienvenida_manual WHERE firma_id = ${d.firma_id}`;
  return { nombre: "bienvenida.pdf", datos: m ? await unirPdfs([carta, new Uint8Array(m.contenido)]) : carta };
}
