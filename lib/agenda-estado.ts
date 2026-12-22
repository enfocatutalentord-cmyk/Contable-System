// El estado de cada cosa de la agenda y en qué día se ve (rediseño del 21-dic-2026). Sin base de datos: con esto los números de arriba
// siempre cuadran con las líneas de abajo.

export type EstadoAgenda = "atrasado" | "pendiente" | "espera" | "realizado";
export const ESTADOS_AGENDA: Record<EstadoAgenda, string> = { atrasado: "Atrasado", pendiente: "Pendiente", espera: "En espera", realizado: "Realizado" };

export type Fechado = {
  desde: string; hasta: string; hecha: string | null; // día en que se dio por hecho
  enEspera: boolean;
};

export function estadoDe(x: Fechado, hoy: string): EstadoAgenda {
  if (x.hecha) return "realizado";
  if (x.enEspera && x.desde > hoy) return "espera";
  return x.hasta < hoy ? "atrasado" : "pendiente";
}

// En qué casilla del calendario cae: lo hecho, el día que se hizo; lo que espera, el día en que vuelve; lo demás, el día que vence.
export const fechaEnCalendario = (x: Fechado, hoy: string) => x.hecha ?? (estadoDe(x, hoy) === "espera" ? x.desde : x.hasta);

// Lo que se ve al abrir un día. Hoy: todo lo que toca o viene de antes, lo que está en espera y lo hecho hoy.
export function seVeEl(x: Fechado, dia: string, hoy: string): boolean {
  if (x.hecha) return x.hecha === dia;
  const estado = estadoDe(x, hoy);
  if (dia === hoy) return estado === "espera" || x.desde <= hoy;
  if (estado === "espera") return x.desde === dia;
  return dia > hoy ? x.desde <= dia && x.hasta >= dia : x.hasta === dia;
}
