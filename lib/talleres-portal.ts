// Laboratorio de Imperios (fase 3, entrega 18a): la página pública de talleres y el espacio del estudiante. Quien entra no tiene sesión:
// la empresa sale del enlace (o de la firma) y todo corre con el rol de la aplicación y las reglas por empresa.
import { randomBytes, randomInt } from "node:crypto";
import { db, type Tx } from "./db.ts";
import { huella } from "./documentos.ts";
import { aCentavos, hoyISO, leerMonto } from "./montos.ts";
import { archivoDe, asistenciaDe, entregaDe, entregasDe, equiposDe, ErrorAula, tareasDe } from "./talleres-aula.ts";
import { inscripcionesDe, pagosDe, registrarInteresado, type Inscripcion } from "./talleres-inscripciones.ts";

const mal = (m: string) => new ErrorAula(m);
const txt = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const huellaDe = (token: string) => huella(Buffer.from(token));

export function enEmpresaPublica<T>(empresaId: string, fn: (tx: Tx) => Promise<T>): Promise<T> {
  return db().begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${empresaId}, true), set_config('app.usuario_id', '', true), set_config('TimeZone', 'America/Santo_Domingo', true)`;
    await tx`SET LOCAL ROLE contable_app`;
    return fn(tx);
  }) as Promise<T>;
}

// ───────────── La página pública ─────────────

export async function empresaDeLaWeb(firmaId: string): Promise<{ id: string; firma: string } | null> {
  const [f] = await db()<{ id: string; firma: string }[]>`
    SELECT empresa_propia_id AS id, nombre AS firma FROM firmas WHERE id = ${firmaId} AND empresa_propia_id IS NOT NULL AND suspendida_en IS NULL`;
  return f ?? null;
}

export type TallerWeb = {
  id: string; nombre: string; descripcion: string | null; modalidades: string[]; duracion: string | null; horario: string | null;
  fechas: { id: string; nombre: string; inicio: string; precio: string; lugar: string | null; horario: string | null; libres: number | null }[];
};

// Solo los talleres marcados «Publicar en la web», con sus fechas abiertas que no han empezado.
export async function talleresDeLaWeb(tx: Tx): Promise<TallerWeb[]> {
  const talleres = await tx<Omit<TallerWeb, "fechas">[]>`
    SELECT id, nombre, descripcion, modalidades, duracion, horario FROM talleres WHERE activo AND publicar_web ORDER BY lower(nombre)`;
  const ediciones = await tx<(TallerWeb["fechas"][number] & { taller_id: string; cupo: number })[]>`
    SELECT e.id, e.taller_id, e.nombre, e.precio::text, e.lugar, e.horario, e.cupo, min(s.fecha)::text AS inicio, NULL::int AS libres
      FROM taller_ediciones e JOIN edicion_sesiones s ON s.edicion_id = e.id
     WHERE e.estado = 'abierto' GROUP BY e.id HAVING min(s.fecha) >= ${hoyISO()} ORDER BY min(s.fecha)`;
  const ocupados = new Map<string, number>();
  for (const i of await inscripcionesDe(tx)) if (i.edicion_id && aCentavos(i.pagado) > 0n) ocupados.set(i.edicion_id, (ocupados.get(i.edicion_id) ?? 0) + 1);
  return talleres.map((t) => ({
    ...t, fechas: ediciones.filter((e) => e.taller_id === t.id).map(({ taller_id: _t, cupo, ...e }) => ({ ...e, libres: cupo > 0 ? Math.max(0, cupo - (ocupados.get(e.id) ?? 0)) : null })),
  }));
}

// «Solicita información» y la inscripción desde la web: entra como interesado «Nuevo».
export async function solicitarPorLaWeb(empresaId: string, fd: FormData, ip: string | null): Promise<void> {
  if (txt(fd, "pagina")) return; // casilla escondida: solo la llenan los robots
  if (fd.get("acepto") !== "si") throw mal("Marque que acepta que le contactemos con esos datos.");
  if (!txt(fd, "telefono") && !txt(fd, "email")) throw mal("Escriba su teléfono o su correo para responderle.");
  const [{ mios, todos }] = await db()<{ mios: number; todos: number }[]>`
    SELECT count(*) FILTER (WHERE ip = ${ip} AND creado > now() - interval '1 hour')::int AS mios, count(*)::int AS todos
      FROM taller_solicitudes_web WHERE empresa_id = ${empresaId} AND creado > now() - interval '1 day'`;
  if (mios >= 5 || todos >= 200) throw mal("Ya recibimos varias solicitudes en poco tiempo. Inténtelo más tarde o escríbanos por WhatsApp.");
  await db()`INSERT INTO taller_solicitudes_web (empresa_id, ip) VALUES (${empresaId}, ${ip})`;
  await enEmpresaPublica(empresaId, async (tx) => {
    const talleres = await talleresDeLaWeb(tx);
    const eleccion = txt(fd, "eleccion"); // «t:<taller>» o «e:<fecha>»
    const taller = talleres.find((t) => eleccion === `t:${t.id}` || t.fechas.some((f) => eleccion === `e:${f.id}`));
    if (!taller) throw mal("Elija el taller.");
    const datos = new FormData();
    for (const c of ["nombre", "telefono", "email", "modalidad"]) datos.set(c, txt(fd, c));
    datos.set("taller", taller.id);
    if (eleccion.startsWith("e:")) datos.set("edicion", eleccion.slice(2));
    try {
      const id = await tx.savepoint((sp) => registrarInteresado(sp as unknown as Tx, empresaId, null, datos));
      await tx`UPDATE taller_inscripciones SET origen = 'web' WHERE id = ${id}`;
    } catch (e) {
      // Quien ya estaba anotado recibe la misma respuesta: no se dice quién está en la lista.
      if (!(e instanceof Error && e.message.includes("ya está en la lista"))) throw e;
    }
  });
}

// ───────────── El enlace del estudiante ─────────────

export const DIAS_ENLACE = 120;

export async function crearEnlace(tx: Tx, empresaId: string, contactoId: string): Promise<string> {
  const token = randomBytes(24).toString("base64url");
  const [c] = await tx`SELECT 1 FROM taller_contactos WHERE id = ${contactoId}`;
  if (!c) throw mal("Esa persona ya no existe.");
  await tx`
    INSERT INTO taller_enlaces (empresa_id, contacto_id, token_hash, vence) VALUES (${empresaId}, ${contactoId}, ${huellaDe(token)}, ${hoyISO()}::date + ${DIAS_ENLACE}::int)
    ON CONFLICT (contacto_id) DO UPDATE SET token_hash = EXCLUDED.token_hash, vence = EXCLUDED.vence, creado = now()`;
  return token;
}
export const quitarEnlace = (tx: Tx, contactoId: string) => tx`DELETE FROM taller_enlaces WHERE contacto_id = ${contactoId} AND empresa_id = empresa_actual()`;
export async function enlaceVigente(tx: Tx, contactoId: string): Promise<string | null> {
  const [e] = await tx<{ vence: string }[]>`SELECT vence::text FROM taller_enlaces WHERE contacto_id = ${contactoId} AND empresa_id = empresa_actual() AND vence >= ${hoyISO()}`;
  return e?.vence ?? null;
}

export async function estudianteDelEnlace(token: string): Promise<{ empresaId: string; contactoId: string } | null> {
  const [e] = await db()<{ empresaId: string; contactoId: string }[]>`
    SELECT l.empresa_id AS "empresaId", l.contacto_id AS "contactoId" FROM taller_enlaces l JOIN empresas emp ON emp.id = l.empresa_id
      JOIN firmas f ON f.id = emp.firma_id WHERE l.token_hash = ${huellaDe(token)} AND l.vence >= ${hoyISO()} AND f.suspendida_en IS NULL`;
  return e ?? null;
}


// Todo lo que ve el estudiante: solo lo suyo.
export async function portalDe(tx: Tx, contactoId: string) {
  const [persona] = await tx<{ nombre: string }[]>`SELECT nombre FROM taller_contactos WHERE id = ${contactoId}`;
  const hoy = hoyISO();
  const talleres = [];
  for (const i of await inscripcionesDe(tx, { contactoId })) {
    if (i.estado === "no_interesado" || !i.edicion_id) continue;
    const fechas = (await tx<{ fecha: string }[]>`SELECT fecha::text FROM edicion_sesiones WHERE edicion_id = ${i.edicion_id} ORDER BY fecha`).map((s) => s.fecha);
    // Lo del aula (materiales, tareas, asistencia) es de quien ya reservó.
    const dentro = i.estado === "reservo" || i.estado === "inscrito";
    const asistencia = dentro ? (await asistenciaDe(tx, i.edicion_id)).get(i.id) : undefined;
    const tareas = [];
    if (dentro) {
      const entregas = await entregasDe(tx, { edicionId: i.edicion_id });
      for (const t of await tareasDe(tx, { edicionId: i.edicion_id })) {
        const equipos = await equiposDe(tx, t.id);
        tareas.push({ tarea: t, entrega: entregaDe(t, i.id, entregas, equipos) ?? null, sinEquipo: t.en_equipo && !equipos.has(i.id) });
      }
    }
    const materiales = dentro ? await tx<{ id: string; titulo: string; enlace: string | null }[]>`
      SELECT id, titulo, enlace FROM taller_materiales WHERE edicion_id = ${i.edicion_id} ORDER BY creado` : [];
    const [encuesta] = dentro && i.taller_id ? await tx<{ respondida: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM encuesta_envios v WHERE v.inscripcion_id = ${i.id} AND v.respondida_en IS NOT NULL) AS respondida
        FROM taller_encuestas q WHERE q.taller_id = ${i.taller_id} AND jsonb_array_length(q.preguntas) > 0` : [];
    const [certificado] = await tx<{ id: string }[]>`SELECT id FROM taller_certificados WHERE inscripcion_id = ${i.id}`;
    const avisos = await tx<{ monto: string; fecha: string; estado: string; motivo: string | null }[]>`
      SELECT monto::text, fecha::text, estado, motivo FROM taller_avisos_pago WHERE inscripcion_id = ${i.id} ORDER BY creado DESC LIMIT 10`;
    talleres.push({
      inscripcion: i, fechas, dentro, asistio: fechas.filter((f) => asistencia?.get(f)), hoyHaySesion: fechas.includes(hoy), tareas, materiales,
      encuesta: encuesta ?? null, certificado: certificado?.id ?? null, pagos: (await pagosDe(tx, { inscripcionId: i.id })).filter((p) => !p.anulada), avisos,
    });
  }
  return { nombre: persona?.nombre ?? "", talleres, hoy };
}

async function suInscripcion(tx: Tx, contactoId: string, inscripcionId: string): Promise<Inscripcion> {
  const i = (await inscripcionesDe(tx, { contactoId })).find((x) => x.id === inscripcionId);
  if (!i || i.estado === "no_interesado" || !i.edicion_id) throw mal("Ese taller no está en su lista.");
  return i;
}
const conReserva = (i: Inscripcion) => { if (i.estado !== "reservo" && i.estado !== "inscrito") throw mal("Primero tiene que estar confirmada su reserva."); };

export async function marcarMiAsistencia(tx: Tx, empresaId: string, contactoId: string, inscripcionId: string, codigo: string) {
  const i = await suInscripcion(tx, contactoId, inscripcionId);
  conReserva(i);
  const [c] = await tx<{ codigo: string }[]>`SELECT codigo FROM taller_codigos WHERE edicion_id = ${i.edicion_id} AND fecha = ${hoyISO()}`;
  if (!c || c.codigo !== codigo.replace(/\s/g, "")) throw mal("Ese código no es el de hoy. Pídaselo a la facilitadora.");
  await tx`INSERT INTO taller_asistencia (empresa_id, inscripcion_id, fecha, presente) VALUES (${empresaId}, ${i.id}, ${hoyISO()}, true)
           ON CONFLICT (inscripcion_id, fecha) DO UPDATE SET presente = true`;
}

export async function entregarMiTarea(tx: Tx, empresaId: string, contactoId: string, inscripcionId: string, tareaId: string, fd: FormData) {
  const i = await suInscripcion(tx, contactoId, inscripcionId);
  conReserva(i);
  const [t] = await tareasDe(tx, { id: tareaId });
  if (!t || t.edicion_id !== i.edicion_id) throw mal("Esa tarea no es de su taller.");
  const a = await archivoDe(fd, "archivo");
  if (!a) throw mal("Elija el archivo de su trabajo.");
  let equipo: number | null = null;
  if (t.en_equipo) {
    equipo = (await equiposDe(tx, t.id)).get(i.id) ?? null;
    if (equipo === null) throw mal("Todavía no tiene equipo en esta tarea.");
  }
  const previa = entregaDe(t, i.id, await entregasDe(tx, { edicionId: i.edicion_id }), await equiposDe(tx, t.id));
  if (previa?.calificada) throw mal("Ese trabajo ya fue calificado. Si tiene que repetirlo, avise a la facilitadora.");
  if (previa) await tx`DELETE FROM tarea_entregas WHERE id = ${previa.id}`;
  await tx`INSERT INTO tarea_entregas (empresa_id, edicion_tarea_id, inscripcion_id, equipo, archivo, nombre, tipo)
           VALUES (${empresaId}, ${t.id}, ${equipo === null ? i.id : null}, ${equipo}, ${a.bytes}, ${a.nombre}, ${a.tipo})`;
}

export async function avisarMiPago(tx: Tx, empresaId: string, contactoId: string, inscripcionId: string, fd: FormData) {
  const i = await suInscripcion(tx, contactoId, inscripcionId);
  const escrito = leerMonto(txt(fd, "monto"));
  if (!escrito || aCentavos(escrito) <= 0n) throw mal("Escriba cuánto pagó.");
  const falta = aCentavos(i.precio) - aCentavos(i.pagado);
  if (falta <= 0n) throw mal("Ese taller ya está pagado completo.");
  if (aCentavos(escrito) > falta) throw mal("El monto pasa de lo que falta.");
  const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM taller_avisos_pago WHERE inscripcion_id = ${i.id} AND estado = 'pendiente'`;
  if (n >= 3) throw mal("Ya tiene avisos de pago por confirmar. Espere a que los revisemos.");
  const a = await archivoDe(fd, "comprobante");
  if (!a) throw mal("Adjunte la foto o el PDF del comprobante.");
  await tx`INSERT INTO taller_avisos_pago (empresa_id, inscripcion_id, monto, fecha, referencia, archivo, archivo_nombre, archivo_tipo)
           VALUES (${empresaId}, ${i.id}, ${escrito}, ${hoyISO()}, ${txt(fd, "referencia").slice(0, 60) || null}, ${a.bytes}, ${a.nombre}, ${a.tipo})`;
}

// Los archivos que puede bajar: el formato de sus tareas, sus trabajos corregidos, los materiales y sus certificados.
export async function archivoDelEstudiante(tx: Tx, contactoId: string, tipo: string, id: string): Promise<{ bytes: Uint8Array; nombre: string; tipo: string } | null> {
  const mias = (await inscripcionesDe(tx, { contactoId })).filter((i) => i.estado === "reservo" || i.estado === "inscrito");
  const ediciones = mias.map((i) => i.edicion_id!).filter(Boolean);
  if (!ediciones.length) return null;
  type A = { bytes: Buffer; nombre: string; tipo: string };
  if (tipo === "material") {
    const [a] = await tx<A[]>`SELECT archivo AS bytes, archivo_nombre AS nombre, archivo_tipo AS tipo FROM taller_materiales
      WHERE id = ${id} AND archivo IS NOT NULL AND edicion_id = ANY(${ediciones}::uuid[])`;
    return a ?? null;
  }
  if (tipo === "formato") {
    const [a] = await tx<A[]>`SELECT f.archivo AS bytes, f.archivo_nombre AS nombre, f.archivo_tipo AS tipo FROM taller_tarea_formatos f
      WHERE f.id = ${id} AND f.archivo IS NOT NULL AND EXISTS (SELECT 1 FROM edicion_tareas t WHERE t.formato_id = f.id AND t.edicion_id = ANY(${ediciones}::uuid[]))`;
    return a ?? null;
  }
  if (tipo === "corregido") {
    const [a] = await tx<A[]>`SELECT e.corregido AS bytes, e.corregido_nombre AS nombre, e.corregido_tipo AS tipo FROM tarea_entregas e
      JOIN edicion_tareas t ON t.id = e.edicion_tarea_id
      WHERE e.id = ${id} AND e.corregido IS NOT NULL AND (e.inscripcion_id = ANY(${mias.map((i) => i.id)}::uuid[])
         OR EXISTS (SELECT 1 FROM tarea_equipos q WHERE q.edicion_tarea_id = t.id AND q.equipo = e.equipo AND q.inscripcion_id = ANY(${mias.map((i) => i.id)}::uuid[])))`;
    return a ?? null;
  }
  return null;
}

// ───────────── Lo de la firma ─────────────

export async function codigoDeHoy(tx: Tx, empresaId: string, edicionId: string): Promise<string> {
  const hoy = hoyISO();
  const [s] = await tx`SELECT 1 FROM edicion_sesiones WHERE edicion_id = ${edicionId} AND fecha = ${hoy}`;
  if (!s) throw mal("Hoy no hay sesión de este taller.");
  await tx`INSERT INTO taller_codigos (empresa_id, edicion_id, fecha, codigo) VALUES (${empresaId}, ${edicionId}, ${hoy}, ${String(randomInt(0, 1_000_000)).padStart(6, "0")})
           ON CONFLICT (edicion_id, fecha) DO NOTHING`;
  const [c] = await tx<{ codigo: string }[]>`SELECT codigo FROM taller_codigos WHERE edicion_id = ${edicionId} AND fecha = ${hoy}`;
  return c.codigo;
}
export async function codigoPuesto(tx: Tx, edicionId: string): Promise<string | null> {
  const [c] = await tx<{ codigo: string }[]>`SELECT codigo FROM taller_codigos WHERE edicion_id = ${edicionId} AND fecha = ${hoyISO()}`;
  return c?.codigo ?? null;
}

export const materialesDe = (tx: Tx, edicionId: string) => tx<{ id: string; titulo: string; enlace: string | null; archivo_nombre: string | null }[]>`
  SELECT id, titulo, enlace, archivo_nombre FROM taller_materiales WHERE edicion_id = ${edicionId} ORDER BY creado`;

export async function agregarMaterial(tx: Tx, empresaId: string, edicionId: string, fd: FormData) {
  const titulo = txt(fd, "titulo").slice(0, 160);
  if (titulo.length < 2) throw mal("Escribe el título del material.");
  const enlace = txt(fd, "enlace") || null;
  if (enlace && !/^https:\/\//i.test(enlace)) throw mal("El enlace debe empezar con https://");
  const a = await archivoDe(fd, "archivo");
  if (!enlace === !a) throw mal("Pon un archivo o un enlace (uno de los dos).");
  await tx`INSERT INTO taller_materiales (empresa_id, edicion_id, titulo, enlace, archivo, archivo_nombre, archivo_tipo)
           VALUES (${empresaId}, ${edicionId}, ${titulo}, ${enlace}, ${a?.bytes ?? null}, ${a?.nombre ?? null}, ${a?.tipo ?? null})`;
}
export const quitarMaterial = (tx: Tx, id: string) => tx`DELETE FROM taller_materiales WHERE id = ${id}`;

export type AvisoPago = { id: string; inscripcion_id: string; edicion_id: string; participante: string; taller: string; monto: string; fecha: string; referencia: string | null; archivo_nombre: string };
export const avisosPendientes = (tx: Tx, edicionId: string | null = null) => tx<AvisoPago[]>`
  SELECT a.id, a.inscripcion_id, i.edicion_id, c.nombre AS participante, t.nombre || ' · ' || e.nombre AS taller, a.monto::text, a.fecha::text, a.referencia, a.archivo_nombre
    FROM taller_avisos_pago a JOIN taller_inscripciones i ON i.id = a.inscripcion_id JOIN taller_contactos c ON c.id = i.contacto_id
    JOIN taller_ediciones e ON e.id = i.edicion_id JOIN talleres t ON t.id = e.taller_id
   WHERE a.estado = 'pendiente' AND (${edicionId}::uuid IS NULL OR i.edicion_id = ${edicionId}::uuid) ORDER BY a.creado`;

// Deja el aviso resuelto; el cobro lo hace quien confirma, con la misma función de siempre.
export async function resolverAviso(tx: Tx, id: string, estado: "confirmado" | "rechazado", motivo: string | null = null) {
  const [a] = await tx<{ inscripcion_id: string; monto: string; fecha: string; referencia: string | null }[]>`
    UPDATE taller_avisos_pago SET estado = ${estado}, motivo = ${motivo?.slice(0, 300) || null} WHERE id = ${id} AND estado = 'pendiente'
    RETURNING inscripcion_id, monto::text, fecha::text, referencia`;
  if (!a) throw mal("Ese aviso ya se resolvió.");
  return a;
}

