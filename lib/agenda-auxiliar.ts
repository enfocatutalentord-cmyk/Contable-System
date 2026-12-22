import type { Tx } from "./db";
import { esLaborable, sumarLaborables } from "./dias-laborables.ts";
import { verFecha } from "./montos.ts";
import { ErrorTarea, guardarMovimiento, marcarTarea } from "./tareas.ts";

// Reconstrucción 5a: la agenda de la auxiliar. Cada persona tiene su lista de pendientes (lo que se le asigna, sus recordatorios, las notas
// con fecha de otras pantallas y las entregas por enviar). Lo que no se hace pasa solo al siguiente día laborable; lo que está «en espera»
// vuelve en la fecha que se le puso. El cronograma sigue en «Tareas del mes». Son datos de la firma: siempre filtrados por firma_id.

export type Pendiente = {
  id: string; titulo: string; desde: string; hasta: string; hora: string | null; estado: string; tipo: string; comentario: string | null; enlace: string | null;
  empresa_id: string | null; cliente: string | null; creado_por: string | null; creador: string | null; responsable_id: string | null;
};

// Todo lo que la persona tiene sin realizar, con fecha de hoy, atrasada o futura.
export const pendientesDe = (tx: Tx, firmaId: string, personaId: string) => tx<Pendiente[]>`
  SELECT t.id, t.titulo, to_char(t.desde, 'YYYY-MM-DD') AS desde, to_char(t.hasta, 'YYYY-MM-DD') AS hasta, to_char(t.hora, 'HH24:MI') AS hora,
         t.estado, t.tipo, t.comentario, t.enlace, t.empresa_id, e.nombre AS cliente, t.creado_por, c.nombre AS creador, t.responsable_id
    FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id LEFT JOIN usuarios c ON c.id = t.creado_por
   WHERE t.firma_id = ${firmaId} AND t.responsable_id = ${personaId} AND t.tipo <> 'cronograma' AND t.estado <> 'hecha'
   ORDER BY t.hasta, t.hora NULLS LAST, t.creado`;

export type Agenda = {
  deAntes: Pendiente[]; deHoy: Pendiente[]; espera: Pendiente[]; proximos: Pendiente[];
  // Un día que no es laborable lo atrasado también se cuenta (los números de arriba cuadran con el reporte) y se dice a qué día pasa.
  pasan: { cuantos: number; dia: string } | null;
};

// Reparte los pendientes para el día que se mira (hoy o uno por venir).
export function repartirAgenda(items: Pendiente[], dia: string, hoy: string, feriados: Set<string>): Agenda {
  if (dia > hoy) return { deAntes: [], deHoy: items.filter((p) => p.desde <= dia && p.hasta >= dia), espera: [], proximos: [], pasan: null };
  const tocan = items.filter((p) => p.desde <= hoy);
  const atrasados = tocan.filter((p) => p.hasta < hoy);
  const laborable = esLaborable(hoy, feriados);
  return {
    deAntes: atrasados,
    deHoy: tocan.filter((p) => p.hasta >= hoy),
    espera: items.filter((p) => p.estado === "en_espera" && p.desde > hoy),
    proximos: items.filter((p) => p.estado !== "en_espera" && p.desde > hoy),
    pasan: !laborable && atrasados.length ? { cuantos: atrasados.length, dia: sumarLaborables(hoy, 1, feriados) } : null,
  };
}

export type Accion = "hecha" | "en_proceso" | "en_espera" | "mover" | "pendiente" | "comentar" | "cancelar" | "descartar" | "modificar";

// Marca un pendiente: realizado, en proceso, en espera hasta una fecha, pasado a otra fecha, de vuelta a pendiente o solo un comentario.
export async function anotarPendiente(tx: Tx, d: { firmaId: string; tareaId: string; usuarioId: string; accion: Accion; fecha?: string | null; comentario?: string | null; hoy: string;
  titulo?: string; hora?: string | null }) {
  const comentario = (d.comentario ?? "").trim().replace(/\s+/g, " ") || null;
  if (comentario && comentario.length > 500) throw new ErrorTarea("El comentario es demasiado largo (hasta 500 letras).");
  const [t] = await tx<{ estado: string; tipo: string; desde: string; hasta: string }[]>`
    SELECT estado, tipo, to_char(desde, 'YYYY-MM-DD') AS desde, to_char(hasta, 'YYYY-MM-DD') AS hasta
      FROM tareas WHERE id = ${d.tareaId} AND firma_id = ${d.firmaId} FOR UPDATE`;
  if (!t) throw new ErrorTarea("Ese pendiente ya no existe.");
  if (d.accion === "hecha") return marcarTarea(tx, { firmaId: d.firmaId, tareaId: d.tareaId, hecha: true, usuarioId: d.usuarioId, comentario, hoy: d.hoy });
  if (t.estado === "hecha") {
    if (d.accion !== "pendiente") throw new ErrorTarea("Ya está realizado. Reábrelo primero.");
    return marcarTarea(tx, { firmaId: d.firmaId, tareaId: d.tareaId, hecha: false, usuarioId: d.usuarioId, comentario, hoy: d.hoy });
  }
  const mov = (que: "en_proceso" | "en_espera" | "movida" | "pendiente" | "comentario", hasta: string) =>
    guardarMovimiento(tx, { firmaId: d.firmaId, tareaId: d.tareaId, que, antes: t, hasta, comentario, usuarioId: d.usuarioId, hoy: d.hoy });
  // Ajustes del 11-dic: cualquier entrada se puede cambiar o cancelar, venga de donde venga.
  if (d.accion === "cancelar") {
    if (t.tipo === "cronograma") throw new ErrorTarea("Las tareas del cronograma se manejan en «Tareas del mes».");
    if (!comentario) throw new ErrorTarea("Escribe por qué se cancela.");
    await mov("comentario", t.hasta);
    await tx`UPDATE tareas SET estado = 'hecha', cancelada = true, hecha_por = ${d.usuarioId}, hecha_en = now(), comentario = ${`Cancelado: ${comentario}`.slice(0, 500)} WHERE id = ${d.tareaId}`;
    return;
  }
  // El cliente desistió: sale de la agenda, pero queda en su expediente con el motivo.
  if (d.accion === "descartar") {
    if (t.tipo === "cronograma") throw new ErrorTarea("Las tareas del cronograma se manejan en «Tareas del mes».");
    if (!comentario) throw new ErrorTarea("Escribe el motivo del cliente.");
    await mov("comentario", t.hasta);
    const [x] = await tx<{ empresa_id: string | null; titulo: string }[]>`
      UPDATE tareas SET estado = 'hecha', descartada = true, hecha_por = ${d.usuarioId}, hecha_en = now(), comentario = ${`Descartado por el cliente: ${comentario}`.slice(0, 500)}
       WHERE id = ${d.tareaId} RETURNING empresa_id, titulo`;
    if (x.empresa_id) {
      await tx`SELECT set_config('app.empresa_id', ${x.empresa_id}, true), set_config('app.usuario_id', ${d.usuarioId}, true)`;
      await tx`INSERT INTO gestiones (empresa_id, tipo, descripcion, responsable_id, estado, creado_por)
               VALUES (${x.empresa_id}, 'otro', ${`Descartado por el cliente: ${x.titulo} · ${comentario}`.slice(0, 1000)}, ${d.usuarioId}, 'hecha', ${d.usuarioId})`;
    }
    return;
  }
  if (d.accion === "modificar") {
    if (t.tipo === "cronograma") throw new ErrorTarea("Las tareas del cronograma se manejan en «Tareas del mes».");
    const titulo = (d.titulo ?? "").trim().replace(/\s+/g, " ");
    if (!titulo || titulo.length > 200) throw new ErrorTarea("Escribe qué hay que hacer (hasta 200 letras).");
    const fecha = d.fecha || t.hasta, hora = d.hora || null;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) throw new ErrorTarea("Escribe la fecha.");
    if (hora && !/^\d{2}:\d{2}$/.test(hora)) throw new ErrorTarea("La hora no es válida.");
    const cambia = fecha !== t.hasta;
    if (cambia && fecha < d.hoy) throw new ErrorTarea("La nueva fecha tiene que ser de hoy en adelante.");
    await mov(cambia ? "movida" : "comentario", fecha);
    await tx`UPDATE tareas SET titulo = ${titulo}, hora = ${hora}, comentario = COALESCE(${comentario}, comentario),
                    desde = CASE WHEN ${cambia} THEN ${fecha}::date ELSE desde END, hasta = ${fecha}
              WHERE id = ${d.tareaId}`;
    return;
  }
  if (d.accion === "comentar") {
    if (!comentario) throw new ErrorTarea("Escribe el comentario.");
    await mov("comentario", t.hasta);
    await tx`UPDATE tareas SET comentario = ${comentario} WHERE id = ${d.tareaId}`;
    return;
  }
  if (d.accion === "pendiente" || d.accion === "en_proceso") {
    // Si estaba en espera hasta más adelante, vuelve a hoy.
    const fecha = t.estado === "en_espera" && t.desde > d.hoy ? d.hoy : null;
    await mov(d.accion, fecha ?? t.hasta);
    await tx`UPDATE tareas SET estado = ${d.accion}, desde = COALESCE(${fecha}, desde), hasta = COALESCE(${fecha}, hasta), comentario = COALESCE(${comentario}, comentario)
              WHERE id = ${d.tareaId}`;
    return;
  }
  if (t.tipo === "cronograma") throw new ErrorTarea("Las tareas del cronograma se marcan hechas en «Tareas del mes».");
  const fecha = d.fecha ?? "";
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || Number.isNaN(Date.parse(`${fecha}T00:00:00Z`))) throw new ErrorTarea("Escribe la fecha.");
  if (d.accion === "en_espera" && fecha <= d.hoy) throw new ErrorTarea("Pon un día después de hoy para volver a verlo.");
  if (d.accion === "mover" && (fecha < d.hoy || fecha === t.hasta)) throw new ErrorTarea("Elige otra fecha, de hoy en adelante.");
  if (!comentario) throw new ErrorTarea(d.accion === "mover" ? "Escribe por qué se pasa a otra fecha." : "Escribe qué se está esperando.");
  await mov(d.accion === "mover" ? "movida" : "en_espera", fecha);
  await tx`UPDATE tareas SET estado = ${d.accion === "mover" ? "pendiente" : "en_espera"}, desde = ${fecha}, hasta = ${fecha}, comentario = ${comentario} WHERE id = ${d.tareaId}`;
}

// ───── Reporte del día ─────

export type FilaReporte = { id: string; titulo: string; cliente: string | null; comentario: string | null };
export type ReporteDia = {
  realizado: FilaReporte[]; pendiente: (FilaReporte & { extra?: string })[]; espera: (FilaReporte & { hasta: string })[]; movido: (FilaReporte & { de: string; a: string })[];
};

// Cómo quedó un día: aunque después se haya movido o realizado, se ve como estaba al terminar ese día.
export async function reporteDelDia(tx: Tx, firmaId: string, personaId: string, dia: string): Promise<ReporteDia> {
  const filas = await tx<(FilaReporte & { cancelada: boolean; descartada: boolean; tipo: string; estado: string; desde: string; hecha_dia: string | null; hecha_por: string | null; responsable_id: string | null })[]>`
    SELECT t.id, t.titulo, e.nombre AS cliente, t.tipo, t.estado, t.cancelada, t.descartada, to_char(t.desde, 'YYYY-MM-DD') AS desde, t.responsable_id, t.hecha_por,
           to_char(t.hecha_en AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS hecha_dia,
           (SELECT m.comentario FROM tarea_movimientos m WHERE m.tarea_id = t.id AND m.fecha <= ${dia} AND m.comentario IS NOT NULL ORDER BY m.creado DESC LIMIT 1) AS comentario
      FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id
     WHERE t.firma_id = ${firmaId} AND (t.responsable_id = ${personaId} OR t.hecha_por = ${personaId})
       AND (t.creado AT TIME ZONE 'America/Santo_Domingo')::date <= ${dia}
     ORDER BY t.hasta, t.hora NULLS LAST, t.creado`;
  // Lo primero que pasó después de ese día dice cómo estaba al terminarlo.
  const despues = new Map((await tx<{ tarea_id: string; estado_antes: string; desde_antes: string; hasta_antes: string }[]>`
    SELECT DISTINCT ON (m.tarea_id) m.tarea_id, m.estado_antes, to_char(m.desde_antes, 'YYYY-MM-DD') AS desde_antes, to_char(m.hasta_antes, 'YYYY-MM-DD') AS hasta_antes
      FROM tarea_movimientos m WHERE m.firma_id = ${firmaId} AND m.fecha > ${dia} ORDER BY m.tarea_id, m.creado`).map((m) => [m.tarea_id, m]));
  const r: ReporteDia = { realizado: [], pendiente: [], espera: [], movido: [] };
  const corta = (f: FilaReporte): FilaReporte => ({ id: f.id, titulo: f.titulo, cliente: f.cliente, comentario: f.comentario });
  for (const f of filas) {
    if ((f.cancelada || f.descartada) && f.hecha_dia! <= dia) continue;
    if (f.estado === "hecha" && f.hecha_dia === dia) { r.realizado.push(corta(f)); continue; }
    // El cronograma solo cuenta cuando se realiza; lo que otra persona tiene no es pendiente de esta.
    if (f.tipo === "cronograma" || f.responsable_id !== personaId || (f.estado === "hecha" && f.hecha_dia! <= dia)) continue;
    const antes = despues.get(f.id);
    let estado = antes?.estado_antes ?? f.estado;
    if (estado === "hecha") estado = "pendiente";
    const desde = antes?.desde_antes ?? f.desde;
    // Lo que estaba en espera y ya llegó su día cuenta como pendiente, igual que arriba en la agenda.
    if (estado === "en_espera" && desde > dia) r.espera.push({ ...corta(f), hasta: antes?.hasta_antes ?? desde });
    else if (desde <= dia) r.pendiente.push({ ...corta(f), ...(estado === "en_proceso" ? { extra: "en proceso" } : {}) });
  }
  r.movido = [...await tx<(FilaReporte & { de: string; a: string })[]>`
    SELECT t.id, t.titulo, e.nombre AS cliente, m.comentario, to_char(m.hasta_antes, 'YYYY-MM-DD') AS de, to_char(m.hasta, 'YYYY-MM-DD') AS a
      FROM tarea_movimientos m JOIN tareas t ON t.id = m.tarea_id LEFT JOIN empresas e ON e.id = t.empresa_id
     WHERE m.firma_id = ${firmaId} AND m.fecha = ${dia} AND m.que = 'movida' AND (t.responsable_id = ${personaId} OR m.usuario_id = ${personaId})
     ORDER BY m.creado`];
  return r;
}

// Los cobros que la persona dio por seguidos ese día (se corre con la empresa que factura).
export const cobrosHechos = (tx: Tx, personaId: string, dia: string) => tx<FilaReporte[]>`
  SELECT n.id, 'Seguimiento de cobro' AS titulo, c.nombre AS cliente, n.nota AS comentario
    FROM notas_cobro n JOIN clientes c ON c.id = n.cliente_id
   WHERE n.empresa_id = empresa_actual() AND n.hecha_por = ${personaId} AND n.seguimiento IS NOT NULL
     AND (n.hecha_en AT TIME ZONE 'America/Santo_Domingo')::date = ${dia}
   ORDER BY n.hecha_en`;

// Cuántas tareas del cronograma tiene la persona sin hacer a la fecha (se ven en «Tareas del mes»).
export async function delCronograma(tx: Tx, firmaId: string, personaId: string, hoy: string): Promise<number> {
  const [{ n }] = await tx<{ n: number }[]>`
    SELECT count(*)::int AS n FROM tareas t
     WHERE t.firma_id = ${firmaId} AND t.responsable_id = ${personaId} AND t.tipo = 'cronograma' AND t.estado <> 'hecha' AND t.desde <= ${hoy}
       AND t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta)`;
  return n;
}

// Las alertas de la propia agenda (campana «Pendientes»): lo de hoy y lo que viene de antes. Las entregas ya avisan desde los trámites.
export function avisosDeAgenda(firmaId: string, items: Pendiente[], hoy: string, feriados: Set<string>) {
  const a = repartirAgenda(items.filter((p) => p.tipo !== "entrega"), hoy, hoy, feriados);
  return [...a.deAntes, ...a.deHoy].map((p) => ({
    tipo: "agenda", nivel: (p.hasta < hoy ? "urgente" : "aviso") as "urgente" | "aviso",
    texto: `${p.estado === "en_espera" ? "Volver a ver: " : ""}${p.titulo}${p.hasta < hoy ? ` · viene del ${verFecha(p.hasta)}` : ""}`,
    enlace: `/firma/${firmaId}/mi-agenda`, clienteId: p.empresa_id ?? "", cliente: p.cliente ?? "Mi agenda",
  }));
}
