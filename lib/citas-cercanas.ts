import { conEmpresa } from "./db.ts";

// Citas programadas de hoy y de mañana en los clientes que la persona ve, para avisarle en el Inicio de la firma.
export async function citasCercanas(clientes: { id: string; nombre: string }[], hoy: string) {
  const todas = await Promise.all(clientes.map(async (c) => (await conEmpresa(c.id, (tx) => tx<{ id: string; titulo: string; fecha: string; hora: string }[]>`
    SELECT id, titulo, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(hora, 'HH24:MI') AS hora FROM citas
     WHERE empresa_id = ${c.id} AND estado = 'programada' AND fecha BETWEEN ${hoy}::date AND ${hoy}::date + 1`))
    .map((x) => ({ ...x, cliente: c.nombre }))));
  return todas.flat().sort((a, b) => `${a.fecha} ${a.hora}`.localeCompare(`${b.fecha} ${b.hora}`));
}
