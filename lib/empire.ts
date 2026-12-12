import { conUsuario } from "./db.ts";
import { prepararEmpresaPropia } from "./empresa-propia.ts";
import { crearEmpresa, leerFicha } from "./empresas.ts";

// Empire es la empresa matriz: la firma misma, la que factura a todos los clientes (ajustes del 11-dic-2026). Nadie la elige: se
// reconoce por el RNC de la firma y, si todavía no existe, se crea con su catálogo. Si la firma ya tiene una marcada, no se toca.
export async function asegurarEmpire(firmaId: string, usuarioId: string): Promise<string | null> {
  return conUsuario(usuarioId, async (tx) => {
    // Dos pantallas abiertas a la vez no deben crear dos Empire.
    await tx`SELECT pg_advisory_xact_lock(hashtext(${firmaId}))`;
    const [f] = await tx<{ nombre: string; rnc: string | null; propia: string | null }[]>`
      SELECT nombre, rnc, empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
    if (!f) return null;
    if (f.propia) return f.propia;
    const rnc = (f.rnc ?? "").replace(/\D/g, "");
    if (rnc.length !== 9) return null;
    const [ya] = await tx<{ id: string }[]>`SELECT id FROM empresas WHERE firma_id = ${firmaId} AND regexp_replace(coalesce(rnc, ''), '\D', '', 'g') = ${rnc} ORDER BY contabilidad_propia DESC LIMIT 1`;
    let id = ya?.id;
    if (!id) {
      const fd = new FormData();
      fd.set("nombre", f.nombre);
      fd.set("tipo_identificacion", "rnc");
      fd.set("rnc", rnc);
      const ficha = leerFicha(fd);
      if (typeof ficha === "string") return null;
      id = await crearEmpresa({ firmaId, usuarioId, ficha }, tx);
    }
    await tx`UPDATE empresas SET contabilidad_propia = true, lleva_contabilidad = true WHERE id = ${id} AND firma_id = ${firmaId}`;
    await tx`UPDATE firmas SET empresa_propia_id = ${id} WHERE id = ${firmaId}`;
    await tx`SELECT set_config('app.empresa_id', ${id}, true)`;
    await tx`SET LOCAL ROLE contable_app`;
    await prepararEmpresaPropia(tx, id);
    return id;
  });
}
