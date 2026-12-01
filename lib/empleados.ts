import { cedulaValida } from "./validar-fiscal.ts";

// Rediseño por menú, entrega H: en nómina, prestaciones y cartas basta escribir la cédula del empleado; sus datos salen de la ficha del
// cliente. Puro: lo usan las pantallas en el navegador.

export const soloDigitos = (v: string | null | undefined) => (v ?? "").replace(/\D/g, "");

export type Busqueda<T> = { empleado: T | null; aviso: string | null };

export function buscarPorCedula<T extends { cedula: string | null }>(empleados: T[], escrito: string): Busqueda<T> {
  const c = soloDigitos(escrito);
  if (c.length < 11) return { empleado: null, aviso: c.length ? "Sigue escribiendo: la cédula tiene 11 números." : null };
  if (c.length > 11) return { empleado: null, aviso: "La cédula tiene 11 números." };
  const empleado = empleados.find((e) => soloDigitos(e.cedula) === c) ?? null;
  if (empleado) return { empleado, aviso: null };
  return { empleado: null, aviso: cedulaValida(c) ? "Esa cédula no está en la ficha del cliente: escribe sus datos a mano." : "Esa cédula no pasa el dígito verificador: revísala." };
}
