import "server-only";
import { notFound } from "next/navigation";
import { accesoFirma, soloCliente } from "@/lib/acceso";
import { seguimientos } from "@/lib/cobranza";
import { propiaConCobros } from "@/lib/cobranza-acceso";
import { conEmpresa } from "@/lib/db";
import { clientesDeFirma, equipoDe } from "@/lib/firma";
import { adjuntosDe } from "@/lib/adjuntos-agenda";
import { cuentasPorConciliar } from "@/lib/conciliar";
import { historialDe, type Entrada } from "@/lib/mi-agenda";
import { hoyISO } from "@/lib/montos";
import { auxiliarDe } from "@/lib/responsables";

export const esDia = (v: string | undefined) => /^\d{4}-\d{2}-\d{2}$/.test(v ?? "") && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

// Lo común a las pantallas de la agenda. La agenda es del equipo: un usuario de cliente no entra.
export async function base(fid: string, soloAdmin = false) {
  const { firma, usuario } = await accesoFirma(fid, soloAdmin);
  if (await soloCliente(fid, usuario.id)) notFound();
  const [todos, personas, propia] = await Promise.all([
    clientesDeFirma(fid, usuario.id, firma.administrador), equipoDe(fid), propiaConCobros(fid, usuario.id, firma.administrador),
  ]);
  const activos = todos.filter((c) => c.estado_cliente !== "retirado");
  return {
    firma, usuario, propia, hoy: hoyISO(), empresas: activos.map((c) => c.id),
    // «Todos los usuarios pueden asignar agenda»: a cualquiera del equipo. Primero la propia persona.
    personas: [...personas].sort((a, b) => Number(b.id === usuario.id) - Number(a.id === usuario.id)),
    clientes: activos.filter((c) => !c.propia).map((c) => ({ id: c.id, nombre: c.nombre })),
  };
}

export async function fichas(fid: string, entradas: Entrada[]) {
  const tareas = entradas.filter((x) => x.clase === "tarea").map((x) => x.id);
  const [historial, archivos] = await Promise.all([historialDe(fid, tareas), adjuntosDe(fid, [...tareas, ...entradas.filter((x) => x.clase === "cita").map((x) => x.id)])]);
  return { historial, archivos };
}

// Los seguimientos de cobro salen en la agenda de quien anotó la nota y en la de la auxiliar (si quien mira puede ver los cobros).
export async function cobrosDe(fid: string, propia: string | null, persona: string, hoy: string, desde: string, hasta: string): Promise<Entrada[]> {
  if (!propia) return [];
  const [auxiliar, lista] = await Promise.all([auxiliarDe(fid), conEmpresa(propia, (tx) => seguimientos(tx, hoy, desde, hasta))]);
  return lista.filter((s) => s.abierto && (persona === auxiliar?.id || s.creadoPor === persona)).map((s): Entrada => ({
    id: s.id, clase: "cobro", tipo: "cobro", estadoBase: "pendiente", titulo: s.promesa ? "Cobro · prometió pagar" : "Seguimiento de cobro", desde: s.fecha, hasta: s.fecha,
    hecha: null, enEspera: false, empresaId: s.clienteId, cliente: s.cliente, hora: null, fin: null, personaId: persona, persona: null, creadoPor: s.creadoPor, creador: null,
    contacto: null, telefono: null, detalle: s.nota, comentario: null, enlace: `/e/${propia}/cxc/lista?cliente=${s.clienteId}`, lugar: null, recordatorio: null, descartada: false,
  }));
}

// «Toca conciliar»: en la agenda de quien administra y ve el negocio, el día desde el que ya se puede (fase 2, entrega 7).
export async function conciliacionesDe(fid: string, empresaId: string | null, persona: string, hoy: string, desde: string, hasta: string): Promise<Entrada[]> {
  if (!empresaId) return [];
  const cuentas = await conEmpresa(empresaId, (tx) => cuentasPorConciliar(tx, hoy));
  return cuentas.filter((c) => c.toca && (c.atrasada || (c.toca >= desde && c.toca <= hasta))).map((c): Entrada => ({
    id: `conciliar-${c.id}`, clase: "trabajo", tipo: "conciliacion", estadoBase: "pendiente", titulo: `Conciliar ${c.nombre}`, desde: c.toca!, hasta: c.toca!,
    hecha: null, enEspera: false, empresaId: null, cliente: c.banco, hora: null, fin: null, personaId: persona, persona: null, creadoPor: null, creador: null,
    contacto: null, telefono: null, detalle: null, comentario: null, enlace: `/firma/${fid}/empire/conciliar/${c.id}`, lugar: null, recordatorio: null, descartada: false,
  }));
}
