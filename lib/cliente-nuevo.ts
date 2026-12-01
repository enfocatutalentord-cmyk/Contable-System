import { ErrorContable } from "./asientos.ts";
import type { Condiciones } from "./condiciones.ts";
import { guardarCondiciones, leerCondiciones } from "./condiciones.ts";
import { conEmpresa, conEmpresas, db } from "./db.ts";
import { crearEmpresa, leerFicha, type Ficha } from "./empresas.ts";
import { abrirConstitucion } from "./tramites.ts";

// El alta de un cliente con todos sus datos, la misma desde «Nuevo cliente» y desde un trámite nuevo (pendiente del plan «Rediseño por menú»).

export const PREFIJO_FICHA = "cli_";

// La ficha escrita dentro de otro formulario (sus campos van con el prefijo para no chocar con los de ese formulario) y, si quien lo crea es
// administradora, las condiciones. Devuelve un mensaje si algo no es válido: así se revisa todo antes de crear nada.
export function leerClienteCompleto(fd: FormData, administrador: boolean, hoy: string): { ficha: Ficha; condiciones: Condiciones | null } | string {
  const suyos = new FormData();
  for (const [k, v] of fd.entries()) if (k.startsWith(PREFIJO_FICHA)) suyos.append(k.slice(PREFIJO_FICHA.length), v);
  const ficha = leerFicha(suyos);
  if (typeof ficha === "string") return ficha;
  // Las condiciones llevan precios: las pone la administración.
  const condiciones = administrador ? leerCondiciones(fd, hoy) : null;
  if (typeof condiciones === "string") return condiciones;
  return { ficha, condiciones };
}

export async function crearClienteCompleto(d: {
  firmaId: string; usuarioId: string; administrador: boolean; propiaId: string | null; ficha: Ficha; condiciones: Condiciones | null;
}): Promise<string> {
  if (d.condiciones?.iguala && !d.propiaId) throw new ErrorContable("Para guardar la iguala primero hay que elegir la empresa que factura, en Contabilidad.");
  const id = await crearEmpresa({ firmaId: d.firmaId, usuarioId: d.usuarioId, ficha: d.ficha });
  // En constitución: se abre la lista de pasos (nombre provisional, sin RNC hasta que ONAPI y la DGII aprueben).
  if (d.ficha.provisional) await conEmpresa(id, (tx) => abrirConstitucion(tx, id));
  if (d.condiciones) {
    const condiciones = d.condiciones;
    await conEmpresas((tx, en) => guardarCondiciones(tx, en, { clienteEmpresaId: id, propiaId: d.propiaId, condiciones }));
  }
  // Quien lo crea sin ser administradora queda como responsable y, si trabaja con clientes elegidos, con este en su lista.
  if (!d.administrador) {
    await db()`UPDATE empresas SET responsable_id = COALESCE(responsable_id, ${d.usuarioId}) WHERE id = ${id}`;
    await db()`UPDATE miembros_firma SET clientes = array_append(clientes, ${id}::uuid)
                WHERE firma_id = ${d.firmaId} AND usuario_id = ${d.usuarioId} AND alcance = 'elegidos' AND NOT (${id}::uuid = ANY (clientes))`;
  }
  return id;
}
