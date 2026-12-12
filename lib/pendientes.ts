import { avisosDeCobro, avisosDeDeudas, avisosDeFacturacion, avisosDeMiAgenda } from "./cobranza-acceso.ts";
import { conUsuario, db } from "./db.ts";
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
  let deClientes: Pendiente[] = alertas.map((a) => ({ tipo: a.tipo, nivel: a.nivel, texto: a.texto, enlace: a.enlace, orden: a.orden, clienteId: a.cliente.id, cliente: a.cliente.nombre }));
  if (!administrador) {
    const suyos = await conUsuario(usuarioId, async (tx) => {
      const ids: string[] = [];
      for (const c of clientes) {
        await tx`SELECT set_config('app.empresa_id', ${c.id}, true)`;
        ids.push(...(await tx<{ id: string }[]>`SELECT id FROM tramites WHERE empresa_id = ${c.id} AND responsable_id = ${usuarioId}`).map((r) => r.id));
      }
      return ids;
    });
    deClientes = deClientes.filter((a) => a.tipo === "tramite" && suyos.some((id) => a.enlace.endsWith(`/${id}`)));
  }
  const todos: Pendiente[] = [
    ...deClientes, ...[...cobros, ...facturacion, ...deudas, ...mia].map((a) => ({ ...a, orden: ("orden" in a && typeof a.orden === "string" && a.orden) || hoy })),
    ...normas.map((n) => ({ tipo: "normas", nivel: n.nivel, texto: n.texto, enlace: n.enlace, orden: hoy, clienteId: firmaId, cliente: "Normas y tasas" })),
  ];
  const hechos = new Set((await db()<{ clave: string }[]>`SELECT clave FROM pendientes_terminados WHERE firma_id = ${firmaId}`).map((r) => r.clave));
  return todos.filter((a) => !hechos.has(claveDe(a))).sort((x, y) => Number(y.nivel === "urgente") - Number(x.nivel === "urgente") || x.orden.localeCompare(y.orden));
}
