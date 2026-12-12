// El Inicio como tablero de atención (12-dic-2026): una tarjeta por cada clase de pendiente que necesita atención (lo que está en cero no sale); al
// tocarla se abre la lista. Parte pura, para probarla.
import { GRUPOS_PENDIENTES, grupoDePendiente, paraHoy, type Pendiente } from "./pendientes-reglas.ts";

export type Tarjeta = { clave: string; titulo: string; total: number; detalle: string };

// Solo lo de hoy y lo vencido necesita atención; lo demás («después») se ve aparte, sin tarjeta.
export function listaDe(clave: string, pendientes: Pendiente[], hoy: string): Pendiente[] {
  if (clave === "despues") return pendientes.filter((a) => !paraHoy(a, hoy));
  return pendientes.filter((a) => paraHoy(a, hoy) && grupoDePendiente(a.tipo, a.texto) === clave);
}

export function tarjetasDe(pendientes: Pendiente[], hoy: string): Tarjeta[] {
  return GRUPOS_PENDIENTES.map(({ clave, titulo }) => {
    const total = listaDe(clave, pendientes, hoy).length;
    return { clave, titulo, total, detalle: "Para hoy o vencido" };
  }).filter((t) => t.total > 0);
}

// «Sábado, 12 de diciembre» y el saludo según la hora de República Dominicana.
export function saludoDe(ahora: Date, nombre: string): { fecha: string; saludo: string } {
  const zona = "America/Santo_Domingo";
  const fecha = new Intl.DateTimeFormat("es-DO", { timeZone: zona, weekday: "long", day: "numeric", month: "long" }).format(ahora);
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: zona, hour: "2-digit", hourCycle: "h23" }).format(ahora));
  const parte = hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches";
  return { fecha: fecha.charAt(0).toUpperCase() + fecha.slice(1), saludo: `${parte}, ${nombre.trim().split(/\s+/)[0]}` };
}
