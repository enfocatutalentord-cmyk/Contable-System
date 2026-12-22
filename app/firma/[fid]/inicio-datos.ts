import "server-only";
import { db } from "@/lib/db";
import { estadoDe } from "@/lib/agenda-estado";
import { categoriaDeAviso, fechaDeAviso, sinRepetir, type Item } from "@/lib/inicio-tarjetas";
import { entradasDeAgenda, type Entrada } from "@/lib/mi-agenda";
import { pendientesDeUsuario } from "@/lib/pendientes";
import { claveDe } from "@/lib/pendientes-reglas";

// Todo lo que requiere atención, en una sola lista: los avisos del sistema, la agenda (pendientes, citas, pasos y entregas) y las tareas
// del cronograma. La administradora ve lo de todos; cada quien, solo lo suyo. «Marcar hecho» en un lado se ve en el otro porque son los mismos datos.
export async function pendientesDelInicio(q: { firmaId: string; usuarioId: string; administrador: boolean; empresas: string[]; personas: { id: string; nombre: string }[]; hoy: string }) {
  const { firmaId, usuarioId, administrador, empresas, personas, hoy } = q;
  const hasta = new Date(Date.parse(`${hoy}T00:00:00Z`) + 14 * 86400000).toISOString().slice(0, 10);
  const [avisos, entradas, cronograma] = await Promise.all([
    pendientesDeUsuario(firmaId, usuarioId, administrador, hoy),
    entradasDeAgenda({ firmaId, persona: administrador ? null : usuarioId, empresas, desde: hoy, hasta: hoy }),
    db()<{ id: string; titulo: string; desde: string; hasta: string; cliente: string | null; responsable_id: string | null }[]>`
      SELECT t.id, t.titulo, to_char(t.desde, 'YYYY-MM-DD') AS desde, to_char(t.hasta, 'YYYY-MM-DD') AS hasta, e.nombre AS cliente, t.responsable_id
        FROM tareas t LEFT JOIN empresas e ON e.id = t.empresa_id
       WHERE t.firma_id = ${firmaId} AND t.tipo = 'cronograma' AND NOT t.cancelada AND t.estado <> 'hecha' AND t.desde <= ${hasta}
         AND t.hasta >= COALESCE((SELECT fecha_arranque FROM firmas WHERE id = ${firmaId}), t.hasta)
         AND (${administrador} OR t.responsable_id = ${usuarioId})`,
  ]);
  const nombre = new Map(personas.map((p) => [p.id, p.nombre]));
  const deQuien = new Map<string, string>(); // el responsable de cada trámite o solicitud, por su dirección
  const items: Item[] = [];
  for (const a of avisos) {
    if (a.responsableId) deQuien.set(a.enlace, a.responsableId);
    if (a.tipo === "agenda" || a.tipo === "cita") continue; // la agenda entra abajo, cosa por cosa
    items.push({ id: claveDe(a), categoria: categoriaDeAviso(a), texto: a.texto, cliente: a.cliente, fecha: fechaDeAviso(a, hoy), enEspera: false,
      responsableId: a.responsableId ?? null, responsable: a.responsableId ? nombre.get(a.responsableId) ?? null : null, enlace: a.enlace, fuente: "aviso", ref: claveDe(a) });
  }
  const abiertas = new Map<string, Entrada>();
  for (const x of entradas) {
    if (x.hecha || x.clase === "cobro" || x.tipo === "cronograma") continue; // las del mes entran con las tareas, abajo
    abiertas.set(x.id, x);
    const espera = estadoDe(x, hoy) === "espera";
    const porEnlace = x.enlace ? deQuien.get(x.enlace) : undefined;
    const responsableId = x.personaId || porEnlace || personas.find((p) => p.nombre === x.persona)?.id || null;
    items.push({ id: x.id, categoria: x.clase === "trabajo" ? "tramites" : "tareas", texto: x.clase === "cita" ? `Cita${x.hora ? ` a las ${x.hora}` : ""} · ${x.titulo}` : x.titulo,
      cliente: x.cliente ?? "La firma", fecha: espera ? x.desde : x.hasta, enEspera: espera, responsableId, responsable: x.persona ?? (responsableId ? nombre.get(responsableId) ?? null : null),
      enlace: x.enlace, fuente: "agenda", ref: x.id });
  }
  for (const t of cronograma) {
    items.push({ id: t.id, categoria: "tareas", texto: t.titulo, cliente: t.cliente ?? "La firma", fecha: t.hasta < hoy || t.desde > hoy ? t.hasta : hoy, enEspera: false,
      responsableId: t.responsable_id, responsable: t.responsable_id ? nombre.get(t.responsable_id) ?? null : null, enlace: null, fuente: "cronograma", ref: t.id });
  }
  return { items: sinRepetir(items), abiertas };
}
