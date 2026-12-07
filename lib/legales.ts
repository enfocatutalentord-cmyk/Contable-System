import type { Tx } from "./db";
import { ErrorExpediente, guardarArchivos, type Archivo } from "./expediente.ts";

// «Documentos del cliente» (reconstrucción, entrega 2a): el único lugar de lo legal de la empresa y del cliente. Son los archivos de la
// carpeta 01 del expediente, cada uno con su nombre y qué es; lo que ya estaba ahí aparece solo, «sin clasificar».

export const CARPETA_LEGAL = "01";
export const CLASES_LEGALES: Record<string, string> = {
  estatutos: "Estatutos sociales", registro: "Registro mercantil", acta: "Acta de asamblea", nomina_socios: "Nómina de socios",
  cedula: "Cédula de socio o representante", rnc: "RNC y certificaciones de la DGII", onapi: "Nombre comercial (ONAPI)",
  poder: "Poder o representación", otro: "Otro documento legal",
};

export type DocumentoLegal = {
  id: string; nombre: string; descripcion: string | null; clase_legal: string | null; tipo: string; tamano: number; fecha: string; quien: string | null;
};

export const documentosLegales = (tx: Tx, empresaId: string, retirados = false) => tx<DocumentoLegal[]>`
  SELECT d.id, d.nombre, d.descripcion, d.clase_legal, d.tipo, d.tamano, to_char(d.subido_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha, u.nombre AS quien
    FROM documentos d LEFT JOIN usuarios u ON u.id = d.subido_por
   WHERE d.empresa_id = ${empresaId} AND d.entidad = 'expediente' AND d.carpeta = ${CARPETA_LEGAL} AND d.eliminado = ${retirados}
   ORDER BY COALESCE(d.descripcion, d.nombre), d.subido_en`;

const limpio = (t: string) => t.trim().replace(/\s+/g, " ").slice(0, 300) || null;
const clase = (c: string) => {
  if (!(c in CLASES_LEGALES)) throw new ErrorExpediente("Elige qué documento es.");
  return c;
};

// Sin límite de documentos. Con uno solo, queda con el nombre escrito; con varios a la vez, cada uno con el de su archivo.
export async function subirLegales(tx: Tx, d: { empresaId: string; usuarioId: string; archivos: Archivo[]; clase: string; nombre: string }): Promise<number> {
  const c = clase(d.clase);
  if (d.archivos.length === 0) throw new ErrorExpediente("Elige al menos un archivo.");
  const ids = await guardarArchivos(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, archivos: d.archivos, carpeta: CARPETA_LEGAL, anio: null,
    descripcion: d.archivos.length === 1 ? limpio(d.nombre) : null,
  });
  await tx`UPDATE documentos SET clase_legal = ${c} WHERE id = ANY (${ids}) AND empresa_id = ${d.empresaId}`;
  return ids.length;
}

export async function clasificarLegal(tx: Tx, d: { empresaId: string; documentoId: string; clase: string; nombre: string }) {
  const r = await tx`UPDATE documentos SET clase_legal = ${clase(d.clase)}, descripcion = ${limpio(d.nombre)}
                      WHERE id = ${d.documentoId} AND empresa_id = ${d.empresaId} AND entidad = 'expediente' AND carpeta = ${CARPETA_LEGAL} AND NOT eliminado`;
  if (!r.count) throw new ErrorExpediente("Ese documento ya no está.");
}
