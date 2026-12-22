import { createHash } from "node:crypto";
import { TIPOS_GESTION } from "./bitacora.ts";
import { db, type Tx } from "./db.ts";
import { manualesDe } from "./declaraciones.ts";
import { periodoDe } from "./formatos-dgii.ts";
import { nombrePeriodo } from "./igualas.ts";
import { calcularIr17 } from "./ir17.ts";
import { calcularIt1 } from "./it1.ts";
import { estadoDelMes, finDeMes, vencimientos } from "./impuestos-mes.ts";
import { deCentavos, verFecha, verMonto } from "./montos.ts";
import type { Tabla } from "./exportar.ts";

// Bloque 4, entrega 4b: el reporte mensual al cliente (Documento maestro, sección 8), armado con lo que ya está registrado.
// Al aprobarlo se guarda tal cual (`datos`); si después cambia algo del mes, la huella avisa.

export type Monto = { cantidad: number; subtotal: string; itbis: string; total: string };
export type DatosReporte = {
  periodo: string; mes: string; empresa: string;
  servicios: { fecha: string; tipo: string; descripcion: string; estado: string }[];
  ventas: Monto; notas: Monto; compras: Monto;
  itbis: { fuente: "presentado" | "calculado"; cobrado: string; deducible: string; aPagar: string; saldoFavor: string; vence: string } | null;
  retenciones: { itbis: string; isr: string; venceItbis: string; venceIsr: string } | null;
  declaraciones: { nombre: string; estado: string; monto: string | null; vence: string }[];
  notificaciones: { tipo: string; concepto: string; monto: string; fechaLimite: string; estado: string }[];
  pendientes: string[];
  cuenta: { saldo: string; facturas: { ncf: string; fecha: string; total: string; saldo: string; detalle: string }[] } | null;
  // Reconstrucción 5c. Van al final y son opcionales: los reportes aprobados antes no las tienen.
  solicitudes?: { fecha: string; que: string; estado: string }[];
  tramites?: { nombre: string; paso: string; estado: string }[];
  documentos?: { fecha: string; nombre: string }[];
  // Rediseño, entrega 8: las actividades agrupadas, solo las que van al cliente. Los reportes generados antes no las tienen.
  actividades?: Actividad[];
};

export type GrupoActividad = "tareas" | "solicitudes" | "tramites" | "envios" | "citas" | "otras";
export const GRUPOS_ACTIVIDAD: Record<GrupoActividad, string> = {
  tareas: "Tareas fijas del mes", solicitudes: "Solicitudes", tramites: "Trámites", envios: "Documentos enviados", citas: "Citas", otras: "Otras gestiones",
};
export type Actividad = { clave: string; grupo: GrupoActividad; fecha: string; que: string; quien: string | null };
// `interna`: comentarios del equipo, que no van al cliente salvo que se marquen.
export type ActividadCompleta = Actividad & { interna: boolean };

const INTERNAS = ["nota_tramite", "nota_solicitud", "descuento", "firma_rechazo"];
const GRUPO_DE: Record<string, GrupoActividad> = {
  solicitud: "solicitudes", solicitud_entrega: "solicitudes", nota_solicitud: "solicitudes", tramite: "tramites", tramite_cierre: "tramites",
  nota_tramite: "tramites", paso_tramite: "tramites", mensaje: "envios", correo: "envios", firma: "envios", firma_rechazo: "envios",
};

// Todo lo que se le hizo al cliente en el mes, de la bitácora y de sus citas realizadas. Corre en conEmpresa.
export async function actividadesDelMes(tx: Tx, periodo: string): Promise<ActividadCompleta[]> {
  const p = periodoDe(periodo);
  if (!p) return [];
  const desde = p.inicio, hasta = finDeMes(periodo);
  const gestiones = await tx<{ id: string; fecha: string; origen: string; que: string; quien: string | null }[]>`
    SELECT g.id, to_char(g.fecha, 'YYYY-MM-DD') AS fecha, g.origen, g.descripcion AS que, u.nombre AS quien
      FROM gestiones g LEFT JOIN usuarios u ON u.id = g.responsable_id
     WHERE g.fecha BETWEEN ${desde} AND ${hasta} AND g.descripcion !~ '^(WhatsApp|Correo): Reporte mensual' ORDER BY g.fecha, g.creado`; // mandar el reporte no es una actividad del reporte
  const citas = await tx<{ id: string; fecha: string; que: string; quien: string | null }[]>`
    SELECT c.id, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.titulo AS que,
           (SELECT string_agg(u.nombre, ', ') FROM usuarios u WHERE u.id = ANY (c.asistentes)) AS quien
      FROM citas c WHERE c.estado = 'realizada' AND c.fecha BETWEEN ${desde}::date AND ${hasta}::date ORDER BY c.fecha, c.hora`;
  return [
    ...gestiones.map((g): ActividadCompleta => {
      const fija = g.que.startsWith("Tarea del cronograma: ");
      return { clave: `g${g.id}`, grupo: fija ? "tareas" : GRUPO_DE[g.origen] ?? "otras", fecha: g.fecha,
        que: fija ? g.que.slice("Tarea del cronograma: ".length) : g.que, quien: g.quien, interna: INTERNAS.includes(g.origen) };
    }),
    ...citas.map((c): ActividadCompleta => ({ clave: `c${c.id}`, grupo: "citas", fecha: c.fecha, que: c.que, quien: c.quien, interna: false })),
  ];
}

// Las actividades de varios meses (trimestre, semestre, año), con lo que se eligió en cada mes. Corre en conEmpresa.
export async function actividadesEntre(tx: Tx, desde: string, hasta: string): Promise<ActividadCompleta[]> {
  const lista: ActividadCompleta[] = [];
  let mes = desde.slice(0, 7);
  for (let i = 0; i < 36 && mes <= hasta.slice(0, 7); i++) {
    const periodo = mes.replace("-", "");
    const [r] = await tx<{ excluidas: string[] | null }[]>`SELECT excluidas FROM reportes_mensuales WHERE periodo = ${periodo}`;
    lista.push(...(await actividadesDelMes(tx, periodo)).filter((a) => a.fecha >= desde && a.fecha <= hasta && vaEnElReporte(a, r?.excluidas ?? null)));
    const [a, m] = mes.split("-").map(Number);
    mes = new Date(Date.UTC(a, m, 1)).toISOString().slice(0, 7);
  }
  return lista;
}

export function tablaActividades(lista: Actividad[], base: { empresa: string; generado: string }, d: { cliente: string; desde: string; hasta: string }): Tabla {
  const filas: (string | number)[][] = [];
  const negritas: number[] = [];
  for (const [grupo, titulo] of Object.entries(GRUPOS_ACTIVIDAD)) {
    const de = lista.filter((a) => a.grupo === grupo);
    if (!de.length) continue;
    negritas.push(filas.length);
    filas.push([`${titulo} (${de.length})`, ""]);
    for (const a of de) filas.push([`${verFecha(a.fecha)}${a.quien ? ` · ${a.quien}` : ""}`, a.que]);
  }
  if (!filas.length) filas.push(["Sin actividades en esas fechas", ""]);
  return {
    ...base, titulo: "Reporte de actividades", detalle: `${d.cliente} · del ${verFecha(d.desde)} al ${verFecha(d.hasta)}`, negritas,
    columnas: [{ titulo: "Fecha", ancho: 30 }, { titulo: "Qué se hizo", ancho: 80 }], filas,
  };
}

// Sin una selección guardada van todas menos las internas.
export const vaEnElReporte = (a: ActividadCompleta, excluidas: string[] | null) => (excluidas ? !excluidas.includes(a.clave) : !a.interna);

// Qué lleva el PDF que recibe el cliente (P2e.2): cada sección se marca o se quita; «factura» pone aparte la factura del mes de la firma.
export const SECCIONES_REPORTE: Record<string, string> = {
  servicios: "Actividades del mes", solicitudes: "Solicitudes atendidas", tramites: "Trámites y en qué paso van", documentos: "Documentos preparados", facturas: "Facturas del mes (ventas, notas y compras)", itbis: "ITBIS", retenciones: "Retenciones e ISR",
  declaraciones: "Declaraciones y notificaciones", pendientes: "Pendientes del cliente", cuenta: "Su cuenta con la firma", factura: "La factura del mes de la firma",
};
export const INCLUIR_TODO = Object.keys(SECCIONES_REPORTE);
export function leerIncluir(fd: FormData): string[] {
  const marcadas = fd.getAll("incluir").map(String).filter((k) => k in SECCIONES_REPORTE);
  return INCLUIR_TODO.filter((k) => marcadas.includes(k));
}

// Rediseño, entrega 8: ya no hay cadena de revisión. «revisado» es de reportes viejos y cuenta como no generado.
export const ESTADOS_REPORTE: Record<string, string> = { borrador: "No generado", revisado: "No generado", aprobado: "Listo", enviado: "Enviado" };
const ESTADO_DECLARACION: Record<string, string> = { presentada: "Presentada", en_cero: "Presentada en cero", pendiente: "Pendiente", vencida: "Vencida sin presentar" };
const ESTADO_NOTIFICACION: Record<string, string> = { pendiente: "Por enviar", enviada: "Enviada, sin pagar", pagada: "Pagada" };

export const huellaReporte = (d: DatosReporte) => createHash("sha256").update(JSON.stringify(d)).digest("hex");

// Para saber si cambió algo después de aprobar, lo de hoy se compara solo en las partes que tenía lo aprobado.
export function comoLoAprobado(hoy: DatosReporte, aprobado: DatosReporte | null): DatosReporte {
  const d = { ...hoy };
  for (const k of ["solicitudes", "tramites", "documentos", "actividades"] as const) if (aprobado && aprobado[k] === undefined) delete d[k];
  return d;
}

// Lo demás que se le hizo en el mes (5c). Se mira como estaba al cierre del mes, para que lo que avance después no cambie lo aprobado.
const INSTITUCION: Record<string, string> = { dgii: "DGII", tss: "TSS", camara: "Cámara de Comercio", onapi: "ONAPI" };

async function hechoEnElMes(tx: Tx, desde: string, hasta: string) {
  const solicitudes = [...await tx<{ fecha: string; que: string; estado: string }[]>`
    SELECT to_char(cuando, 'YYYY-MM-DD') AS fecha, que, CASE WHEN entregada THEN 'Entregada' ELSE 'Lista, por entregarle' END AS estado
      FROM (SELECT (COALESCE(completada_en, entregada_en) AT TIME ZONE 'America/Santo_Domingo')::date AS cuando,
                   COALESCE(NULLIF(servicio, ''), left(descripcion, 120)) AS que,
                   COALESCE((entregada_en AT TIME ZONE 'America/Santo_Domingo')::date <= ${hasta}::date, false) AS entregada, creado
              FROM solicitudes WHERE estado IN ('completada', 'entregada')) s
     WHERE cuando BETWEEN ${desde}::date AND ${hasta}::date ORDER BY cuando, creado`];
  const tramites = (await tx<{ nombre: string; institucion: string; cerrado: boolean; pasos: number; hechos: number; sigue: string | null }[]>`
    SELECT t.tipo AS nombre, t.institucion, COALESCE((t.cerrado_en AT TIME ZONE 'America/Santo_Domingo')::date <= ${hasta}::date, false) AS cerrado,
           count(p.id)::int AS pasos,
           count(p.id) FILTER (WHERE (p.hecho_en AT TIME ZONE 'America/Santo_Domingo')::date <= ${hasta}::date)::int AS hechos,
           (array_agg(p.texto ORDER BY p.orden) FILTER (WHERE p.id IS NOT NULL
              AND (p.hecho_en IS NULL OR (p.hecho_en AT TIME ZONE 'America/Santo_Domingo')::date > ${hasta}::date)))[1] AS sigue
      FROM tramites t LEFT JOIN pendientes_tramite p ON p.tramite_id = t.id
     WHERE t.fecha <= ${hasta}::date AND (t.cerrado_en IS NULL OR (t.cerrado_en AT TIME ZONE 'America/Santo_Domingo')::date >= ${desde}::date)
     GROUP BY t.id ORDER BY t.fecha, t.creado`)
    .map((t) => ({ ...t, ante: INSTITUCION[t.institucion] }))
    .map((t) => ({
      // La institución se agrega solo si el nombre del trámite no la dice ya.
      nombre: t.ante && !t.nombre.includes(t.ante) ? `${t.nombre} · ${t.ante}` : t.nombre,
      paso: !t.pasos ? "" : `${t.hechos} de ${t.pasos} pasos hechos${!t.cerrado && t.sigue ? ` · sigue: ${t.sigue}` : ""}`,
      estado: t.cerrado ? "Terminado" : "En curso",
    }));
  // Cartas y formatos generados, y lo entregado desde solicitudes, trámites y firmas. Un mismo archivo sale una sola vez.
  const documentos = [...await tx<{ fecha: string; nombre: string }[]>`
    SELECT to_char(min(cuando), 'YYYY-MM-DD') AS fecha, (array_agg(nombre ORDER BY orden))[1] AS nombre
      FROM (
        SELECT g.documento_id AS doc, (g.creado AT TIME ZONE 'America/Santo_Domingo')::date AS cuando, g.plantilla_nombre || ' (' || g.referencia || ')' AS nombre, 1 AS orden
          FROM documentos_generados g
        UNION ALL
        SELECT s.documento_id, (s.completada_en AT TIME ZONE 'America/Santo_Domingo')::date, COALESCE(NULLIF(d.descripcion, ''), d.nombre), 2
          FROM solicitudes s JOIN documentos d ON d.id = s.documento_id AND NOT d.eliminado WHERE s.estado IN ('completada', 'entregada')
        UNION ALL
        SELECT t.entrega_documento_id, (t.cerrado_en AT TIME ZONE 'America/Santo_Domingo')::date, COALESCE(NULLIF(d.descripcion, ''), d.nombre), 2
          FROM tramites t JOIN documentos d ON d.id = t.entrega_documento_id AND NOT d.eliminado WHERE t.etapa = 'completado'
        UNION ALL
        SELECT f.documento_firmado_id, (f.firmado_en AT TIME ZONE 'America/Santo_Domingo')::date, f.titulo || ' (firmado)', 3
          FROM solicitudes_firma f WHERE f.estado = 'firmada'
      ) x
     WHERE doc IS NOT NULL AND cuando BETWEEN ${desde}::date AND ${hasta}::date
     GROUP BY doc ORDER BY min(cuando), 2`];
  return { solicitudes, tramites, documentos };
}

async function montos(tx: Tx, sql: "ventas" | "notas" | "compras", desde: string, hasta: string): Promise<Monto> {
  const [m] = sql === "compras"
    ? await tx<{ cantidad: number; subtotal: string; itbis: string; total: string }[]>`
        SELECT count(*)::int AS cantidad, COALESCE(sum(subtotal * tasa), 0)::numeric(18,2)::text AS subtotal,
               COALESCE(sum(itbis * tasa), 0)::numeric(18,2)::text AS itbis, COALESCE(sum(total * tasa), 0)::numeric(18,2)::text AS total
          FROM compras WHERE estado = 'registrada' AND NOT anulada AND tipo_comprobante NOT IN ('B04', 'E34') AND fecha BETWEEN ${desde} AND ${hasta}`
    : await tx<{ cantidad: number; subtotal: string; itbis: string; total: string }[]>`
        SELECT count(*)::int AS cantidad, COALESCE(sum(subtotal * tasa), 0)::numeric(18,2)::text AS subtotal,
               COALESCE(sum(itbis * tasa), 0)::numeric(18,2)::text AS itbis, COALESCE(sum(total * tasa), 0)::numeric(18,2)::text AS total
          FROM facturas WHERE estado = 'emitida' AND NOT anulada AND (tipo_ncf IN ('B04', 'E34')) = ${sql === "notas"} AND fecha BETWEEN ${desde} AND ${hasta}`;
  return m;
}

// Facturas de la empresa propia a este cliente (su cuenta con la firma): se leen con la conexión dueña fijando la propia.
export async function cuentaConFirma(empresaId: string, periodo: string, hasta: string): Promise<DatosReporte["cuenta"]> {
  const [f] = await db()<{ propia: string | null }[]>`
    SELECT fi.empresa_propia_id AS propia FROM empresas e JOIN firmas fi ON fi.id = e.firma_id WHERE e.id = ${empresaId}`;
  if (!f?.propia || f.propia === empresaId) return null;
  return db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${f.propia}, true)`;
    const [c] = await tx<{ id: string }[]>`SELECT id FROM clientes WHERE empresa_id = ${f.propia} AND empresa_vinculada_id = ${empresaId}`;
    if (!c) return null;
    const facturas = await tx<{ ncf: string; fecha: string; total: string; saldo: string; detalle: string; delMes: boolean }[]>`
      SELECT f.ncf, to_char(f.fecha, 'YYYY-MM-DD') AS fecha, f.total::text, COALESCE(s.saldo, 0)::text AS saldo,
             COALESCE((SELECT string_agg(l.descripcion, ' · ' ORDER BY l.orden) FROM lineas_factura l WHERE l.factura_id = f.id), '') AS detalle,
             (f.periodo = ${periodo} OR (f.periodo IS NULL AND to_char(f.fecha, 'YYYYMM') = ${periodo})) AS "delMes"
        FROM facturas f LEFT JOIN saldos_factura s ON s.factura_id = f.id
       WHERE f.empresa_id = ${f.propia} AND f.cliente_id = ${c.id} AND f.estado = 'emitida' AND NOT f.anulada AND f.tipo_ncf NOT IN ('B04', 'E34')
         AND f.fecha <= (${hasta}::date + 31)
       ORDER BY f.fecha`;
    const saldo = facturas.reduce((s, x) => s + BigInt(Math.round(Number(x.saldo) * 100)), 0n);
    return {
      saldo: deCentavos(saldo),
      facturas: facturas.filter((x) => x.delMes || Number(x.saldo) > 0).map(({ ncf, fecha, total, saldo, detalle }) => ({ ncf, fecha, total, saldo, detalle })),
    };
  }) as Promise<DatosReporte["cuenta"]>;
}

// Corre en conEmpresa (la del cliente).
export async function armarReporte(tx: Tx, empresaId: string, periodo: string, hoy: string): Promise<DatosReporte> {
  const p = periodoDe(periodo);
  if (!p) throw new Error("Período no válido");
  const desde = p.inicio, hasta = finDeMes(periodo);
  const [{ nombre }] = await tx<{ nombre: string }[]>`SELECT nombre FROM empresas WHERE id = empresa_actual()`;
  const servicios = (await tx<{ fecha: string; tipo: string; descripcion: string; estado: string }[]>`
    SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, tipo, descripcion, estado FROM gestiones
     WHERE fecha BETWEEN ${desde} AND ${hasta} ORDER BY fecha, creado`)
    .map((g) => ({ ...g, tipo: TIPOS_GESTION[g.tipo] ?? g.tipo }));
  const mes = await estadoDelMes(tx, periodo, hoy);
  const declara = new Set(mes.declaraciones.map((d) => d.formato));
  const presentadas = new Map((await tx<{ formato: string; casillas: Record<string, string> | null }[]>`
    SELECT formato, casillas FROM envios_dgii WHERE periodo = ${periodo} AND formato IN ('IT-1', 'IR-17')`).map((e) => [e.formato, e.casillas]));
  // Una declaración presentada manda (sus casillas guardadas); si no, se calcula con lo registrado.
  const casillas = async (f: "IT-1" | "IR-17"): Promise<[Record<string, string>, "presentado" | "calculado"]> => {
    const guardadas = presentadas.get(f);
    if (guardadas) return [guardadas, "presentado"];
    const r = f === "IT-1" ? await calcularIt1(tx, p, await manualesDe(tx, f, periodo)) : await calcularIr17(tx, p, await manualesDe(tx, f, periodo));
    return [Object.fromEntries(Object.entries(r.valores).map(([k, v]) => [k, deCentavos(v)])), "calculado"];
  };
  let itbis: DatosReporte["itbis"] = null, retenciones: DatosReporte["retenciones"] = null;
  const cero = (x?: string) => x ?? "0.00";
  const fechas = await vencimientos(tx, periodo, ["IT-1", "IR-17"]); // calendario fiscal de la firma (entrega B)
  if (declara.has("IT-1")) {
    const [c, fuente] = await casillas("IT-1");
    itbis = { fuente, cobrado: cero(c.I21), deducible: cero(c.I25), aPagar: cero(c.I38 ?? c.I33), saldoFavor: cero(c.I34), vence: fechas["IT-1"] };
    retenciones = { itbis: cero(c.I67), isr: "0.00", venceItbis: fechas["IT-1"], venceIsr: fechas["IR-17"] };
  }
  if (declara.has("IR-17")) {
    const [c] = await casillas("IR-17");
    retenciones = { ...(retenciones ?? { itbis: "0.00", venceItbis: fechas["IT-1"] }), isr: cero(c.R37), venceIsr: fechas["IR-17"] };
  }
  const notificaciones = (await tx<{ tipo: string; concepto: string | null; monto: string; fecha_limite: string; estado: string }[]>`
    SELECT tipo, concepto, monto::text, to_char(fecha_limite, 'YYYY-MM-DD') AS fecha_limite, estado FROM notificaciones_pago
     WHERE periodo = ${periodo} OR (estado <> 'pagada' AND fecha_limite <= ${hasta}::date + 31) ORDER BY fecha_limite`)
    .map((n) => ({ tipo: n.tipo.toUpperCase(), concepto: n.concepto ?? "", monto: n.monto, fechaLimite: n.fecha_limite, estado: ESTADO_NOTIFICACION[n.estado] ?? n.estado }));
  const cuenta = await cuentaConFirma(empresaId, periodo, hasta);

  const pendientes: string[] = [];
  const [{ recibidos }] = await tx<{ recibidos: number }[]>`
    SELECT count(*)::int AS recibidos FROM recepciones WHERE subido_en >= ${desde}::date AND subido_en < ${hasta}::date + 1`;
  if (recibidos === 0) pendientes.push(`No recibimos documentos de compras y gastos de ${nombrePeriodo(periodo)}.`);
  if (mes.corregir) pendientes.push(`${mes.corregir} factura${mes.corregir > 1 ? "s" : ""} de compra con datos por corregir.`);
  for (const n of notificaciones.filter((x) => x.estado !== "Pagada" && x.fechaLimite < hoy)) {
    pendientes.push(`Notificación ${n.tipo}${n.concepto ? ` (${n.concepto})` : ""} por RD$${verMonto(n.monto)}: venció el ${verFecha(n.fechaLimite)} y no consta el pago.`);
  }
  if (cuenta && Number(cuenta.saldo) > 0) pendientes.push(`Saldo pendiente con la firma: RD$${verMonto(cuenta.saldo)}.`);

  const [guardado] = await tx<{ excluidas: string[] | null }[]>`SELECT excluidas FROM reportes_mensuales WHERE periodo = ${periodo}`;
  const actividades = (await actividadesDelMes(tx, periodo)).filter((a) => vaEnElReporte(a, guardado?.excluidas ?? null))
    .map(({ interna: _i, ...a }): Actividad => a);

  return {
    periodo, mes: nombrePeriodo(periodo), empresa: nombre, servicios, actividades,
    ventas: await montos(tx, "ventas", desde, hasta), notas: await montos(tx, "notas", desde, hasta), compras: await montos(tx, "compras", desde, hasta),
    itbis, retenciones,
    declaraciones: mes.declaraciones.map((d) => ({ nombre: d.nombre, estado: ESTADO_DECLARACION[d.estado], monto: d.monto, vence: d.vence })),
    notificaciones, pendientes, cuenta,
    ...await hechoEnElMes(tx, desde, hasta),
  };
}

// El PDF (con la marca de la firma: es un documento de Empire, no del cliente) en una sola tabla por secciones.
export function tablaReporte(d: DatosReporte, notas: string | null, base: { empresa: string; generado: string }, incluir: string[] = INCLUIR_TODO): Tabla {
  const filas: (string | number)[][] = [];
  const negritas: number[] = [];
  // Las secciones van numeradas en el orden en que salen, aunque se quiten algunas.
  let n = 0;
  const va = (k: string) => incluir.includes(k);
  const seccion = (t: string) => { negritas.push(filas.length); filas.push([t.replace("{n}", String(++n)), "", ""]); };
  const delMes = (d.cuenta?.facturas ?? []).filter((f) => f.fecha.slice(0, 7).replace("-", "") === d.periodo);
  if (va("servicios") && d.actividades) {
    seccion("{n}. Actividades del mes");
    if (d.actividades.length === 0) filas.push(["Sin actividades en el mes", "", ""]);
    for (const [grupo, titulo] of Object.entries(GRUPOS_ACTIVIDAD)) {
      const de = d.actividades.filter((a) => a.grupo === grupo);
      if (!de.length) continue;
      negritas.push(filas.length);
      filas.push([titulo, "", ""]);
      for (const a of de) filas.push([`${verFecha(a.fecha)}${a.quien ? ` · ${a.quien}` : ""}`, a.que, ""]);
    }
  } else if (va("servicios")) {
    seccion("{n}. Servicios realizados en el mes");
    if (d.servicios.length === 0) filas.push(["Sin gestiones anotadas", "", ""]);
    for (const s of d.servicios) filas.push([`${verFecha(s.fecha)} · ${s.tipo}`, s.descripcion, ""]);
  }
  if (va("solicitudes") && d.solicitudes) {
    seccion("{n}. Solicitudes atendidas");
    if (d.solicitudes.length === 0) filas.push(["Sin solicitudes atendidas en el mes", "", ""]);
    for (const s of d.solicitudes) filas.push([`${verFecha(s.fecha)} · ${s.estado}`, s.que, ""]);
  }
  if (va("tramites") && d.tramites) {
    seccion("{n}. Trámites y en qué paso van");
    if (d.tramites.length === 0) filas.push(["Sin trámites en el mes", "", ""]);
    for (const t of d.tramites) filas.push([`${t.nombre} · ${t.estado}`, t.paso, ""]);
  }
  if (va("documentos") && d.documentos) {
    seccion("{n}. Documentos preparados");
    if (d.documentos.length === 0) filas.push(["Sin documentos preparados en el mes", "", ""]);
    for (const x of d.documentos) filas.push([verFecha(x.fecha), x.nombre, ""]);
  }
  if (va("facturas")) {
    seccion("{n}. Facturas del mes");
    filas.push(["Facturas de ventas emitidas", `${d.ventas.cantidad} · ITBIS RD$${verMonto(d.ventas.itbis)}`, d.ventas.total]);
    if (d.notas.cantidad) filas.push(["Notas de crédito", String(d.notas.cantidad), `-${d.notas.total}`]);
    filas.push(["Facturas de compras recibidas", `${d.compras.cantidad} · ITBIS RD$${verMonto(d.compras.itbis)}`, d.compras.total]);
  }
  if (va("itbis")) {
  seccion("{n}. ITBIS");
  if (d.itbis) {
    filas.push(["ITBIS facturado (cobrado)", "", d.itbis.cobrado], ["ITBIS adelantado (deducible)", "", d.itbis.deducible]);
    filas.push([Number(d.itbis.aPagar) > 0 ? "ITBIS a pagar" : "Saldo a favor", `${d.itbis.fuente === "presentado" ? "según el IT-1 presentado" : "calculado con lo registrado"} · vence ${verFecha(d.itbis.vence)}`,
      Number(d.itbis.aPagar) > 0 ? d.itbis.aPagar : d.itbis.saldoFavor]);
  } else filas.push(["No declara ITBIS (IT-1) según su perfil fiscal", "", ""]);
  }
  if (va("retenciones")) {
  seccion("{n}. Retenciones e ISR");
  if (d.retenciones) {
    filas.push(["Retenciones de ITBIS a pagar", `vence ${verFecha(d.retenciones.venceItbis)}`, d.retenciones.itbis]);
    filas.push(["Retenciones de ISR (IR-17) a pagar", `vence ${verFecha(d.retenciones.venceIsr)}`, d.retenciones.isr]);
  } else filas.push(["Sin retenciones que declarar", "", ""]);
  }
  if (va("declaraciones")) {
  seccion("{n}. Declaraciones y notificaciones");
  for (const x of d.declaraciones) filas.push([x.nombre, x.estado + (x.estado.startsWith("Presentada") ? "" : ` · vence ${verFecha(x.vence)}`), x.monto ?? ""]);
  for (const n of d.notificaciones) filas.push([`Notificación ${n.tipo}${n.concepto ? ` · ${n.concepto}` : ""}`, `${n.estado} · fecha límite ${verFecha(n.fechaLimite)}`, n.monto]);
  }
  if (va("pendientes")) {
  seccion("{n}. Pendientes del cliente");
  if (d.pendientes.length === 0) filas.push(["Nada pendiente", "", ""]);
  for (const t of d.pendientes) filas.push([t, "", ""]);
  }
  // La factura del mes de la firma, aparte, para que el cliente la tenga en el mismo documento.
  if (va("factura") && d.cuenta && delMes.length) {
    seccion("{n}. Factura del mes");
    for (const f of delMes) filas.push([`Factura ${f.ncf} del ${verFecha(f.fecha)}`, f.detalle, f.total]);
  }
  if (va("cuenta") && d.cuenta) {
    seccion("{n}. Su cuenta con la firma");
    for (const f of d.cuenta.facturas.filter((x) => !(va("factura") && delMes.includes(x)))) filas.push([`Factura ${f.ncf} del ${verFecha(f.fecha)}`, `${f.detalle} · pendiente RD$${verMonto(f.saldo)}`, f.total]);
    filas.push(["Saldo pendiente", "", d.cuenta.saldo]);
    negritas.push(filas.length - 1);
  }
  if (notas?.trim()) { seccion("Notas"); filas.push([notas.trim().split(/\s+/).join(" "), "", ""]); }
  return {
    ...base, titulo: `Reporte mensual · ${d.mes}`, detalle: `${d.empresa} · lo que hicimos por usted en ${d.mes}`, negritas,
    columnas: [{ titulo: "Concepto", ancho: 42 }, { titulo: "Detalle", ancho: 60 }, { titulo: "RD$", num: true }],
    filas,
  };
}
