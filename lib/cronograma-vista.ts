import type { CronogramaTramite } from "./tramites.ts";

// Cómo se le dice al cliente el estado de cada paso (los nombres de los pasos son los del tipo de trámite, tal como están escritos).
export const ESTADO_PASO: Record<CronogramaTramite["pasos"][number]["estado"], { texto: string; tono: "ok" | "info" | "dorado" | "neutro" }> = {
  hecho: { texto: "Hecho", tono: "ok" },
  en_proceso: { texto: "En proceso", tono: "info" },
  espera_cliente: { texto: "Esperando su respuesta", tono: "dorado" },
  pendiente: { texto: "Pendiente", tono: "neutro" },
};
