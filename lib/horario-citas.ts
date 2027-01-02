// Horario de citas de la administradora (rediseño del 21-dic-2026): no se agenda fuera del horario ni encima de otra cita. Sin base de datos.

export type Franja = { desde: string; hasta: string };
export type Horario = Partial<Record<number, Franja>>; // 0 domingo … 6 sábado
export type Ocupada = { hora: string; duracion: number };
export type Bloqueo = { desde: string; hasta: string; motivo: string | null };

export const HORARIO_BASE: Horario = {
  1: { desde: "18:00", hasta: "20:00" }, 2: { desde: "18:00", hasta: "20:00" }, 3: { desde: "18:00", hasta: "20:00" }, 4: { desde: "18:00", hasta: "20:00" },
  5: { desde: "17:30", hasta: "20:00" }, 6: { desde: "09:00", hasta: "18:00" },
};

export const minutos = (hora: string) => Number(hora.slice(0, 2)) * 60 + Number(hora.slice(3, 5));
export const aHora = (m: number) => `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
const bloqueoDe = (fecha: string, bloqueos: Bloqueo[]) => bloqueos.find((b) => b.desde <= fecha && b.hasta >= fecha);

// Los espacios libres de un día: la franja del horario menos las citas que ya hay.
export function huecos(horario: Horario, fecha: string, ocupadas: Ocupada[], bloqueos: Bloqueo[] = []): Franja[] {
  const franja = horario[new Date(`${fecha}T00:00:00Z`).getUTCDay()];
  if (!franja || bloqueoDe(fecha, bloqueos)) return [];
  const libres: Franja[] = [];
  let desde = minutos(franja.desde);
  const fin = minutos(franja.hasta);
  for (const o of [...ocupadas].sort((a, b) => minutos(a.hora) - minutos(b.hora))) {
    const ini = minutos(o.hora), termina = ini + o.duracion;
    if (ini > desde && desde < fin) libres.push({ desde: aHora(desde), hasta: aHora(Math.min(ini, fin)) });
    desde = Math.max(desde, termina);
  }
  if (desde < fin) libres.push({ desde: aHora(desde), hasta: aHora(fin) });
  return libres;
}

// Las horas en que empieza una cita de esa duración y cabe: de la hora de apertura, una detrás de otra.
export function turnos(horario: Horario, fecha: string, duracion: number, ocupadas: Ocupada[], bloqueos: Bloqueo[] = []): string[] {
  const franja = horario[new Date(`${fecha}T00:00:00Z`).getUTCDay()];
  if (!franja) return [];
  const horas: string[] = [];
  for (let m = minutos(franja.desde); m + duracion <= minutos(franja.hasta); m += duracion) {
    if (!porQueNo(horario, fecha, aHora(m), duracion, ocupadas, bloqueos)) horas.push(aHora(m));
  }
  return horas;
}

// Devuelve por qué no se puede agendar, o null si cabe.
export function porQueNo(horario: Horario, fecha: string, hora: string, duracion: number, ocupadas: Ocupada[], bloqueos: Bloqueo[] = []): string | null {
  const b = bloqueoDe(fecha, bloqueos);
  if (b) return `Ese día no hay citas${b.motivo ? ` (${b.motivo})` : ""}.`;
  const franja = horario[new Date(`${fecha}T00:00:00Z`).getUTCDay()];
  if (!franja) return "Ese día de la semana no hay citas.";
  const ini = minutos(hora), fin = ini + duracion;
  if (ini < minutos(franja.desde) || fin > minutos(franja.hasta)) return `Fuera del horario de citas de ese día (${franja.desde} a ${franja.hasta}).`;
  if (ocupadas.some((o) => ini < minutos(o.hora) + o.duracion && fin > minutos(o.hora))) return "Ya hay otra cita a esa hora.";
  return null;
}
