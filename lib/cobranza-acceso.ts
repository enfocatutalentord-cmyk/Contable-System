import { pestanasDePropia } from "./acceso.ts";
import { avisosDeAgenda, pendientesDe } from "./agenda-auxiliar.ts";
import { alertasDeIgualas } from "./alertas.ts";
import { arranqueDeEmpresa } from "./arranque.ts";
import { seguimientos, type Seguimiento } from "./cobranza.ts";
import { avisosDeCuotas, DIAS_AVISO_CUOTA } from "./cuotas.ts";
import { prepararPlan } from "./plan-pagos.ts";
import { listarPendientes } from "./presupuesto-pendientes.ts";
import { conEmpresa, conUsuario, db } from "./db.ts";
import { avisosDeDescuentos } from "./descuentos.ts";
import { verFecha, verMonto } from "./montos.ts";
import { listarDeudas } from "./presupuesto-metas.ts";
import { avisosDeSuspension, esQuienAutoriza } from "./suspensiones.ts";
import { puedeVer } from "./pestanas.ts";
import { feriadosDe } from "./tramites.ts";

// Quién ve los cobros desde las pantallas de la firma o de un cliente: quien puede abrir «Cuentas por cobrar» de la empresa que factura.
export async function propiaConCobros(firmaId: string, usuarioId: string, administrador: boolean): Promise<string | null> {
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
  if (!f?.propia) return null;
  const pestanas = await pestanasDePropia(f.propia, usuarioId, administrador);
  return pestanas !== false && puedeVer(pestanas, "/cxc") ? f.propia : null;
}

export type AvisoCobro = { tipo: "cobro" | "suspension"; nivel: "urgente" | "aviso"; texto: string; enlace: string; orden: string; clienteId: string; cliente: string };

// El día del seguimiento (y mientras siga sin hacerse) sale entre las alertas de quien cobra.
export const avisoDeSeguimiento = (propiaId: string, hoy: string, s: Seguimiento): AvisoCobro => ({
  tipo: "cobro", nivel: s.fecha < hoy ? "urgente" : "aviso", orden: s.fecha, clienteId: s.clienteId, cliente: s.cliente,
  texto: `${s.promesa ? "Prometió pagar" : "Seguimiento de cobro"} ${s.fecha === hoy ? "hoy" : `el ${verFecha(s.fecha)}`}: ${s.nota.length > 90 ? `${s.nota.slice(0, 90)}…` : s.nota}`,
  enlace: `/e/${propiaId}/cxc/lista?cliente=${s.clienteId}`,
});

export async function avisosDeCobro(firmaId: string, usuarioId: string, administrador: boolean, hoy: string): Promise<AvisoCobro[]> {
  const propia = await propiaConCobros(firmaId, usuarioId, administrador);
  if (!propia) return [];
  const { pendientes, suspendidos } = await conEmpresa(propia, async (tx) => ({
    pendientes: await seguimientos(tx, hoy, hoy, hoy), suspendidos: await avisosDeSuspension(tx),
  }));
  return [
    // 3b: quien cobra ve cada cliente suspendido hasta que pague o se le quite.
    ...suspendidos.map((s): AvisoCobro => ({
      tipo: "suspension", nivel: "urgente", orden: s.desde, clienteId: s.clienteId, cliente: s.cliente, texto: s.texto,
      enlace: `/e/${propia}/cxc/lista?cliente=${s.clienteId}`,
    })),
    ...pendientes.filter((s) => s.abierto).map((s) => avisoDeSeguimiento(propia, hoy, s)),
  ];
}

// 5a: lo que cada persona tiene en su agenda para hoy o atrasado.
export async function avisosDeMiAgenda(firmaId: string, usuarioId: string, hoy: string) {
  const items = await conUsuario(usuarioId, (tx) => pendientesDe(tx, firmaId, usuarioId));
  if (!items.length) return [];
  return avisosDeAgenda(firmaId, items, hoy, await feriadosDe(firmaId));
}

// 4b: las cuotas de las deudas del negocio. Como el presupuesto, solo las ve quien autoriza.
export async function avisosDeDeudas(firmaId: string, usuarioId: string, hoy: string) {
  if (!(await esQuienAutoriza(firmaId, usuarioId))) return [];
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
  if (!f?.propia) return [];
  const propia = f.propia;
  const { deudas, pendientes } = await conEmpresa(propia, async (tx) => {
    await prepararPlan(tx, propia, usuarioId, hoy);
    return { deudas: await listarDeudas(tx, hoy), pendientes: await listarPendientes(tx) };
  });
  // Los pagos anotados o del plan avisan desde 5 días antes, igual que las cuotas.
  const limite = new Date(Date.parse(`${hoy}T00:00:00Z`) + DIAS_AVISO_CUOTA * 86400000).toISOString().slice(0, 10);
  const porPagar = pendientes.filter((g) => g.tipo === "oficina" && g.fecha <= limite).map((g) => ({
    nivel: (g.fecha < hoy ? "urgente" : "aviso") as "urgente" | "aviso", orden: g.fecha,
    texto: `${g.descripcion || g.categoria}: RD$${verMonto(g.monto)}, ${g.fecha < hoy ? `venció el ${verFecha(g.fecha)}` : g.fecha === hoy ? "vence hoy" : `vence el ${verFecha(g.fecha)}`}`,
  }));
  return [...avisosDeCuotas(deudas, hoy), ...porPagar].map((a) => ({
    ...a, tipo: "deuda", enlace: `/firma/${firmaId}/empire/presupuesto?ver=por-pagar`, clienteId: propia, cliente: "Presupuesto",
  }));
}

// Las alertas de la facturación mensual (igualas por revisar, aumentos, IR-2) viven en la empresa que factura: las ve quien puede abrir
// «Igualas» allí, en las campanas y en la pantalla de Alertas (reconstrucción 3a).
export async function avisosDeFacturacion(firmaId: string, usuarioId: string, administrador: boolean, hoy: string) {
  const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
  if (!f?.propia) return [];
  const propia = f.propia;
  const pestanas = await pestanasDePropia(propia, usuarioId, administrador);
  if (pestanas === false || !puedeVer(pestanas, "/igualas")) return [];
  const avisos = await conEmpresa(propia, async (tx) => [
    // 3c: los descuentos que esperan, solo para quien los autoriza.
    ...(await avisosDeDescuentos(tx, { firmaId, usuarioId, base: `/e/${propia}` })),
    ...(await alertasDeIgualas(tx, { hoy, base: `/e/${propia}`, arranque: await arranqueDeEmpresa(tx) })),
  ]);
  return avisos.map((a) => ({ ...a, clienteId: propia, cliente: "Facturación" }));
}
