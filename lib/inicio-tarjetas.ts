// El Inicio como tablero de atención (12-dic-2026): una tarjeta por cada clase de pendiente, con cuántos hay; al tocarla se abre la
// lista. Parte pura, para probarla.
import { GRUPOS_PENDIENTES, grupoDePendiente, paraHoy, type Pendiente } from "./pendientes-reglas.ts";

export type Tarjeta = { clave: string; titulo: string; total: number; detalle: string; atencion: boolean };

const EN_CALMA: Record<string, string> = {
  hoy: "Nada vence hoy", formalizacion: "Clientes al día", pedir: "Nada que pedir", cobros: "Sin cobros pendientes", agenda: "Sin nada agendado",
  tramites: "Sin pendientes", impuestos: "Impuestos al día", otros: "Sin pendientes",
};

export function listaDe(clave: string, pendientes: Pendiente[], hoy: string): Pendiente[] {
  return pendientes.filter((a) => clave === "hoy" ? paraHoy(a, hoy) : grupoDePendiente(a.tipo, a.texto) === clave);
}

export function tarjetasDe(pendientes: Pendiente[], hoy: string): Tarjeta[] {
  return [{ clave: "hoy", titulo: "Para hoy o vencido" }, ...GRUPOS_PENDIENTES].map(({ clave, titulo }) => {
    const lista = listaDe(clave, pendientes, hoy);
    const u = clave === "hoy" ? lista.length : lista.filter((a) => paraHoy(a, hoy)).length;
    const detalle = !lista.length ? EN_CALMA[clave] : clave === "hoy" ? "Empieza por aquí" : u ? `${u} para hoy o vencido${u === 1 ? "" : "s"}` : "Nada vence hoy";
    return { clave, titulo, total: lista.length, detalle, atencion: u > 0 };
  }).filter((t) => t.clave !== "otros" || t.total > 0);
}

// «Sábado, 12 de diciembre» y el saludo según la hora de República Dominicana.
export function saludoDe(ahora: Date, nombre: string): { fecha: string; saludo: string } {
  const zona = "America/Santo_Domingo";
  const fecha = new Intl.DateTimeFormat("es-DO", { timeZone: zona, weekday: "long", day: "numeric", month: "long" }).format(ahora);
  const hora = Number(new Intl.DateTimeFormat("en-US", { timeZone: zona, hour: "2-digit", hourCycle: "h23" }).format(ahora));
  const parte = hora < 12 ? "Buenos días" : hora < 19 ? "Buenas tardes" : "Buenas noches";
  return { fecha: fecha.charAt(0).toUpperCase() + fecha.slice(1), saludo: `${parte}, ${nombre.trim().split(/\s+/)[0]}` };
}
