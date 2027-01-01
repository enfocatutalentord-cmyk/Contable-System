// Laboratorio de Imperios (fase 3, entrega 14): talleres, ediciones, costos, equipo y reglas. Todo dentro de conEmpresa(Empire).
import type { Tx } from "./db.ts";
import { aCentavos, leerMonto } from "./montos.ts";
import { COMO, FORMATO_EXCEL, type Como, type Linea } from "./talleres-calculo.ts";

export class ErrorTaller extends Error {
  code = "P0001";
}
const mal = (m: string) => new ErrorTaller(m);

export const MODALIDADES = { virtual: "Virtual", presencial: "Presencial", personalizado: "Personalizado" } as const;

const txt = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const monto = (fd: FormData, c: string, nombre: string) => {
  const m = leerMonto(txt(fd, c));
  if (m === null) throw mal(`Revisa ${nombre}: escribe un monto, por ejemplo 1,500.00.`);
  return m;
};
const entero = (fd: FormData, c: string, nombre: string, min: number, max: number) => {
  const n = Number(txt(fd, c) || "0");
  if (!Number.isInteger(n) || n < min || n > max) throw mal(`Revisa ${nombre}: un número entre ${min} y ${max}.`);
  return n;
};
const porciento = (fd: FormData, c: string, nombre: string, tope = 100) => {
  const m = monto(fd, c, nombre);
  if (aCentavos(m) > BigInt(tope) * 100n) throw mal(`${nombre} no puede pasar de ${tope} %.`);
  return m;
};

// ───────────── Reglas ─────────────
export type Reglas = {
  reserva: string; reserva_devuelve: boolean; fondo_pct: string; fondo_base: "ganancia" | "cobrado";
  reparto_pct: string; facilitacion: string; factura_empresas: "consumo" | "credito"; retencion_pct: string; itbis: "incluido" | "exento"; asistencia_minima: number; firma_nombre: string; firma_cargo: string; seguimiento_usuario_id: string | null; con_firma: boolean; con_sello: boolean;
};
const REGLAS_INICIALES: Reglas = {
  reserva: "0.00", reserva_devuelve: false, fondo_pct: "5.00", fondo_base: "ganancia", reparto_pct: "60.00", facilitacion: "5000.00",
  factura_empresas: "consumo", retencion_pct: "15.00", itbis: "incluido",
  asistencia_minima: 75, firma_nombre: "Patricia Paulino", firma_cargo: "CEO y Fundadora · Empire Tax’N Legal", seguimiento_usuario_id: null, con_firma: false, con_sello: false,
};

export async function reglasDe(tx: Tx): Promise<Reglas> {
  const [r] = await tx<Reglas[]>`SELECT reserva::text, reserva_devuelve, fondo_pct::text, fondo_base, reparto_pct::text, facilitacion::text, factura_empresas, retencion_pct::text, itbis, asistencia_minima, firma_nombre, firma_cargo, seguimiento_usuario_id,
           firma_imagen IS NOT NULL AS con_firma, sello_imagen IS NOT NULL AS con_sello FROM talleres_reglas`;
  return r ?? REGLAS_INICIALES;
}

export async function guardarReglas(tx: Tx, empresaId: string, fd: FormData) {
  const r = {
    reserva: monto(fd, "reserva", "la reserva"), reserva_devuelve: fd.get("reserva_devuelve") === "si",
    fondo_pct: porciento(fd, "fondo_pct", "El fondo"), fondo_base: txt(fd, "fondo_base") === "cobrado" ? "cobrado" : "ganancia",
    reparto_pct: porciento(fd, "reparto_pct", "El reparto"), facilitacion: monto(fd, "facilitacion", "la facilitación"),
    factura_empresas: txt(fd, "factura_empresas") === "credito" ? "credito" : "consumo", retencion_pct: porciento(fd, "retencion_pct", "La retención"),
    itbis: txt(fd, "itbis") === "exento" ? "exento" : "incluido",
  };
  await tx`INSERT INTO talleres_reglas ${tx({ empresa_id: empresaId, ...r })} ON CONFLICT (empresa_id) DO UPDATE SET ${tx(r)}`;
}

// ───────────── Talleres ─────────────
export type Taller = {
  id: string; nombre: string; descripcion: string | null; descripcion_certificado: string | null; modalidades: string[]; sesiones: number;
  duracion: string | null; horario: string | null; cupo: number; precio_base: string; publicar_web: boolean; activo: boolean; ediciones: number;
};

export function talleresDe(tx: Tx, id: string | null = null) {
  return tx<Taller[]>`
    SELECT t.id, t.nombre, t.descripcion, t.descripcion_certificado, t.modalidades, t.sesiones, t.duracion, t.horario, t.cupo, t.precio_base::text,
           t.publicar_web, t.activo, (SELECT count(*)::int FROM taller_ediciones e WHERE e.taller_id = t.id) AS ediciones
      FROM talleres t WHERE (${id}::uuid IS NULL OR t.id = ${id}) ORDER BY t.activo DESC, lower(t.nombre)`;
}

export async function guardarTaller(tx: Tx, empresaId: string, id: string | null, fd: FormData): Promise<string> {
  const nombre = txt(fd, "nombre");
  if (nombre.length < 2) throw mal("Escribe el nombre del taller.");
  const t = {
    nombre: nombre.slice(0, 120), descripcion: txt(fd, "descripcion").slice(0, 2000) || null,
    descripcion_certificado: txt(fd, "descripcion_certificado").slice(0, 300) || null,
    modalidades: fd.getAll("modalidades").map(String).filter((m) => m in MODALIDADES),
    sesiones: entero(fd, "sesiones", "la cantidad de sesiones", 1, 60), duracion: txt(fd, "duracion").slice(0, 80) || null,
    horario: txt(fd, "horario").slice(0, 120) || null, cupo: entero(fd, "cupo", "el cupo", 0, 10000),
    precio_base: monto(fd, "precio_base", "el precio base"), publicar_web: fd.get("publicar_web") === "si",
  };
  const [repetido] = await tx`SELECT 1 FROM talleres WHERE lower(btrim(nombre)) = lower(${t.nombre}) AND id IS DISTINCT FROM ${id}::uuid`;
  if (repetido) throw mal("Ya hay un taller con ese nombre.");
  if (id) {
    const [r] = await tx<{ id: string }[]>`UPDATE talleres SET ${tx(t)} WHERE id = ${id} RETURNING id`;
    if (!r) throw mal("Ese taller ya no existe.");
    return r.id;
  }
  const [r] = await tx<{ id: string }[]>`INSERT INTO talleres ${tx({ empresa_id: empresaId, ...t })} RETURNING id`;
  return r.id;
}

export async function activarTaller(tx: Tx, id: string, activo: boolean) {
  await tx`UPDATE talleres SET activo = ${activo} WHERE id = ${id}`;
}

// Solo se elimina un taller que nunca se dio ni se programó; los demás se inactivan.
export async function eliminarTaller(tx: Tx, id: string) {
  const [e] = await tx`SELECT 1 FROM taller_ediciones WHERE taller_id = ${id} LIMIT 1`;
  if (e) throw mal("Este taller ya tiene fechas: no se elimina. Puedes inactivarlo.");
  const [i] = await tx`SELECT 1 FROM taller_inscripciones WHERE taller_id = ${id} LIMIT 1`;
  if (i) throw mal("Este taller tiene interesados anotados: no se elimina. Puedes inactivarlo.");
  await tx`DELETE FROM talleres WHERE id = ${id}`;
}

// ───────────── Ediciones ─────────────
export type Edicion = {
  id: string; taller_id: string; taller: string; nombre: string; estado: string; modalidad: string | null; lugar: string | null; horario: string | null;
  cupo: number; reserva: string; cobro: "persona" | "grupo"; precio: string; margen: string; fechas: string[];
};

export function edicionesDe(tx: Tx, f: { id?: string | null; tallerId?: string | null } = {}) {
  return tx<Edicion[]>`
    SELECT e.id, e.taller_id, t.nombre AS taller, e.nombre, e.estado, e.modalidad, e.lugar, e.horario, e.cupo, e.reserva::text, e.cobro, e.precio::text,
           e.margen::text, ARRAY(SELECT s.fecha::text FROM edicion_sesiones s WHERE s.edicion_id = e.id ORDER BY s.fecha) AS fechas
      FROM taller_ediciones e JOIN talleres t ON t.id = e.taller_id
     WHERE (${f.id ?? null}::uuid IS NULL OR e.id = ${f.id ?? null}) AND (${f.tallerId ?? null}::uuid IS NULL OR e.taller_id = ${f.tallerId ?? null})
     ORDER BY (SELECT min(s.fecha) FROM edicion_sesiones s WHERE s.edicion_id = e.id) DESC NULLS LAST, e.creado DESC`;
}

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
// Sin nombre escrito, la edición se llama por el mes de su primera fecha («Enero 2027»).
export const nombreDeFecha = (f: string) => { const m = MESES[Number(f.slice(5, 7)) - 1]; return `${m[0].toUpperCase()}${m.slice(1)} ${f.slice(0, 4)}`; };

export function leerFechas(fd: FormData): string[] {
  const fechas = [...new Set(fd.getAll("fecha").map((f) => String(f).trim()).filter(Boolean))].sort();
  if (!fechas.length) throw mal("Pon al menos una fecha.");
  if (fechas.length > 60) throw mal("Son demasiadas fechas.");
  for (const f of fechas) {
    // Una fecha que no existe (31 de febrero) no pasa.
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(f) || new Date(`${f}T00:00:00Z`).toISOString().slice(0, 10) !== f) throw mal("Revisa las fechas.");
  }
  return fechas;
}

function datosEdicion(fd: FormData, fechas: string[]) {
  const modalidad = txt(fd, "modalidad");
  return {
    nombre: txt(fd, "nombre").slice(0, 80) || nombreDeFecha(fechas[0]),
    modalidad: modalidad in MODALIDADES ? modalidad : null, lugar: txt(fd, "lugar").slice(0, 160) || null,
    horario: txt(fd, "horario").slice(0, 120) || null, cupo: entero(fd, "cupo", "el cupo", 0, 10000),
    reserva: monto(fd, "reserva", "la reserva"), cobro: txt(fd, "cobro") === "grupo" ? "grupo" : "persona",
  };
}

async function guardarFechas(tx: Tx, empresaId: string, edicionId: string, fechas: string[]) {
  await tx`DELETE FROM edicion_sesiones WHERE edicion_id = ${edicionId}`;
  for (const fecha of fechas) await tx`INSERT INTO edicion_sesiones (empresa_id, edicion_id, fecha) VALUES (${empresaId}, ${edicionId}, ${fecha})`;
}

export async function crearEdicion(tx: Tx, empresaId: string, tallerId: string, fd: FormData): Promise<string> {
  const [t] = await talleresDe(tx, tallerId);
  if (!t || !t.activo) throw mal("Elige un taller activo.");
  const fechas = leerFechas(fd);
  const datos = datosEdicion(fd, fechas);
  const estado = txt(fd, "estado") === "abierto" ? "abierto" : "programado";
  const [e] = await tx<{ id: string }[]>`INSERT INTO taller_ediciones ${tx({ empresa_id: empresaId, taller_id: tallerId, estado, precio: t.precio_base, ...datos })} RETURNING id`;
  await guardarFechas(tx, empresaId, e.id, fechas);
  return e.id;
}

export async function guardarEdicion(tx: Tx, empresaId: string, id: string, fd: FormData) {
  const fechas = leerFechas(fd);
  const [e] = await tx<{ id: string }[]>`UPDATE taller_ediciones SET ${tx(datosEdicion(fd, fechas))} WHERE id = ${id} RETURNING id`;
  if (!e) throw mal("Esa edición ya no existe.");
  await guardarFechas(tx, empresaId, id, fechas);
}

export async function cambiarEstadoEdicion(tx: Tx, id: string, estado: "programado" | "abierto" | "cancelado") {
  await tx`UPDATE taller_ediciones SET estado = ${estado} WHERE id = ${id}`;
}

// Una edición programada por error se puede quitar; una que se abrió se cancela y queda.
export async function eliminarEdicion(tx: Tx, id: string) {
  const [e] = await tx<{ estado: string }[]>`SELECT estado FROM taller_ediciones WHERE id = ${id}`;
  if (e?.estado !== "programado") throw mal("Solo se quita una fecha programada que no se ha abierto. Esta se puede cancelar.");
  const [i] = await tx`SELECT 1 FROM taller_inscripciones WHERE edicion_id = ${id} LIMIT 1`;
  if (i) throw mal("Esta fecha tiene personas anotadas: no se quita. Se puede cancelar.");
  await tx`DELETE FROM taller_ediciones WHERE id = ${id}`;
}

// ───────────── Costos del curso ─────────────
export function costosDe(tx: Tx, edicionId: string) {
  return tx<(Linea & { personaId: string | null })[]>`
    SELECT concepto, como, monto::text, persona_id AS "personaId" FROM edicion_costos WHERE edicion_id = ${edicionId} ORDER BY orden, concepto`;
}

async function ponerCostos(tx: Tx, empresaId: string, edicionId: string, lineas: Linea[]) {
  await tx`DELETE FROM edicion_costos WHERE edicion_id = ${edicionId}`;
  for (const [orden, l] of lineas.entries()) {
    await tx`INSERT INTO edicion_costos (empresa_id, edicion_id, orden, concepto, como, monto, persona_id)
             VALUES (${empresaId}, ${edicionId}, ${orden}, ${l.concepto}, ${l.como}, ${l.monto}, ${l.personaId ?? null})`;
  }
}

export function leerLineas(fd: FormData): Linea[] {
  const conceptos = fd.getAll("concepto").map(String), como = fd.getAll("como").map(String), montos = fd.getAll("monto").map(String), personas = fd.getAll("persona").map(String);
  const lineas: Linea[] = [];
  conceptos.forEach((c, i) => {
    const concepto = c.trim().slice(0, 120);
    const m = leerMonto(montos[i]);
    if (m === null) throw mal(`Revisa el monto de «${concepto || "una línea"}».`);
    if (!concepto) {
      if (aCentavos(m) > 0n) throw mal("Hay un monto sin nombre de costo.");
      return;
    }
    const k = como[i] as Como;
    if (!(k in COMO)) throw mal(`Revisa cómo se cobra «${concepto}».`);
    if (k === "porcentaje" && aCentavos(m) >= 10000n) throw mal(`El porcentaje de «${concepto}» debe ser menor de 100.`);
    lineas.push({ concepto, como: k, monto: m, personaId: personas[i] || null });
  });
  if (lineas.length > 80) throw mal("Son demasiadas líneas de costo.");
  return lineas;
}

export async function guardarCostos(tx: Tx, empresaId: string, edicionId: string, fd: FormData) {
  const lineas = leerLineas(fd);
  const precio = monto(fd, "precio", "el precio"), margen = porciento(fd, "margen", "El margen", 99);
  const cupo = entero(fd, "cupo", "el cupo", 0, 10000);
  const [e] = await tx`UPDATE taller_ediciones SET precio = ${precio}, margen = ${margen}, cupo = ${cupo} WHERE id = ${edicionId} RETURNING id`;
  if (!e) throw mal("Esa edición ya no existe.");
  await ponerCostos(tx, empresaId, edicionId, lineas);
  // Quien se quitó de la hoja deja de estar en el equipo de la edición, salvo quien no cobra por línea (reparto).
  await tx`
    DELETE FROM edicion_equipo q USING taller_personas p, taller_roles r
     WHERE q.edicion_id = ${edicionId} AND p.id = q.persona_id AND r.id = p.rol_id AND r.cobra <> 'reparto'
       AND NOT EXISTS (SELECT 1 FROM edicion_costos c WHERE c.edicion_id = q.edicion_id AND c.persona_id = q.persona_id)`;
}

// Las líneas de arranque: el formato del Excel, con la facilitación de las reglas. Nunca pisa lo escrito.
export async function partirDelExcel(tx: Tx, empresaId: string, edicionId: string) {
  const actuales = await costosDe(tx, edicionId);
  const { facilitacion } = await reglasDe(tx);
  const tienePersona = actuales.some((l) => l.personaId);
  const nuevas: Linea[] = FORMATO_EXCEL
    .filter(([c]) => !actuales.some((l) => l.concepto.toLowerCase() === c.toLowerCase()))
    .filter(([c]) => !(tienePersona && c === "Honorarios del facilitador"))
    .map(([concepto, como]) => ({ concepto, como, monto: concepto === "Honorarios del facilitador" ? facilitacion : "0.00" }));
  await ponerCostos(tx, empresaId, edicionId, [...nuevas, ...actuales]);
}

// El presupuesto de la última vez que se dio ese taller (sin las personas: el equipo se elige en cada edición).
export async function edicionAnterior(tx: Tx, edicionId: string): Promise<{ id: string; nombre: string; precio: string; margen: string } | null> {
  const [r] = await tx<{ id: string; nombre: string; precio: string; margen: string }[]>`
    SELECT a.id, a.nombre, a.precio::text, a.margen::text FROM taller_ediciones e
      JOIN taller_ediciones a ON a.taller_id = e.taller_id AND a.id <> e.id
     CROSS JOIN LATERAL (SELECT min(fecha) AS inicio FROM edicion_sesiones WHERE edicion_id = a.id) s
     WHERE e.id = ${edicionId} AND s.inicio < (SELECT min(fecha) FROM edicion_sesiones WHERE edicion_id = e.id)
       AND EXISTS (SELECT 1 FROM edicion_costos c WHERE c.edicion_id = a.id)
     ORDER BY s.inicio DESC LIMIT 1`;
  return r ?? null;
}

export async function copiarAnterior(tx: Tx, empresaId: string, edicionId: string) {
  const anterior = await edicionAnterior(tx, edicionId);
  if (!anterior) throw mal("No hay una edición anterior de este taller con costos.");
  const delEquipo = (await costosDe(tx, edicionId)).filter((l) => l.personaId);
  const copiadas = (await costosDe(tx, anterior.id)).filter((l) => !l.personaId);
  await ponerCostos(tx, empresaId, edicionId, [...copiadas, ...delEquipo]);
  await tx`UPDATE taller_ediciones SET precio = ${anterior.precio}, margen = ${anterior.margen} WHERE id = ${edicionId}`;
}

// ───────────── Equipo y roles ─────────────
export const COBRA = { taller: "Un monto por taller", sesion: "Un monto por sesión", porcentaje: "Un porcentaje del ingreso", reparto: "Cobra por el reparto (la socia)" } as const;
export type Rol = { id: string; nombre: string; funciones: string | null; cobra: keyof typeof COBRA; monto: string; personas: number };
export type Persona = { id: string; nombre: string; rol_id: string; rol: string; cobra: keyof typeof COBRA; monto: string; activa: boolean };

export const rolesDe = (tx: Tx) => tx<Rol[]>`
  SELECT r.id, r.nombre, r.funciones, r.cobra, r.monto::text, (SELECT count(*)::int FROM taller_personas p WHERE p.rol_id = r.id) AS personas
    FROM taller_roles r ORDER BY lower(r.nombre)`;

export const personasDe = (tx: Tx) => tx<Persona[]>`
  SELECT p.id, p.nombre, p.rol_id, r.nombre AS rol, r.cobra, r.monto::text, p.activa FROM taller_personas p JOIN taller_roles r ON r.id = p.rol_id
   ORDER BY p.activa DESC, lower(p.nombre), lower(r.nombre)`;

export const equipoDeEdicion = (tx: Tx, edicionId: string) => tx<Persona[]>`
  SELECT p.id, p.nombre, p.rol_id, r.nombre AS rol, r.cobra, r.monto::text, p.activa FROM edicion_equipo q
    JOIN taller_personas p ON p.id = q.persona_id JOIN taller_roles r ON r.id = p.rol_id WHERE q.edicion_id = ${edicionId} ORDER BY lower(p.nombre)`;

export async function guardarRol(tx: Tx, empresaId: string, id: string | null, fd: FormData) {
  const nombre = txt(fd, "nombre").slice(0, 80);
  if (nombre.length < 2) throw mal("Escribe el nombre del rol.");
  const cobra = txt(fd, "cobra") as keyof typeof COBRA;
  if (!(cobra in COBRA)) throw mal("Elige cuánto cobra el rol.");
  const m = cobra === "reparto" ? "0.00" : monto(fd, "monto", "lo que cobra");
  if (cobra === "porcentaje" && aCentavos(m) >= 10000n) throw mal("El porcentaje debe ser menor de 100.");
  const r = { nombre, funciones: txt(fd, "funciones").slice(0, 500) || null, cobra, monto: m };
  const [repetido] = await tx`SELECT 1 FROM taller_roles WHERE lower(btrim(nombre)) = lower(${nombre}) AND id IS DISTINCT FROM ${id}::uuid`;
  if (repetido) throw mal("Ya hay un rol con ese nombre.");
  if (id) await tx`UPDATE taller_roles SET ${tx(r)} WHERE id = ${id}`;
  else await tx`INSERT INTO taller_roles ${tx({ empresa_id: empresaId, ...r })}`;
}

export async function eliminarRol(tx: Tx, id: string) {
  const [p] = await tx`SELECT 1 FROM taller_personas WHERE rol_id = ${id} LIMIT 1`;
  if (p) throw mal("Ese rol tiene personas. Quítalas primero.");
  await tx`DELETE FROM taller_roles WHERE id = ${id}`;
}

export async function agregarPersona(tx: Tx, empresaId: string, fd: FormData) {
  const nombre = txt(fd, "nombre").slice(0, 120);
  if (nombre.length < 2) throw mal("Escribe el nombre de la persona.");
  const [r] = await tx`SELECT 1 FROM taller_roles WHERE id = ${txt(fd, "rol") || null}`;
  if (!r) throw mal("Elige el rol.");
  await tx`INSERT INTO taller_personas (empresa_id, rol_id, nombre) VALUES (${empresaId}, ${txt(fd, "rol")}, ${nombre})`;
}

// Quien ya trabajó en una edición se inactiva; quien no, se borra.
export async function quitarPersona(tx: Tx, id: string) {
  const [u] = await tx`SELECT 1 FROM edicion_equipo WHERE persona_id = ${id} UNION ALL SELECT 1 FROM edicion_costos WHERE persona_id = ${id} LIMIT 1`;
  if (u) await tx`UPDATE taller_personas SET activa = false WHERE id = ${id}`;
  else await tx`DELETE FROM taller_personas WHERE id = ${id}`;
}
export async function reactivarPersona(tx: Tx, id: string) {
  await tx`UPDATE taller_personas SET activa = true WHERE id = ${id}`;
}

// Al asignar a alguien, lo que cobra entra solo como una línea de los costos. Si es quien facilita, ocupa la línea de facilitación del Excel.
export async function asignarPersona(tx: Tx, empresaId: string, edicionId: string, personaId: string) {
  const [p] = (await personasDe(tx)).filter((x) => x.id === personaId && x.activa);
  if (!p) throw mal("Elige una persona del equipo.");
  const [ya] = await tx`SELECT 1 FROM edicion_equipo WHERE edicion_id = ${edicionId} AND persona_id = ${personaId}`;
  if (ya) throw mal(`${p.nombre} ya está en esta edición.`);
  await tx`INSERT INTO edicion_equipo (empresa_id, edicion_id, persona_id) VALUES (${empresaId}, ${edicionId}, ${personaId})`;
  if (p.cobra === "reparto") return;
  let lineas: Linea[] = await costosDe(tx, edicionId);
  const linea: Linea = { concepto: `${p.rol}: ${p.nombre}`.slice(0, 120), como: p.cobra, monto: p.monto, personaId };
  if (/facilit/i.test(p.rol)) lineas = lineas.filter((l) => !(l.concepto === "Honorarios del facilitador" && !l.personaId));
  await ponerCostos(tx, empresaId, edicionId, [...lineas, linea]);
}

export async function sacarDeEdicion(tx: Tx, edicionId: string, personaId: string) {
  await tx`DELETE FROM edicion_costos WHERE edicion_id = ${edicionId} AND persona_id = ${personaId}`;
  await tx`DELETE FROM edicion_equipo WHERE edicion_id = ${edicionId} AND persona_id = ${personaId}`;
}

// ───────────── Calendario ─────────────
export type FechaDeTaller = { fecha: string; edicion_id: string; taller: string; estado: string; numero: number; total: number; cupo: number; modalidad: string | null; horario: string | null; fechas: string[] };

export const calendarioDeTalleres = (tx: Tx, desde: string, hasta: string) => tx<FechaDeTaller[]>`
  SELECT s.fecha::text, e.id AS edicion_id, t.nombre AS taller, e.estado, e.cupo, e.modalidad, e.horario,
         (SELECT count(*)::int FROM edicion_sesiones x WHERE x.edicion_id = e.id AND x.fecha <= s.fecha) AS numero,
         (SELECT count(*)::int FROM edicion_sesiones x WHERE x.edicion_id = e.id) AS total,
         ARRAY(SELECT x.fecha::text FROM edicion_sesiones x WHERE x.edicion_id = e.id ORDER BY x.fecha) AS fechas
    FROM edicion_sesiones s JOIN taller_ediciones e ON e.id = s.edicion_id JOIN talleres t ON t.id = e.taller_id
   WHERE s.fecha BETWEEN ${desde} AND ${hasta} ORDER BY s.fecha, t.nombre`;

