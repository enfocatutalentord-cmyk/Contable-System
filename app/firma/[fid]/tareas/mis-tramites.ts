import { conEmpresa } from "@/lib/db";
import { clientesDeFirma } from "@/lib/firma";

export type PasoMio = { empresa: string; cliente: string; tramite: string; nombre: string; paso: string; vence: string; espera: boolean };

// Los pasos que tocan (atrasados o de los próximos 5 días) en los trámites abiertos donde la persona es responsable.
export async function misPasosDeTramite(firmaId: string, usuarioId: string, administrador: boolean, hoy: string): Promise<PasoMio[]> {
  const clientes = await clientesDeFirma(firmaId, usuarioId, administrador);
  const listas = await Promise.all(clientes.map((c) => conEmpresa(c.id, async (tx) => (await tx<{ tramite: string; nombre: string; paso: string; vence: string; espera: boolean }[]>`
    SELECT t.id AS tramite, t.tipo AS nombre, p.texto AS paso, to_char(p.vence, 'YYYY-MM-DD') AS vence, p.estado = 'espera_cliente' AS espera
      FROM pendientes_tramite p JOIN tramites t ON t.id = p.tramite_id
     WHERE t.estado = 'abierto' AND COALESCE(p.responsable_id, t.responsable_id) = ${usuarioId} AND NOT p.hecho AND p.vence <= ${hoy}::date + 5`)
    .map((x) => ({ ...x, empresa: c.id, cliente: c.nombre })))));
  return listas.flat().sort((a, b) => a.vence.localeCompare(b.vence) || a.cliente.localeCompare(b.cliente));
}
