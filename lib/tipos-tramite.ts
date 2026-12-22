import { db } from "./db.ts";
import { leerRequisitos, type RequisitoTipo } from "./tipos-solicitud.ts";
import type { PasoPlantilla } from "./tramites-pasos.ts";
import { INSTITUCIONES } from "./tramites.ts";

// Reconstrucción 6a: los tipos de trámite de la firma. Cada uno trae sus pasos (con tiempos, si piden documento y con qué formato), lo que
// se le pide al cliente y el mensaje para pedírselo. La tabla es la de las antiguas plantillas de trámite, siempre filtrada por firma.

export class ErrorTipoTramite extends Error {
  code = "P0001";
}

export type TipoTramite = {
  id: string; nombre: string; institucion: string; dias_estimados: number | null; pasos: PasoPlantilla[];
  requisitos: RequisitoTipo[]; mensaje: string | null; activo: boolean;
  entrega_documento: boolean; // 6b: al final entrega un documento (el definitivo)
  crea_empresa: boolean; // 6c: el trámite crea una empresa nueva
  servicio_id: string | null; // el servicio del catálogo con que se cobra
};

export type DatosTipoTramite = {
  nombre: string; institucion: string; dias: number | null; pasos: PasoPlantilla[]; requisitos: RequisitoTipo[]; mensaje: string | null;
  sinDefinitivo?: boolean; creaEmpresa?: boolean; servicioId?: string | null;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const entre = (v: unknown, minimo: number, maximo: number): number | null => {
  const t = String(v ?? "").trim();
  if (!t) return null;
  const n = Number(t);
  if (!Number.isInteger(n) || n < minimo || n > maximo) throw new ErrorTipoTramite(`Los días van de ${minimo} a ${maximo}, sin decimales.`);
  return n;
};

// Los pasos que manda la pantalla (una fila por paso). Las filas vacías no cuentan.
export function leerPasosDelTipo(json: string): PasoPlantilla[] {
  let filas: unknown;
  try {
    filas = JSON.parse(json || "[]");
  } catch {
    throw new ErrorTipoTramite("No se pudieron leer los pasos: vuelve a cargar la pantalla.");
  }
  if (!Array.isArray(filas)) throw new ErrorTipoTramite("No se pudieron leer los pasos: vuelve a cargar la pantalla.");
  const pasos: PasoPlantilla[] = [];
  for (const f of filas as Record<string, unknown>[]) {
    const texto = String(f?.texto ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
    if (!texto) continue;
    const espera = entre(f.espera, 1, 365);
    const formato = typeof f.formato === "string" && UUID.test(f.formato) ? f.formato : null;
    pasos.push({ texto, dia: entre(f.dia, 0, 365), ...(espera ? { espera } : {}), ...(f.documento === false ? { documento: false } : {}), ...(formato ? { formato } : {}) });
  }
  if (pasos.length > 30) throw new ErrorTipoTramite("Un tipo tiene hasta 30 pasos.");
  return pasos;
}

export function leerTipoTramite(fd: FormData): DatosTipoTramite {
  const t = (c: string) => String(fd.get(c) ?? "").trim();
  const nombre = t("nombre").replace(/\s+/g, " ").slice(0, 120);
  if (nombre.length < 3) throw new ErrorTipoTramite("Escribe el nombre del tipo.");
  const institucion = t("institucion") || "otra";
  if (!(institucion in INSTITUCIONES)) throw new ErrorTipoTramite("Elige la institución.");
  const pasos = leerPasosDelTipo(t("pasos"));
  if (!pasos.length) throw new ErrorTipoTramite("Escribe al menos un paso.");
  return { nombre, institucion, dias: entre(t("dias"), 1, 365), pasos, requisitos: leerRequisitos(t("requisitos")), mensaje: t("mensaje").slice(0, 2000) || null, sinDefinitivo: fd.get("sin_definitivo") === "on", creaEmpresa: fd.get("crea_empresa") === "on",
    servicioId: UUID.test(t("servicio")) ? t("servicio") : null };
}

export const tiposDeTramite = (firmaId: string, quitados = false) => db()<TipoTramite[]>`
  SELECT id, nombre, institucion, dias_estimados, pasos, requisitos, mensaje, activo, entrega_documento, crea_empresa, servicio_id
    FROM plantillas_tramite WHERE firma_id = ${firmaId} AND (${quitados} OR activo) ORDER BY activo DESC, lower(nombre)`;

// Un formato de otra firma no se guarda.
async function formatosPropios(firmaId: string, pasos: PasoPlantilla[]): Promise<PasoPlantilla[]> {
  const pedidos = pasos.flatMap((p) => (p.formato ? [p.formato] : []));
  if (!pedidos.length) return pasos;
  const hay = new Set((await db()<{ id: string }[]>`SELECT id FROM plantillas_documento WHERE firma_id = ${firmaId} AND id IN ${db()(pedidos)}`).map((r) => r.id));
  return pasos.map((p) => (p.formato && !hay.has(p.formato) ? { ...p, formato: null } : p));
}

export async function guardarTipoTramite(firmaId: string, usuarioId: string, id: string | null, d: DatosTipoTramite): Promise<string> {
  const pasos = await formatosPropios(firmaId, d.pasos);
  try {
    if (id) {
      const [r] = await db()<{ id: string }[]>`
        UPDATE plantillas_tramite SET nombre = ${d.nombre}, institucion = ${d.institucion}, dias_estimados = ${d.dias}, pasos = ${db().json(pasos as never)},
               requisitos = ${db().json(d.requisitos as never)}, mensaje = ${d.mensaje}, entrega_documento = ${!d.sinDefinitivo}, crea_empresa = ${!!d.creaEmpresa}, servicio_id = ${d.servicioId ?? null}, actualizado = now()
         WHERE id = ${id} AND firma_id = ${firmaId} RETURNING id`;
      if (!r) throw new ErrorTipoTramite("Ese tipo ya no está.");
      return r.id;
    }
    const [r] = await db()<{ id: string }[]>`
      INSERT INTO plantillas_tramite (firma_id, nombre, institucion, dias_estimados, pasos, requisitos, mensaje, creado_por, entrega_documento, crea_empresa, servicio_id)
      VALUES (${firmaId}, ${d.nombre}, ${d.institucion}, ${d.dias}, ${db().json(pasos as never)}, ${db().json(d.requisitos as never)}, ${d.mensaje}, ${usuarioId}, ${!d.sinDefinitivo}, ${!!d.creaEmpresa}, ${d.servicioId ?? null})
      RETURNING id`;
    return r.id;
  } catch (e) {
    if ((e as { code?: string }).code === "23505") throw new ErrorTipoTramite("Ya hay un tipo con ese nombre (si lo quitaste, devuélvelo desde «Quitados»).");
    throw e;
  }
}

export async function cambiarActivoTipoTramite(firmaId: string, id: string, activo: boolean): Promise<void> {
  await db()`UPDATE plantillas_tramite SET activo = ${activo}, actualizado = now() WHERE id = ${id} AND firma_id = ${firmaId}`;
}

// «Guardar como tipo» desde un trámite: si el nombre ya existe, se ponen al día sus pasos y su tiempo; sus requisitos y mensaje quedan.
export async function tipoDesdeTramite(firmaId: string, usuarioId: string, d: {
  nombre: string; institucion: string; dias: number; pasos: PasoPlantilla[]; requisitos: RequisitoTipo[]; sinDefinitivo?: boolean; creaEmpresa?: boolean;
}): Promise<void> {
  await db()`
    INSERT INTO plantillas_tramite (firma_id, nombre, institucion, dias_estimados, pasos, requisitos, creado_por, entrega_documento, crea_empresa)
    VALUES (${firmaId}, ${d.nombre}, ${d.institucion}, ${d.dias}, ${db().json(d.pasos as never)}, ${db().json(d.requisitos as never)}, ${usuarioId}, ${!d.sinDefinitivo}, ${!!d.creaEmpresa})
    ON CONFLICT (firma_id, nombre) DO UPDATE SET institucion = EXCLUDED.institucion, dias_estimados = EXCLUDED.dias_estimados,
                                                pasos = EXCLUDED.pasos, entrega_documento = EXCLUDED.entrega_documento, crea_empresa = EXCLUDED.crea_empresa, activo = true, actualizado = now()`;
}
