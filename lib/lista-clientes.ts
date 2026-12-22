import { conEmpresa, db } from "./db.ts";
import { periodoDe, montoEn, type CambioMonto } from "./igualas.ts";

// Rediseño, entrega 9: la lista de clientes separada por tipo (con sus columnas), lo que le falta a cada ficha y el aviso de cliente repetido.

export type Grupo = "fijos" | "facturacion" | "prospectos" | "sin_tipo";
export const GRUPOS_CLIENTE: [Grupo, string][] = [["fijos", "Fijos"], ["facturacion", "Por facturación"], ["prospectos", "Prospectos"], ["sin_tipo", "Sin tipo"]];

export function grupoDe(c: { estado_cliente: string; tipo_cliente: string | null }): Grupo {
  if (c.estado_cliente === "prospecto") return "prospectos";
  if (c.tipo_cliente === "iguala") return "fijos";
  return c.tipo_cliente ? "facturacion" : "sin_tipo";
}

export type EstadoLista = "activos" | "inactivos" | "cero" | "todos";
export const ESTADOS_LISTA: [EstadoLista, string][] = [["activos", "Activos"], ["inactivos", "Inactivos"], ["cero", "En cero"], ["todos", "Todos"]];
export function enEstado(c: { activa: boolean; estado_cliente: string }, estado: EstadoLista): boolean {
  const inactivo = !c.activa || c.estado_cliente === "retirado";
  const cero = c.estado_cliente === "en_cero" || c.estado_cliente === "sin_operaciones";
  return estado === "todos" ? true : estado === "inactivos" ? inactivo : estado === "cero" ? !inactivo && cero : !inactivo && !cero;
}

export type Cobro = { iguala: string | null; saldo: string; facturadoMes: boolean };

// Lo de Empire por cliente: cuánto es su iguala, cuánto debe y si ya se le facturó este mes. La llave es la empresa del cliente.
export async function cobrosPorCliente(propiaId: string, hoy: string): Promise<Map<string, Cobro>> {
  const periodo = periodoDe(hoy);
  return db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${propiaId}, true)`;
    const filas = await tx<{ empresa: string; saldo: string; facturado: boolean }[]>`
      SELECT c.empresa_vinculada_id AS empresa, COALESCE(sum(s.saldo), 0)::text AS saldo,
             COALESCE(bool_or(f.acuerdo_id IS NOT NULL AND f.periodo = ${periodo}), false) AS facturado
        FROM clientes c
        LEFT JOIN facturas f ON f.cliente_id = c.id AND f.empresa_id = c.empresa_id AND f.estado = 'emitida' AND NOT f.anulada AND f.tipo_ncf NOT IN ('B04', 'E34')
        LEFT JOIN saldos_factura s ON s.factura_id = f.id
       WHERE c.empresa_id = ${propiaId} AND c.empresa_vinculada_id IS NOT NULL
       GROUP BY c.empresa_vinculada_id`;
    const acuerdos = await tx<{ empresa: string; monto: string; cambios: CambioMonto[] }[]>`
      SELECT c.empresa_vinculada_id AS empresa, a.monto::text, a.cambios FROM acuerdos_cliente a JOIN clientes c ON c.id = a.cliente_id
       WHERE c.empresa_id = ${propiaId} AND a.activo AND c.empresa_vinculada_id IS NOT NULL ORDER BY a.creado`;
    const igualas = new Map(acuerdos.map((a) => [a.empresa, montoEn(a, periodo)]));
    return new Map(filas.map((f) => [f.empresa, { iguala: igualas.get(f.empresa) ?? null, saldo: f.saldo, facturadoMes: f.facturado }]));
  }) as Promise<Map<string, Cobro>>;
}

export type Trabajo = { ultimoServicio: string | null; ultimaFecha: string | null; solicitudesAbiertas: number };

export async function trabajoDeCliente(empresaId: string): Promise<Trabajo> {
  return conEmpresa(empresaId, async (tx) => {
    const [u] = await tx<{ servicio: string; fecha: string }[]>`
      SELECT COALESCE(NULLIF(servicio, ''), left(descripcion, 80)) AS servicio, to_char(creado AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS fecha
        FROM solicitudes WHERE estado NOT IN ('descartada', 'cancelada') ORDER BY creado DESC LIMIT 1`;
    const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM solicitudes WHERE estado NOT IN ('entregada', 'descartada', 'cancelada')`;
    return { ultimoServicio: u?.servicio ?? null, ultimaFecha: u?.fecha ?? null, solicitudesAbiertas: n };
  });
}

export type ConFaltas = { id: string; faltan: string[] };

// Qué le falta a cada ficha (los tres de «Sin formalizar» primero).
const faltas = (empresaId: string | null, firmaId: string | null) => db()<(Record<string, boolean> & { id: string })[]>`
    SELECT e.id, e.ficha_firmada IS NULL AS "Ficha de registro firmada", e.hoja_firmada IS NULL AS "Hoja de acuerdo firmada", e.contrato_firmado IS NULL AS "Contrato firmado",
           e.tipo_cliente IS NULL AS "Tipo de cliente", e.categoria IS NULL AS "Categoría", e.rnc IS NULL AS "RNC o cédula", e.responsable_id IS NULL AS "Responsable",
           NOT EXISTS (SELECT 1 FROM contactos_empresa x WHERE x.empresa_id = e.id) AS "Contacto"
      FROM empresas e WHERE (e.firma_id = ${firmaId} OR e.id = ${empresaId}) AND NOT e.contabilidad_propia`;
const soloFaltas = ({ id: _, ...f }: Record<string, boolean> & { id: string }) => Object.entries(f).filter(([, falta]) => falta).map(([k]) => k);

export async function fichasIncompletas(firmaId: string): Promise<Map<string, string[]>> {
  return new Map((await faltas(null, firmaId)).map((f) => [f.id, soloFaltas(f)]));
}

export async function faltasDeFicha(empresaId: string): Promise<string[]> {
  const [f] = await faltas(empresaId, null);
  return f ? soloFaltas(f) : [];
}

const simple = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
  .replace(/\b(s\.?r\.?l\.?|s\.?a\.?s?\.?|e\.?i\.?r\.?l\.?)(?=\W|$)/g, "").replace(/[^a-z0-9]/g, "");

// ¿Los dos nombres son casi el mismo? (sin acentos, signos ni el tipo de sociedad; o uno o dos caracteres de diferencia en nombres largos).
export function nombresParecidos(a: string, b: string): boolean {
  const x = simple(a), y = simple(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) < 8 || Math.abs(x.length - y.length) > 2) return false;
  let fila = [...Array(y.length + 1).keys()];
  for (let i = 1; i <= x.length; i++) {
    const sig = [i];
    for (let j = 1; j <= y.length; j++) sig[j] = Math.min(sig[j - 1] + 1, fila[j] + 1, fila[j - 1] + (x[i - 1] === y[j - 1] ? 0 : 1));
    fila = sig;
  }
  return fila[y.length] <= (Math.min(x.length, y.length) < 15 ? 1 : 2); // en nombres cortos dos letras ya son otra empresa
}

export async function clienteParecido(firmaId: string, nombre: string, rnc: string | null): Promise<string | null> {
  const digitos = (rnc ?? "").replace(/\D/g, "");
  const todos = await db()<{ nombre: string; rnc: string | null }[]>`SELECT nombre, rnc FROM empresas WHERE firma_id = ${firmaId}`;
  const hay = todos.find((c) => (digitos && (c.rnc ?? "").replace(/\D/g, "") === digitos) || nombresParecidos(c.nombre, nombre));
  return hay ? `${hay.nombre}${hay.rnc ? ` (${hay.rnc})` : ""}` : null;
}
