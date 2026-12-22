import { avisosDeCobro, avisosDeDeudas, avisosDeFacturacion, avisosDeMiAgenda } from "./cobranza-acceso.ts";
import { db } from "./db.ts";
import { alertasDeFirma, clientesDeFirma } from "./firma.ts";
import { avisosNormasDeFirma } from "./normas.ts";
import { claveDe, type Pendiente } from "./pendientes-reglas.ts";

// Los pendientes de una persona: la administradora ve todos; quien no, lo que tiene asignado (su agenda, sus trámites y, si cobra,
// sus seguimientos). Sin lo que ya se marcó terminado a mano.
export async function pendientesDeUsuario(firmaId: string, usuarioId: string, administrador: boolean, hoy: string): Promise<Pendiente[]> {
  const clientes = (await clientesDeFirma(firmaId, usuarioId, administrador)).filter((c) => !c.propia);
  const [alertas, normas, cobros, facturacion, deudas, mia] = await Promise.all([
    alertasDeFirma(clientes, hoy), administrador ? avisosNormasDeFirma(firmaId, hoy, usuarioId, administrador) : [],
    avisosDeCobro(firmaId, usuarioId, administrador, hoy), avisosDeFacturacion(firmaId, usuarioId, administrador, hoy),
    avisosDeDeudas(firmaId, usuarioId, hoy), avisosDeMiAgenda(firmaId, usuarioId, hoy)]);
  // Responsable de cada aviso: el del trámite o la solicitud; si no, quien lleva al cliente.
  const ids = clientes.map((c) => c.id);
  const trabajos = await db()<{ id: string; responsable_id: string }[]>`
    SELECT id, responsable_id FROM tramites WHERE empresa_id = ANY(${ids}::uuid[]) AND responsable_id IS NOT NULL
    UNION ALL SELECT id, responsable_id FROM solicitudes WHERE empresa_id = ANY(${ids}::uuid[]) AND responsable_id IS NOT NULL`;
  const delTrabajo = new Map(trabajos.map((t) => [t.id, t.responsable_id]));
  let deClientes: Pendiente[] = alertas.map((a) => ({ tipo: a.tipo, nivel: a.nivel, texto: a.texto, enlace: a.enlace, orden: a.orden, clienteId: a.cliente.id, cliente: a.cliente.nombre,
    responsableId: delTrabajo.get(a.enlace.split(/[?#]/)[0].split("/").pop() ?? "") ?? a.cliente.responsable_id }));
  // Quien no administra ve solo lo suyo (rediseño, entrega 7).
  if (!administrador) deClientes = deClientes.filter((a) => a.responsableId === usuarioId);
  const todos: Pendiente[] = [
    ...deClientes, ...[...cobros, ...facturacion, ...deudas, ...mia].map((a) => ({ ...a, orden: ("orden" in a && typeof a.orden === "string" && a.orden) || hoy })),
    ...normas.map((n) => ({ tipo: "normas", nivel: n.nivel, texto: n.texto, enlace: n.enlace, orden: hoy, clienteId: firmaId, cliente: "Normas y tasas" })),
  ];
  const hechos = new Set((await db()<{ clave: string }[]>`SELECT clave FROM pendientes_terminados WHERE firma_id = ${firmaId}`).map((r) => r.clave));
  return todos.filter((a) => !hechos.has(claveDe(a))).sort((x, y) => Number(y.nivel === "urgente") - Number(x.nivel === "urgente") || x.orden.localeCompare(y.orden));
}
