// Envío del set de pruebas a la certificación de la DGII (CerteCF), en el orden que pide el portal:
//   1. 31, 32 desde RD$250,000, 41, 43, 44, 45, 46 y 47   2. notas 33 y 34   3. resúmenes de consumo (RFCE)
//   4. facturas de consumo íntegras menores a RD$250,000: esas se cargan a mano en el portal, una vez aceptados los resúmenes.
// Cada grupo se envía cuando el anterior está aceptado por la DGII. Todo va con el certificado de quien lo hace.
import type { Tx } from "./db";
import { consultarResultado, enviarEcf, enviarResumen, ErrorDgii, obtenerToken, type Opciones } from "./ecf-dgii.ts";
import { ErrorContable, bitacora } from "./asientos.ts";
import { abrirCertificado } from "./ecf-emision.ts";
import type { CasoGuardado } from "./ecf-set-db.ts";

export const AMBIENTE_CERTIFICACION = "certecf" as const;
const UMBRAL = 250000;

export type Grupo = { n: 1 | 2 | 3; nombre: string; tipos: string };
export const GRUPOS: Grupo[] = [
  { n: 1, nombre: "Comprobantes", tipos: "31, 32 desde RD$250,000, 41, 43, 44, 45, 46 y 47" },
  { n: 2, nombre: "Notas de débito y crédito", tipos: "33 y 34" },
  { n: 3, nombre: "Resúmenes de consumo", tipos: "32 menores a RD$250,000" },
];
type Basico = Pick<CasoGuardado, "clase" | "tipo" | "monto_total">;
const monto = (c: Basico) => Number(c.monto_total ?? 0);

// Grupo al que pertenece un caso; 4 = factura de consumo íntegra menor a RD$250,000 (se carga en el portal, no aquí).
export function grupoDe(c: Basico): 1 | 2 | 3 | 4 {
  if (c.clase === "rfce") return 3;
  if (c.tipo === "33" || c.tipo === "34") return 2;
  if (c.tipo === "32" && monto(c) < UMBRAL) return 4;
  return 1;
}

const final = (estado: string) => estado === "aceptado";

// El primero de los tres grupos que no está todo aceptado (null si los tres lo están).
export function grupoPendiente(casos: Basico[] & { estado?: string }[]): Grupo | null {
  for (const g of GRUPOS) {
    const del = (casos as (Basico & { estado: string })[]).filter((c) => grupoDe(c) === g.n);
    if (del.some((c) => !final(c.estado))) return g;
  }
  return null;
}

type Fila = CasoGuardado & { xml: string };
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function guardar(tx: Tx, id: string, estado: string, trackId: string | null, mensaje: string | null) {
  await tx`UPDATE ecf_set_pruebas SET estado = ${estado}, track_id = COALESCE(${trackId}, track_id), mensaje = ${mensaje}, actualizado_en = now() WHERE id = ${id}`;
}
const texto = (m: { codigo: number | string; valor: string }[]) => m.map((x) => x.valor).join(" · ") || null;

export type ResumenEnvio = { grupo: number | null; enviados: number; aceptados: number; rechazados: number; enProceso: number; errores: number; aviso: string | null };

async function consultarPendientes(tx: Tx, etapa: number, token: string, o: Opciones, solo?: (c: Fila) => boolean, vueltas = 3) {
  for (let v = 0; v < vueltas; v++) {
    const filas = (await tx<Fila[]>`SELECT * FROM ecf_set_pruebas WHERE etapa = ${etapa} AND estado = 'enviado' AND track_id IS NOT NULL ORDER BY clase, tipo, encf`).filter((c) => !solo || solo(c));
    if (!filas.length) return;
    for (const c of filas) {
      try {
        const r = await consultarResultado(AMBIENTE_CERTIFICACION, token, c.track_id!, o);
        if (r.estado === "aceptado" || r.estado === "aceptado_condicional") await guardar(tx, c.id, "aceptado", null, r.estado === "aceptado_condicional" ? `Aceptado condicional: ${texto(r.mensajes) ?? ""}` : texto(r.mensajes));
        else if (r.estado === "rechazado") await guardar(tx, c.id, "rechazado", null, texto(r.mensajes) ?? "Rechazado por la DGII");
        else await guardar(tx, c.id, "enviado", null, r.estado === "no_encontrado" ? "La DGII todavía no lo encuentra" : "En proceso en la DGII");
      } catch (e) {
        await guardar(tx, c.id, "enviado", null, e instanceof ErrorDgii ? e.message : "No se pudo consultar");
      }
    }
    if (!(await tx`SELECT 1 FROM ecf_set_pruebas WHERE etapa = ${etapa} AND estado = 'enviado' AND track_id IS NOT NULL`).length) return;
    if (v < vueltas - 1) await esperar(o.tiempo ? 0 : 2500);
  }
}

async function tokenDe(tx: Tx, usuarioId: string, o: Opciones) {
  const c = await abrirCertificado(tx, usuarioId);
  return obtenerToken(AMBIENTE_CERTIFICACION, c.cert, o);
}

// Envía el grupo que toca. Rechaza si el anterior no está aceptado.
export async function enviarGrupo(tx: Tx, d: { empresaId: string; usuarioId: string; etapa?: 2 | 4 }, o: Opciones = {}): Promise<ResumenEnvio> {
  const etapa = d.etapa ?? 2;
  const casos = await tx<Fila[]>`SELECT * FROM ecf_set_pruebas WHERE etapa = ${etapa} ORDER BY clase, tipo, encf`;
  if (!casos.length) throw new ErrorContable("Primero carga el Excel del set de pruebas");
  const g = grupoPendiente(casos);
  const vacio = { enviados: 0, aceptados: 0, rechazados: 0, enProceso: 0, errores: 0 };
  if (!g) return { grupo: null, ...vacio, aviso: "Los tres grupos están aceptados. Falta cargar en el portal las facturas de consumo íntegras menores a RD$250,000." };
  const token = (await tokenDe(tx, d.usuarioId, o)).token;
  const aEnviar = casos.filter((c) => grupoDe(c) === g.n && c.estado !== "aceptado" && c.estado !== "enviado");
  for (const c of aEnviar) {
    try {
      if (c.clase === "rfce") {
        const r = await enviarResumen(AMBIENTE_CERTIFICACION, token, c.archivo, c.xml, o);
        if (r.estado === "aceptado" || r.estado === "aceptado_condicional") await guardar(tx, c.id, "aceptado", r.trackId, texto(r.mensajes));
        else if (r.estado === "rechazado") await guardar(tx, c.id, "rechazado", r.trackId, texto(r.mensajes) ?? "Rechazado por la DGII");
        else await guardar(tx, c.id, "enviado", r.trackId, texto(r.mensajes) ?? "En proceso en la DGII");
      } else {
        const trackId = await enviarEcf(AMBIENTE_CERTIFICACION, token, c.archivo, c.xml, o);
        await guardar(tx, c.id, "enviado", trackId, null);
      }
    } catch (e) {
      await guardar(tx, c.id, e instanceof ErrorDgii && e.tipo === "rechazo" ? "rechazado" : "error", null, e instanceof ErrorDgii ? e.message : "No se pudo enviar");
    }
  }
  await consultarPendientes(tx, etapa, token, o, (c) => grupoDe(c) === g.n);
  const despues = (await tx<Fila[]>`SELECT * FROM ecf_set_pruebas WHERE etapa = ${etapa}`).filter((c) => grupoDe(c) === g.n);
  await bitacora(tx, d.empresaId, d.usuarioId, "ecf_set_pruebas_enviado", { etapa, grupo: g.n, enviados: aEnviar.length });
  const cuenta = (e: string) => despues.filter((c) => c.estado === e).length;
  return {
    grupo: g.n, enviados: aEnviar.length, aceptados: cuenta("aceptado"), rechazados: cuenta("rechazado"), enProceso: cuenta("enviado"), errores: cuenta("error"),
    aviso: cuenta("aceptado") === despues.length ? null : "Todavía hay casos sin aceptar: revisa el mensaje de cada uno. Cuando estén todos aceptados se puede enviar el grupo siguiente.",
  };
}

// Vuelve a preguntar a la DGII por lo que quedó en proceso.
export async function consultarSet(tx: Tx, d: { empresaId: string; usuarioId: string; etapa?: 2 | 4 }, o: Opciones = {}): Promise<number> {
  const etapa = d.etapa ?? 2;
  if (!(await tx`SELECT 1 FROM ecf_set_pruebas WHERE etapa = ${etapa} AND estado = 'enviado' AND track_id IS NOT NULL`).length) return 0;
  const token = (await tokenDe(tx, d.usuarioId, o)).token;
  await consultarPendientes(tx, etapa, token, o, undefined, 1);
  const [n] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ecf_set_pruebas WHERE etapa = ${etapa} AND estado = 'enviado'`;
  return n.n;
}
