import { conEmpresa, db } from "./db.ts";
import type { Celda, Tabla } from "./exportar.ts";
import { verFecha } from "./montos.ts";
import type { Filtro, PeriodoNegocio } from "./negocio.ts";
import { filtrar, type EmpresaCliente } from "./negocio-clientes.ts";
import { GESTIONES, type Gestion, type Motivo } from "./verificacion-606.ts";

// Reconstrucción, entrega 9c: los reportes del trabajo del equipo. Solo leen. Cada uno devuelve la misma forma (cifras, barras y tablas),
// y de ella salen la pantalla, el Excel y el PDF. Las consultas van con el usuario dueño de la base: siempre filtran por las empresas.

export const REPORTES_EQUIPO = {
  solicitudes: { titulo: "Solicitudes y trámites", descripcion: "Cuántos hubo de cada tipo, cuánto tardaron, cuáles se atrasaron y en qué paso van." },
  agenda: { titulo: "Agenda", descripcion: "Lo realizado contra lo pendiente, lo que se pasó a otro día y lo que está en espera." },
  mensajes: { titulo: "Mensajes", descripcion: "Los mensajes de WhatsApp enviados, por cliente y por tipo." },
  impuestos: { titulo: "Impuestos", descripcion: "Declaraciones presentadas a tiempo o tarde y facturas que quedaron fuera del 606." },
  trabajo: { titulo: "Por cliente", descripcion: "Todo lo que se le hizo a cada cliente en el período. Toca un cliente para ver el detalle." },
} as const;
export type ReporteEquipo = keyof typeof REPORTES_EQUIPO;
export const esReporteEquipo = (v: string): v is ReporteEquipo => Object.hasOwn(REPORTES_EQUIPO, v);

export type Vista = {
  cifras: { etiqueta: string; valor: string | number; nota: string; tono?: "peligro" | "aviso" }[];
  barras: { titulo: string; datos: { nombre: string; n: number }[] }[];
  // «clientes», si va, tiene el cliente de la facturación de cada fila (para abrir su detalle).
  tablas: { titulo: string; columnas: string[]; filas: (string | number)[][]; vacio: string; clientes?: (string | null)[] }[];
  nota?: string;
};

export type DatosEquipo = {
  firmaId: string; propiaId: string; periodo: PeriodoNegocio; filtro: Filtro; hoy: string; empresas: EmpresaCliente[];
  facturacion: { id: string; empresa_id: string | null }[];
};

const dia = (columna: string) => db().unsafe(`to_char(${columna} AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD')`);
const entre = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const promedio = (l: number[]) => (l.length ? Math.round(l.reduce((s, x) => s + x, 0) / l.length) : null);
const fecha = (f: string | null) => (f ? verFecha(f) : "—");
function contar<T>(l: T[], nombre: (x: T) => string): { nombre: string; n: number }[] {
  const m = new Map<string, number>();
  for (const x of l) m.set(nombre(x), (m.get(nombre(x)) ?? 0) + 1);
  return [...m].map(([nombre, n]) => ({ nombre, n })).sort((a, b) => b.n - a.n || a.nombre.localeCompare(b.nombre));
}

// Las empresas cliente que pasan el filtro. «todo»: sin filtro, también cuenta lo que no es de ningún cliente.
function alcance(d: DatosEquipo) {
  const clientes = filtrar(d.empresas, d.filtro, d.facturacion);
  return { clientes, ids: clientes.map((c) => c.id), nombre: new Map(clientes.map((c) => [c.id, c.nombre])), todo: !d.filtro.clienteId && !d.filtro.tipoCliente };
}

const ESTADOS_SOLICITUD: Record<string, string> = { recibida: "Recibida", cotizada: "Cotizada", en_proceso: "En proceso", completada: "Completada, por enviar", entregada: "Entregada" };

async function solicitudes(d: DatosEquipo): Promise<Vista> {
  const { ids, nombre } = alcance(d);
  const { desde, hasta } = d.periodo;
  const pedidas = await db()<{ empresa_id: string; tipo: string; estado: string; creada: string; para: string | null; lista: string | null }[]>`
    SELECT s.empresa_id, COALESCE(t.nombre, NULLIF(s.servicio, ''), v.nombre, 'Sin tipo') AS tipo, s.estado, ${dia("s.creado")} AS creada,
           to_char(s.fecha_requerida, 'YYYY-MM-DD') AS para, ${dia("COALESCE(s.completada_en, s.entregada_en)")} AS lista
      FROM solicitudes s LEFT JOIN tipos_solicitud t ON t.id = s.tipo_solicitud_id LEFT JOIN servicios v ON v.id = s.servicio_id
     WHERE s.empresa_id = ANY (${ids}::uuid[]) AND s.estado NOT IN ('descartada', 'cancelada') ORDER BY s.creado`;
  const tramites = await db()<{ empresa_id: string; tipo: string; abierto: boolean; inicio: string; plazo: string | null; cerrado: string | null; paso: string | null }[]>`
    SELECT t.empresa_id, t.tipo, t.estado = 'abierto' AS abierto, to_char(t.fecha, 'YYYY-MM-DD') AS inicio, to_char(t.plazo, 'YYYY-MM-DD') AS plazo,
           ${dia("t.cerrado_en")} AS cerrado,
           (SELECT p.texto FROM pendientes_tramite p WHERE p.tramite_id = t.id AND p.estado NOT IN ('hecho', 'no_aplica') ORDER BY p.orden LIMIT 1) AS paso
      FROM tramites t WHERE t.empresa_id = ANY (${ids}::uuid[]) AND t.etapa NOT IN ('descartado', 'cancelado') ORDER BY t.fecha`;
  // Atrasado: pasó su fecha sin quedar listo (aunque después se haya terminado). Sin fecha, no cuenta.
  const tarde = (limite: string | null, listo: string | null) => !!limite && (listo ?? d.hoy) > limite;
  const enPeriodo = (f: string) => f >= desde && f <= hasta;
  // Los del período y los de antes que siguen abiertos y atrasados.
  const s = pedidas.filter((x) => enPeriodo(x.creada) || (!x.lista && x.creada <= hasta && tarde(x.para, null)));
  const t = tramites.filter((x) => enPeriodo(x.inicio) || (x.abierto && x.inicio <= hasta && tarde(x.plazo, null)));
  const sTarde = s.filter((x) => tarde(x.para, x.lista)), tTarde = t.filter((x) => tarde(x.plazo, x.abierto ? null : x.cerrado));
  const porTipo = <T>(l: T[], tipo: (x: T) => string, dias: (x: T) => number | null, atrasado: (x: T) => boolean) => contar(l, tipo).map(({ nombre: n, n: cuantos }) => {
    const suyos = l.filter((x) => tipo(x) === n);
    const tardaron = suyos.map(dias).filter((x): x is number => x !== null);
    return [n, cuantos, tardaron.length, promedio(tardaron) ?? "—", suyos.filter(atrasado).length];
  });
  const diasS = (x: (typeof s)[number]) => (x.lista ? Math.max(0, entre(x.creada, x.lista)) : null);
  const diasT = (x: (typeof t)[number]) => (!x.abierto && x.cerrado ? Math.max(0, entre(x.inicio, x.cerrado)) : null);
  const columnas = ["Tipo", "Cuántos", "Terminados", "Días en promedio", "Atrasados"];
  return {
    cifras: [
      { etiqueta: "Solicitudes", valor: s.length, nota: `${s.filter((x) => x.lista).length} terminadas` },
      { etiqueta: "Solicitudes atrasadas", valor: sTarde.length, nota: "Pasó la fecha para la que se pidieron", tono: sTarde.length ? "peligro" : undefined },
      { etiqueta: "Trámites", valor: t.length, nota: `${t.filter((x) => !x.abierto).length} terminados` },
      { etiqueta: "Trámites atrasados", valor: tTarde.length, nota: "Pasó su plazo", tono: tTarde.length ? "peligro" : undefined },
    ],
    barras: [
      { titulo: "Solicitudes por tipo", datos: contar(s, (x) => x.tipo) },
      { titulo: "Trámites por tipo", datos: contar(t, (x) => x.tipo) },
    ],
    tablas: [
      { titulo: "Solicitudes: cuánto tardan", columnas, filas: porTipo(s, (x) => x.tipo, diasS, (x) => tarde(x.para, x.lista)), vacio: "No hubo solicitudes en este período." },
      { titulo: "Trámites: cuánto tardan", columnas, filas: porTipo(t, (x) => x.tipo, diasT, (x) => tarde(x.plazo, x.abierto ? null : x.cerrado)), vacio: "No hubo trámites en este período." },
      {
        titulo: "Solicitudes atrasadas", columnas: ["Cliente", "Solicitud", "Para el", "En qué va"], vacio: "Ninguna.",
        filas: sTarde.map((x) => [nombre.get(x.empresa_id)!, x.tipo, fecha(x.para), x.lista ? `Terminada el ${verFecha(x.lista)}` : ESTADOS_SOLICITUD[x.estado] ?? x.estado]),
      },
      {
        titulo: "Trámites atrasados", columnas: ["Cliente", "Trámite", "Plazo", "En qué paso"], vacio: "Ninguno.",
        filas: tTarde.map((x) => [nombre.get(x.empresa_id)!, x.tipo, fecha(x.plazo), x.abierto ? x.paso ?? "Sin pasos pendientes" : `Terminado el ${fecha(x.cerrado)}`]),
      },
    ],
  };
}

async function agenda(d: DatosEquipo): Promise<Vista> {
  const { ids, todo } = alcance(d);
  const { desde, hasta } = d.periodo;
  const tareas = await db()<{ titulo: string; cliente: string | null; persona: string; estado: string; desde: string; hasta: string; hecha: string | null; comentario: string | null }[]>`
    SELECT t.titulo, e.nombre AS cliente, COALESCE(u.nombre, 'Sin responsable') AS persona, t.estado, to_char(t.desde, 'YYYY-MM-DD') AS desde,
           to_char(t.hasta, 'YYYY-MM-DD') AS hasta, ${dia("t.hecha_en")} AS hecha, t.comentario
      FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id
      LEFT JOIN usuarios u ON u.id = CASE WHEN t.estado = 'hecha' THEN COALESCE(t.hecha_por, t.responsable_id) ELSE t.responsable_id END
     WHERE t.firma_id = ${d.firmaId} AND t.tipo <> 'cronograma' AND NOT t.cancelada AND (${todo} OR t.empresa_id = ANY (${ids}::uuid[]))
     ORDER BY t.hasta, t.creado`;
  const movidas = await db()<{ titulo: string; cliente: string | null; persona: string; de: string; a: string; comentario: string | null }[]>`
    SELECT t.titulo, e.nombre AS cliente, COALESCE(u.nombre, '—') AS persona, to_char(m.hasta_antes, 'YYYY-MM-DD') AS de, to_char(m.hasta, 'YYYY-MM-DD') AS a, m.comentario
      FROM tarea_movimientos m JOIN tareas t ON t.id = m.tarea_id LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios u ON u.id = m.usuario_id
     WHERE m.firma_id = ${d.firmaId} AND m.que = 'movida' AND m.fecha BETWEEN ${desde} AND ${hasta} AND t.tipo <> 'cronograma'
       AND (${todo} OR t.empresa_id = ANY (${ids}::uuid[]))
     ORDER BY m.creado`;
  const hechas = tareas.filter((x) => x.estado === "hecha" && x.hecha! >= desde && x.hecha! <= hasta);
  const abiertas = tareas.filter((x) => x.estado !== "hecha" && x.desde <= hasta);
  const pendientes = abiertas.filter((x) => x.estado !== "en_espera");
  const espera = tareas.filter((x) => x.estado === "en_espera");
  const atrasadas = abiertas.filter((x) => x.hasta < d.hoy);
  const personas = [...new Set([...hechas, ...abiertas].map((x) => x.persona))].sort();
  return {
    cifras: [
      { etiqueta: "Realizado", valor: hechas.length, nota: "En el período" },
      { etiqueta: "Pendiente", valor: pendientes.length, nota: `${atrasadas.length} con la fecha pasada`, tono: atrasadas.length ? "aviso" : undefined },
      { etiqueta: "En espera", valor: espera.length, nota: "Hoy" },
      { etiqueta: "Pasado a otro día", valor: movidas.length, nota: "Veces en el período" },
    ],
    barras: [{ titulo: "Realizado por persona", datos: contar(hechas, (x) => x.persona) }],
    tablas: [
      {
        titulo: "Por persona", columnas: ["Persona", "Realizado", "Pendiente", "En espera"], vacio: "No hay nada en la agenda en este período.",
        filas: personas.map((p) => [p, hechas.filter((x) => x.persona === p).length, pendientes.filter((x) => x.persona === p).length, espera.filter((x) => x.persona === p).length]),
      },
      { titulo: "En espera", columnas: ["Qué", "Cliente", "Persona", "Vuelve el", "Esperando"], filas: espera.map((x) => [x.titulo, x.cliente ?? "—", x.persona, fecha(x.desde), x.comentario ?? "—"]), vacio: "Nada en espera." },
      { titulo: "Pasado de un día a otro", columnas: ["Qué", "Cliente", "Quién", "Del", "Al", "Por qué"], filas: movidas.map((x) => [x.titulo, x.cliente ?? "—", x.persona, fecha(x.de), fecha(x.a), x.comentario ?? "—"]), vacio: "Nada se pasó a otro día." },
      { titulo: "Pendiente", columnas: ["Qué", "Cliente", "Persona", "Para el"], filas: pendientes.map((x) => [x.titulo, x.cliente ?? "—", x.persona, fecha(x.hasta)]), vacio: "No queda nada pendiente." },
    ],
    nota: "No incluye las tareas del cronograma, que se ven en «Tareas del mes».",
  };
}

// Los mensajes de cada cliente: los de su empresa y los que Empire le envió por una factura, un cobro, una propuesta o un anticipo.
async function mensajesDe(d: DatosEquipo) {
  const { ids, todo } = alcance(d);
  const filas = await db()<{ cliente: string | null; nombre: string; fecha: string; quien: string | null }[]>`
    SELECT CASE WHEN m.empresa_id = ${d.propiaId} THEN cl.empresa_vinculada_id ELSE m.empresa_id END AS cliente, m.nombre, ${dia("m.enviado_en")} AS fecha, u.nombre AS quien
      FROM mensajes_enviados m
      JOIN empresas e ON e.id = m.empresa_id
      LEFT JOIN usuarios u ON u.id = m.enviado_por
      LEFT JOIN facturas f ON m.ref_tipo = 'factura' AND f.id = m.ref_id
      LEFT JOIN cobros co ON m.ref_tipo = 'cobro' AND co.id = m.ref_id
      LEFT JOIN propuestas p ON m.ref_tipo = 'propuesta' AND p.id = m.ref_id
      LEFT JOIN anticipos a ON m.ref_tipo = 'anticipo' AND a.id = m.ref_id
      LEFT JOIN clientes cl ON cl.id = COALESCE(f.cliente_id, co.cliente_id, p.cliente_id, a.cliente_id)
     WHERE e.firma_id = ${d.firmaId} AND (m.enviado_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${d.periodo.desde} AND ${d.periodo.hasta}
     ORDER BY m.enviado_en DESC`;
  const suyos = new Set(ids);
  return filas.filter((x) => todo || (x.cliente && suyos.has(x.cliente)));
}

async function mensajes(d: DatosEquipo): Promise<Vista> {
  const { clientes, nombre } = alcance(d);
  const l = await mensajesDe(d);
  const deQuien = (x: (typeof l)[number]) => (x.cliente && nombre.get(x.cliente)) || "Sin cliente identificado";
  const porCliente = contar(l, deQuien);
  const conMensaje = new Set(porCliente.map((x) => x.nombre));
  return {
    cifras: [
      { etiqueta: "Mensajes enviados", valor: l.length, nota: "En el período" },
      { etiqueta: "Clientes con mensajes", valor: clientes.filter((c) => conMensaje.has(c.nombre)).length, nota: `De ${clientes.length}` },
    ],
    barras: [{ titulo: "Por tipo de mensaje", datos: contar(l, (x) => x.nombre) }],
    tablas: [
      { titulo: "Por cliente", columnas: ["Cliente", "Mensajes"], filas: [...porCliente.map((x) => [x.nombre, x.n]), ...clientes.filter((c) => !conMensaje.has(c.nombre)).map((c) => [c.nombre, 0])], vacio: "No hay clientes con ese filtro." },
      { titulo: "Uno por uno", columnas: ["Fecha", "Cliente", "Mensaje", "Lo envió"], filas: l.map((x) => [fecha(x.fecha), deQuien(x), x.nombre, x.quien ?? "—"]), vacio: "No se envió ningún mensaje." },
    ],
  };
}

// Presentada a tiempo: en la fecha límite del calendario de la firma (con sus prórrogas) o antes.
async function declaracionesDe(d: DatosEquipo) {
  const { clientes } = alcance(d);
  const l: { empresaId: string; cliente: string; formato: string; periodo: string; presentada: string; limite: string | null }[] = [];
  for (const c of clientes) {
    const suyas = await conEmpresa(c.id, async (tx) => [...await tx<{ formato: string; periodo: string; presentada: string; limite: string | null }[]>`
      SELECT formato, periodo, to_char(enviado_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS presentada,
             to_char(vencimiento_fiscal(formato, periodo), 'YYYY-MM-DD') AS limite
        FROM envios_dgii
       WHERE empresa_id = ${c.id} AND (enviado_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${d.periodo.desde} AND ${d.periodo.hasta}
       ORDER BY enviado_en`]);
    for (const x of suyas) l.push({ empresaId: c.id, cliente: c.nombre, ...x });
  }
  return l;
}

async function impuestos(d: DatosEquipo): Promise<Vista> {
  const { ids, nombre } = alcance(d);
  const l = await declaracionesDe(d);
  const tarde = l.filter((x) => x.limite && x.presentada > x.limite);
  const fuera = await db()<{ empresa_id: string; ncf: string | null; suplidor: string; motivos: Motivo[]; gestion: Gestion | null }[]>`
    SELECT v.empresa_id, c.ncf, p.nombre AS suplidor, v.motivos, v.gestion
      FROM verificaciones_compra v JOIN compras c ON c.id = v.compra_id JOIN proveedores p ON p.id = c.proveedor_id
     WHERE v.empresa_id = ANY (${ids}::uuid[]) AND v.fuera_606
       AND (v.verificada_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${d.periodo.desde} AND ${d.periodo.hasta}
     ORDER BY v.verificada_en`;
  const motivo = (m: Motivo[]) => m.filter((x) => x.nivel === "error").map((x) => x.texto).join("; ") || "—";
  const periodo = (p: string) => `${p.slice(4)}/${p.slice(0, 4)}`;
  return {
    cifras: [
      { etiqueta: "Declaraciones presentadas", valor: l.length, nota: "En el período" },
      { etiqueta: "A tiempo", valor: l.length - tarde.length, nota: "En la fecha límite o antes" },
      { etiqueta: "Tarde", valor: tarde.length, nota: "Después de la fecha límite", tono: tarde.length ? "peligro" : undefined },
      { etiqueta: "Facturas fuera del 606", valor: fuera.length, nota: "Verificadas en el período", tono: fuera.length ? "aviso" : undefined },
    ],
    barras: [
      { titulo: "Presentadas a tiempo o tarde", datos: [{ nombre: "A tiempo", n: l.length - tarde.length }, { nombre: "Tarde", n: tarde.length }].filter((x) => x.n) },
      { titulo: "Por qué quedaron fuera del 606", datos: contar(fuera, (x) => motivo(x.motivos)) },
    ],
    tablas: [
      {
        titulo: "Declaraciones", columnas: ["Cliente", "Formato", "Mes", "Fecha límite", "Presentada", "Cómo"], vacio: "No se presentó ninguna en este período.",
        filas: [...l].sort((a, b) => Number(!!b.limite && b.presentada > b.limite) - Number(!!a.limite && a.presentada > a.limite) || a.cliente.localeCompare(b.cliente))
          .map((x) => [x.cliente, x.formato, periodo(x.periodo), fecha(x.limite), fecha(x.presentada), x.limite && x.presentada > x.limite ? "Tarde" : "A tiempo"]),
      },
      {
        titulo: "Facturas fuera del 606", columnas: ["Cliente", "Suplidor", "Comprobante", "Motivo", "En qué va"], vacio: "Ninguna.",
        filas: fuera.map((x) => [nombre.get(x.empresa_id)!, x.suplidor, x.ncf ?? "—", motivo(x.motivos), x.gestion ? GESTIONES[x.gestion] : "—"]),
      },
    ],
    nota: "Las declaraciones que todavía no se presentan se ven en «Impuestos del mes».",
  };
}

async function trabajo(d: DatosEquipo): Promise<Vista> {
  const { clientes, ids } = alcance(d);
  const { desde, hasta } = d.periodo;
  const gestiones = await db()<{ empresa_id: string; fecha: string; descripcion: string; estado: string; minutos: number | null; quien: string | null }[]>`
    SELECT g.empresa_id, to_char(g.fecha, 'YYYY-MM-DD') AS fecha, g.descripcion, g.estado, g.minutos, u.nombre AS quien
      FROM gestiones g LEFT JOIN usuarios u ON u.id = g.responsable_id
     WHERE g.empresa_id = ANY (${ids}::uuid[]) AND g.fecha BETWEEN ${desde} AND ${hasta} ORDER BY g.fecha DESC, g.creado DESC`;
  const atendidas = await db()<{ empresa_id: string }[]>`
    SELECT empresa_id FROM solicitudes WHERE empresa_id = ANY (${ids}::uuid[]) AND estado NOT IN ('descartada', 'cancelada')
       AND (COALESCE(completada_en, entregada_en) AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${desde} AND ${hasta}`;
  const terminados = await db()<{ empresa_id: string }[]>`
    SELECT empresa_id FROM tramites WHERE empresa_id = ANY (${ids}::uuid[]) AND etapa = 'completado'
       AND (cerrado_en AT TIME ZONE 'America/Santo_Domingo')::date BETWEEN ${desde} AND ${hasta}`;
  const declaraciones = await declaracionesDe(d);
  const enviados = await mensajesDe(d);
  const cuantos = <T>(l: T[], de: (x: T) => string | null, id: string) => l.filter((x) => de(x) === id).length;
  const filas = clientes.map((c) => {
    const suyas = gestiones.filter((g) => g.empresa_id === c.id);
    const n = [
      suyas.length, cuantos(atendidas, (x) => x.empresa_id, c.id), cuantos(terminados, (x) => x.empresa_id, c.id),
      cuantos(declaraciones, (x) => x.empresaId, c.id), cuantos(enviados, (x) => x.cliente, c.id),
    ];
    return { c, n, minutos: suyas.reduce((s, g) => s + (g.minutos ?? 0), 0), total: n.reduce((s, x) => s + x, 0) };
  }).filter((f) => f.total > 0 || (f.c.activa && f.c.estado_cliente !== "retirado" && f.c.estado_cliente !== "prospecto"))
    .sort((a, b) => b.total - a.total || a.c.nombre.localeCompare(b.c.nombre));
  const horas = (m: number) => (m ? `${Math.floor(m / 60)} h ${m % 60} min` : "—");
  const deFacturacion = new Map(d.facturacion.map((x) => [x.empresa_id, x.id]));
  const sinNada = filas.filter((f) => f.total === 0).length;
  const uno = d.filtro.clienteId ? clientes[0] : null;
  return {
    cifras: [
      { etiqueta: "Gestiones en bitácora", valor: gestiones.length, nota: "En el período" },
      { etiqueta: "Tiempo anotado", valor: horas(gestiones.reduce((s, g) => s + (g.minutos ?? 0), 0)), nota: "Según las bitácoras" },
      { etiqueta: "Clientes sin movimiento", valor: sinNada, nota: `De ${filas.length}`, tono: sinNada ? "aviso" : undefined },
    ],
    barras: [],
    tablas: [
      {
        titulo: "Cliente por cliente", columnas: ["Cliente", "Gestiones", "Solicitudes atendidas", "Trámites terminados", "Declaraciones", "Mensajes", "Tiempo"],
        filas: filas.map((f) => [f.c.nombre, ...f.n, horas(f.minutos)]), clientes: filas.map((f) => deFacturacion.get(f.c.id) ?? null), vacio: "No hay clientes con ese filtro.",
      },
      ...(uno ? [{
        titulo: `Lo que se le hizo a ${uno.nombre}`, columnas: ["Fecha", "Qué se hizo", "Quién", "Estado"], vacio: "Nada anotado en su bitácora en este período.",
        filas: gestiones.map((g) => [fecha(g.fecha), g.descripcion, g.quien ?? "—", g.estado === "hecha" ? "Hecha" : g.estado === "en_proceso" ? "En proceso" : "Pendiente"]),
      }] : []),
    ],
  };
}

const ARMAR: Record<ReporteEquipo, (d: DatosEquipo) => Promise<Vista>> = { solicitudes, agenda, mensajes, impuestos, trabajo };
export const reporteEquipo = (reporte: ReporteEquipo, d: DatosEquipo) => ARMAR[reporte](d);

// Una sola hoja: las cifras y después cada tabla con su título y sus encabezados.
export function tablaEquipo(reporte: ReporteEquipo, v: Vista, enc: { empresa: string; detalle: string; generado: string }): Tabla {
  const ancho = Math.max(2, ...v.tablas.map((t) => t.columnas.length));
  const filas: Celda[][] = [];
  const negritas: number[] = [];
  const poner = (celdas: Celda[], negrita = false) => {
    if (negrita) negritas.push(filas.length);
    filas.push(Array.from({ length: ancho }, (_, i) => celdas[i] ?? ""));
  };
  for (const c of v.cifras) poner([c.etiqueta, c.valor]);
  for (const t of v.tablas) {
    poner([t.titulo.toUpperCase()], true);
    if (!t.filas.length) { poner([t.vacio]); continue; }
    poner(t.columnas, true);
    for (const f of t.filas) poner(f);
  }
  return {
    titulo: REPORTES_EQUIPO[reporte].titulo, ...enc, horizontal: true, filas, negritas,
    columnas: Array.from({ length: ancho }, (_, i) => ({ titulo: "", ancho: i === 0 ? 34 : 20 })),
  };
}
