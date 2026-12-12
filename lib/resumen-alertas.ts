import { resumir, type ResumenAlertas } from "./alertas-resumen.ts";
import { generarDeFirma } from "./generar-igualas.ts";
import { hoyISO } from "./montos.ts";
import { pendientesDeUsuario } from "./pendientes.ts";

// Calcular las alertas de todos los clientes cuesta, así que cada persona las recibe de una copia de hasta dos minutos; después de guardar
// algo se pide una nueva («fresco»), para que lo hecho desaparezca al momento.
const VIGENCIA_MS = 120_000;
const copia = new Map<string, { hasta: number; datos: ResumenAlertas }>();

export async function resumenDeAlertas(firmaId: string, usuarioId: string, administrador: boolean, fresco = false): Promise<ResumenAlertas> {
  const clave = `${usuarioId}:${firmaId}`;
  const guardada = copia.get(clave);
  if (!fresco && guardada && guardada.hasta > Date.now()) return guardada.datos;
  const hoy = hoyISO();
  // Red de seguridad de la tarea de la madrugada: la primera vez del día se preparan las igualas. Si falla, las alertas salen igual.
  await generarDeFirma(firmaId, hoy).catch((e) => console.error("No se prepararon las igualas del día", e));
  const datos = resumir(await pendientesDeUsuario(firmaId, usuarioId, administrador, hoy), hoy);
  copia.set(clave, { hasta: Date.now() + VIGENCIA_MS, datos });
  if (copia.size > 500) for (const [k, v] of copia) if (v.hasta < Date.now()) copia.delete(k);
  return datos;
}
