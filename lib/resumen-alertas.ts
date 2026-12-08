import { avisosDeCobro, avisosDeDeudas, avisosDeFacturacion, avisosDeMiAgenda } from "./cobranza-acceso.ts";
import { alertasDeFirma, clientesDeFirma } from "./firma.ts";
import { generarDeFirma } from "./generar-igualas.ts";
import { resumir, type ResumenAlertas } from "./alertas-resumen.ts";
import { hoyISO } from "./montos.ts";
import { avisosNormasDeFirma } from "./normas.ts";

// Calcular las alertas de todos los clientes cuesta, así que cada persona las recibe de una copia de hasta dos minutos; las alertas se
// resuelven solas cuando se arregla lo que avisan.
const VIGENCIA_MS = 120_000;
const copia = new Map<string, { hasta: number; datos: ResumenAlertas }>();

export async function resumenDeAlertas(firmaId: string, usuarioId: string, administrador: boolean): Promise<ResumenAlertas> {
  const clave = `${usuarioId}:${firmaId}`;
  const guardada = copia.get(clave);
  if (guardada && guardada.hasta > Date.now()) return guardada.datos;
  const hoy = hoyISO();
  // Red de seguridad de la tarea de la madrugada: la primera vez del día se preparan las igualas. Si falla, las alertas salen igual.
  await generarDeFirma(firmaId, hoy).catch((e) => console.error("No se prepararon las igualas del día", e));
  const clientes = (await clientesDeFirma(firmaId, usuarioId, administrador)).filter((c) => !c.propia);
  const [alertas, normas, cobros, facturacion, deudas, mia] = await Promise.all([alertasDeFirma(clientes, hoy), avisosNormasDeFirma(firmaId, hoy, usuarioId, administrador),
    avisosDeCobro(firmaId, usuarioId, administrador, hoy), avisosDeFacturacion(firmaId, usuarioId, administrador, hoy), avisosDeDeudas(firmaId, usuarioId, hoy), avisosDeMiAgenda(firmaId, usuarioId, hoy)]);
  const datos = resumir([
    ...alertas.map((a) => ({ tipo: a.tipo, nivel: a.nivel, texto: a.texto, enlace: a.enlace, cliente: a.cliente.nombre })),
    // Los seguimientos de cobro y la facturación mensual son de la empresa que factura, que no entra en las alertas de los clientes.
    ...cobros,
    ...facturacion,
    ...deudas,
    ...mia,
    ...normas.map((n) => ({ tipo: "normas", nivel: n.nivel, texto: n.texto, enlace: n.enlace, cliente: "Normas y tasas" })),
  ]);
  copia.set(clave, { hasta: Date.now() + VIGENCIA_MS, datos });
  if (copia.size > 500) for (const [k, v] of copia) if (v.hasta < Date.now()) copia.delete(k);
  return datos;
}
