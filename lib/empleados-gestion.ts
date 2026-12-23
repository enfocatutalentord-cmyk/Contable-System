import type { Tx } from "./db.ts";
import { cedula as leerCedula, ErrorFicha } from "./ficha.ts";
import { soloDigitos } from "./empleados.ts";
import { leerMonto, verFecha } from "./montos.ts";

// Reconstrucción · entrega 8a: Empleados por cliente con su cronología. Cada cliente tiene su registro de los empleados que tiene (datos,
// cédula, puesto, sueldo y fecha de entrada) y la historia de cada uno. Con eso, las cartas, la nómina y las prestaciones no vuelven a pedir
// la cédula. Un empleado que se va no se borra: queda como «salió» con su fecha. La historia se anota sola en la base (trigger
// empleados_cronologia) cada vez que cambian el cargo, el sueldo o la salida; aquí solo se agregan las notas y las vacaciones.

export class ErrorEmpleado extends Error {
  code = "P0001"; // mensajeError lo muestra tal cual
}

export const TIPOS_EVENTO: Record<string, string> = {
  ingreso: "Ingreso", cargo: "Cambio de cargo", sueldo: "Cambio de sueldo", vacaciones: "Vacaciones", nota: "Nota", salida: "Salida", reingreso: "Volvió a ingresar",
};
export const MAX_EMPLEADOS = 300;

const HOY = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santo_Domingo" }).format(new Date()); // AAAA-MM-DD
const esFecha = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const texto = (fd: FormData, k: string, max = 200) => String(fd.get(k) ?? "").trim().replace(/\s+/g, " ").slice(0, max);

function fechaOpcional(fd: FormData, k: string, que: string): string | null {
  const v = texto(fd, k, 10);
  if (!v) return null;
  if (!esFecha(v)) throw new ErrorEmpleado(`${que}: la fecha no es válida.`);
  return v;
}
function fechaPasada(fd: FormData, k: string, que: string): string | null {
  const v = fechaOpcional(fd, k, que);
  if (v && v > HOY()) throw new ErrorEmpleado(`${que}: la fecha no puede ser futura.`);
  return v;
}

export type DatosEmpleado = { nombre: string; cedula: string | null; cargo: string | null; fecha_ingreso: string | null; sueldo: string | null; desde: string; motivo?: string | null };

// Lo que escribe la pantalla al agregar o editar un empleado. «desde» es la fecha desde la que vale un cambio de cargo o de sueldo (hoy si no se dice).
export function leerDatosEmpleado(fd: FormData): DatosEmpleado {
  const nombre = texto(fd, "nombre");
  if (nombre.length < 2) throw new ErrorEmpleado("Escribe el nombre del empleado.");
  let ced: string | null = null;
  try {
    ced = leerCedula(texto(fd, "cedula", 20) || null, "Cédula");
  } catch (e) {
    if (e instanceof ErrorFicha) throw new ErrorEmpleado(e.message);
    throw e;
  }
  const sueldoEscrito = texto(fd, "sueldo", 30);
  const sueldo = sueldoEscrito ? leerMonto(sueldoEscrito) : null;
  if (sueldoEscrito && sueldo === null) throw new ErrorEmpleado("Sueldo: el monto no es válido.");
  if (sueldo !== null && Number(sueldo) < 0) throw new ErrorEmpleado("Sueldo: no puede ser negativo.");
  return {
    nombre, cedula: ced, cargo: texto(fd, "cargo", 120) || null, fecha_ingreso: fechaPasada(fd, "fecha_ingreso", "Fecha de ingreso"),
    sueldo, desde: fechaPasada(fd, "desde", "Vigente desde") ?? HOY(), motivo: texto(fd, "motivo", 200) || null,
  };
}

export type Empleado = {
  id: string; nombre: string; cedula: string | null; cargo: string | null; fecha_ingreso: string | null; sueldo: string | null;
  salio: string | null; motivo_salida: string | null;
};
export type Evento = { id: string; fecha: string; tipo: string; detalle: string | null; antes: string | null; despues: string | null; quien: string | null; creado: Date };

export const listarEmpleados = (tx: Tx) => tx<Empleado[]>`
  SELECT id, nombre, cedula, cargo, to_char(fecha_ingreso, 'YYYY-MM-DD') AS fecha_ingreso, sueldo::text, to_char(salio, 'YYYY-MM-DD') AS salio, motivo_salida
    FROM empleados_empresa ORDER BY (salio IS NOT NULL), lower(nombre)`;

export const cronologiaDe = (tx: Tx, empleadoId: string) => tx<Evento[]>`
  SELECT e.id, to_char(e.fecha, 'YYYY-MM-DD') AS fecha, e.tipo, e.detalle, e.antes, e.despues, u.nombre AS quien, e.creado
    FROM empleados_eventos e LEFT JOIN usuarios u ON u.id = e.creado_por
   WHERE e.empleado_id = ${empleadoId} ORDER BY e.fecha DESC, e.creado DESC`;

async function sinRepetir(tx: Tx, ced: string | null, excepto: string | null) {
  if (!ced) return;
  const dig = soloDigitos(ced);
  const filas = await tx<{ id: string; nombre: string; salio: string | null }[]>`
    SELECT id, nombre, to_char(salio, 'YYYY-MM-DD') AS salio FROM empleados_empresa
     WHERE regexp_replace(coalesce(cedula, ''), '[^0-9]', '', 'g') = ${dig} AND (${excepto}::uuid IS NULL OR id <> ${excepto}::uuid)`;
  const r = filas[0];
  if (r) throw new ErrorEmpleado(r.salio ? `${r.nombre} ya está registrado con esa cédula y salió el ${r.salio}: ábrelo y usa «Volver a ingresar».` : `${r.nombre} ya está registrado con esa cédula.`);
}

const tope = (n: number) => { if (n >= MAX_EMPLEADOS) throw new ErrorEmpleado(`Hay ${MAX_EMPLEADOS} empleados: ese es el máximo.`); };

export async function agregarEmpleado(tx: Tx, empresaId: string, d: DatosEmpleado): Promise<string> {
  await sinRepetir(tx, d.cedula, null);
  const [{ n, orden }] = await tx<{ n: number; orden: number }[]>`SELECT count(*)::int AS n, coalesce(max(orden), -1) + 1 AS orden FROM empleados_empresa`;
  tope(n);
  await tx`SELECT set_config('app.fecha_empleado', ${d.fecha_ingreso ?? d.desde}, true)`;
  const [e] = await tx<{ id: string }[]>`
    INSERT INTO empleados_empresa (empresa_id, orden, nombre, cedula, cargo, fecha_ingreso, sueldo)
    VALUES (${empresaId}, ${orden}, ${d.nombre}, ${d.cedula}, ${d.cargo}, ${d.fecha_ingreso}, ${d.sueldo}) RETURNING id`;
  return e.id;
}

export async function cambiarEmpleado(tx: Tx, id: string, d: DatosEmpleado) {
  await sinRepetir(tx, d.cedula, id);
  await tx`SELECT set_config('app.fecha_empleado', ${d.desde}, true)`;
  await tx`SELECT set_config('app.motivo_empleado', ${d.motivo ?? ""}, true)`;
  const r = await tx`UPDATE empleados_empresa SET nombre = ${d.nombre}, cedula = ${d.cedula}, cargo = ${d.cargo}, fecha_ingreso = ${d.fecha_ingreso}, sueldo = ${d.sueldo} WHERE id = ${id}`;
  if (r.count === 0) throw new ErrorEmpleado("No se encontró ese empleado.");
}

export async function marcarSalida(tx: Tx, id: string, fd: FormData) {
  const fecha = fechaPasada(fd, "salio", "Fecha de salida");
  if (!fecha) throw new ErrorEmpleado("Escribe la fecha de salida.");
  const [e] = await tx<{ salio: string | null; ingreso: string | null }[]>`
    SELECT to_char(salio, 'YYYY-MM-DD') AS salio, to_char(fecha_ingreso, 'YYYY-MM-DD') AS ingreso FROM empleados_empresa WHERE id = ${id}`;
  if (!e) throw new ErrorEmpleado("No se encontró ese empleado.");
  if (e.salio) throw new ErrorEmpleado(`Ya salió el ${e.salio}.`);
  if (e.ingreso && fecha < e.ingreso) throw new ErrorEmpleado(`La salida no puede ser antes de su ingreso (${e.ingreso}).`);
  await tx`UPDATE empleados_empresa SET salio = ${fecha}, motivo_salida = ${texto(fd, "motivo") || null} WHERE id = ${id}`;
}

// Volver a ingresar: la fecha de ingreso pasa a ser la nueva (cuenta para sus prestaciones); la anterior queda en su cronología.
export async function reingresar(tx: Tx, id: string, fd: FormData) {
  const fecha = fechaPasada(fd, "ingreso", "Fecha de ingreso");
  if (!fecha) throw new ErrorEmpleado("Escribe la fecha en que vuelve a ingresar.");
  const [e] = await tx<{ salio: string | null }[]>`SELECT to_char(salio, 'YYYY-MM-DD') AS salio FROM empleados_empresa WHERE id = ${id}`;
  if (!e) throw new ErrorEmpleado("No se encontró ese empleado.");
  if (!e.salio) throw new ErrorEmpleado("Ese empleado no ha salido.");
  if (fecha < e.salio) throw new ErrorEmpleado(`No puede volver antes de su salida (${e.salio}).`);
  await tx`SELECT set_config('app.fecha_empleado', ${fecha}, true)`;
  await tx`UPDATE empleados_empresa SET salio = NULL, motivo_salida = NULL, fecha_ingreso = ${fecha} WHERE id = ${id}`;
}

// Una nota o unas vacaciones (con sus fechas) en la cronología.
export async function anotarEvento(tx: Tx, empresaId: string, empleadoId: string, fd: FormData) {
  const tipo = texto(fd, "tipo", 20);
  if (tipo !== "nota" && tipo !== "vacaciones") throw new ErrorEmpleado("Elige qué quieres anotar.");
  const fecha = fechaOpcional(fd, "fecha", tipo === "nota" ? "Fecha" : "Desde");
  if (!fecha) throw new ErrorEmpleado("Escribe la fecha.");
  let detalle = texto(fd, "detalle", 400);
  if (tipo === "nota" && detalle.length < 2) throw new ErrorEmpleado("Escribe la nota.");
  if (tipo === "vacaciones") {
    const hasta = fechaOpcional(fd, "hasta", "Hasta");
    if (hasta && hasta < fecha) throw new ErrorEmpleado("Las vacaciones no pueden terminar antes de empezar.");
    detalle = [hasta ? `Del ${verFecha(fecha)} al ${verFecha(hasta)}` : null, detalle || null].filter(Boolean).join(". ");
  }
  const r = await tx`
    INSERT INTO empleados_eventos (empresa_id, empleado_id, fecha, tipo, detalle, creado_por)
    SELECT ${empresaId}, id, ${fecha}, ${tipo}, ${detalle || null}, NULLIF(current_setting('app.usuario_id', true), '')::uuid FROM empleados_empresa WHERE id = ${empleadoId}`;
  if (r.count === 0) throw new ErrorEmpleado("No se encontró ese empleado.");
}

// Frase de un evento para la lista de la cronología.
export function fraseDeEvento(e: { tipo: string; detalle: string | null; antes: string | null; despues: string | null }, verSueldos: boolean): string {
  const dinero = (v: string | null) => (v === null ? "sin sueldo" : `RD$${Number(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
  switch (e.tipo) {
    case "ingreso": return e.detalle ? `Ingresó como ${e.detalle}.` : "Ingresó.";
    case "cargo": return `Cambió de cargo: ${e.antes ?? "sin cargo"} → ${e.despues ?? "sin cargo"}.`;
    case "sueldo": return !verSueldos ? "Cambió su sueldo." : e.antes === null && e.detalle ? `${e.detalle}: ${dinero(e.despues)}.` : `Cambió su sueldo: ${dinero(e.antes)} → ${dinero(e.despues)}.${e.detalle ? ` Motivo: ${e.detalle}.` : ""}`;
    case "salida": return e.detalle ? `Salió. Motivo: ${e.detalle}.` : "Salió.";
    default: return e.detalle ?? TIPOS_EVENTO[e.tipo] ?? e.tipo;
  }
}
