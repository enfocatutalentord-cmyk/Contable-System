import { conEmpresa } from "./db";
import { armarEstados, estadoManualDe, tablaEstados } from "./estados-manuales";
import { aPdf, aXlsx } from "./exportar";
import { membreteDe } from "./membrete";

// El documento en PDF o Excel, con el logo y los datos del cliente. No sale si el estado no cuadra.
export async function archivoEstados(empresa: { id: string; nombre: string; rnc: string | null }, usuario: string, desde: string, hasta: string, formato: "pdf" | "xlsx") {
  const { guardado, membrete } = await conEmpresa(empresa.id, async (tx) => ({ guardado: await estadoManualDe(tx, desde, hasta), membrete: await membreteDe(tx, empresa.id) }));
  if (!Object.keys(guardado.montos).length) return "Primero escribe y guarda los montos.";
  if (armarEstados(guardado.montos).diferencia !== 0n) return "El estado no cuadra todavía: revisa los montos antes de generar el documento.";
  const ahora = new Date().toLocaleString("es-DO", { timeZone: "America/Santo_Domingo" });
  const tabla = { ...tablaEstados(guardado.montos, { desde, hasta, empresa: empresa.nombre + (empresa.rnc ? ` · RNC ${empresa.rnc}` : ""), notas: guardado.notas, preparadoPor: usuario, generado: `Generado el ${ahora}` }), membrete };
  const datos = new Uint8Array(formato === "pdf" ? await aPdf(tabla) : await aXlsx(tabla));
  return { nombre: `Estados_financieros_${empresa.rnc ?? "cliente"}_${hasta.replaceAll("-", "")}.${formato}`, datos };
}
