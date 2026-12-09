import type { Tx } from "./db.ts";
import { guardarArchivos, type Archivo } from "./expediente.ts";

// Reconstrucción 6c: empresa nueva dentro del trámite «Creación de empresa». La empresa nace con un nombre provisional (el que sugirió el
// cliente); ONAPI puede no aceptarlo, así que se puede cambiar con su historia. Al cargar el nombre aprobado (con el certificado) pasa a ser el
// formal. Los papeles de cada paso pasan solos a «Documentos del cliente» y, al completar el trámite, la empresa queda como cliente por trabajo.

export class ErrorEmpresaNueva extends Error {}

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

// Qué documento legal es lo que se carga en un paso, según lo que dice el paso. Lo que no es un documento legal (la Oficina Virtual, los
// comprobantes, la TSS, la cuenta bancaria) no se clasifica: se queda en el trámite.
export function claseDePaso(texto: string): string | null {
  const t = sinTildes(texto);
  if (/onapi|nombre comercial/.test(t)) return "onapi";
  if (/estatuto/.test(t)) return "estatutos";
  if (/nomina de socios|\bacta\b/.test(t)) return "acta";
  if (/registro mercantil/.test(t)) return "registro";
  if (/\brnc\b/.test(t)) return "rnc";
  return null;
}

export const limpiarNombre = (v: string) => v.trim().replace(/\s+/g, " ");

export type NombreHistoria = { id: string; nombre: string; aprobado: boolean; documento_id: string | null; documento: string | null; creado: Date; quien: string | null };
export type NombreDeEmpresa = {
  nombre: string; provisional: boolean; en_constitucion: boolean; rnc: string | null; tipo_cliente: string | null; historia: NombreHistoria[];
};

// Corre en conEmpresa.
export async function nombreDeEmpresa(tx: Tx, empresaId: string): Promise<NombreDeEmpresa | null> {
  const [e] = await tx<Omit<NombreDeEmpresa, "historia">[]>`
    SELECT nombre, nombre_provisional AS provisional, en_constitucion, rnc, tipo_cliente FROM empresas WHERE id = ${empresaId}`;
  if (!e) return null;
  const historia = await tx<NombreHistoria[]>`
    SELECT n.id, n.nombre, n.aprobado, n.documento_id, d.nombre AS documento, n.creado, u.nombre AS quien
      FROM empresa_nombres n LEFT JOIN usuarios u ON u.id = n.creado_por LEFT JOIN documentos d ON d.id = n.documento_id AND NOT d.eliminado
     WHERE n.empresa_id = ${empresaId} ORDER BY n.creado, n.id`;
  return { ...e, historia };
}

async function empresaDelTramite(tx: Tx, empresaId: string, tramiteId: string) {
  const [e] = await tx<{ nombre: string; provisional: boolean; creada: Date }[]>`
    SELECT e.nombre, e.nombre_provisional AS provisional, e.creada FROM empresas e
      JOIN tramites t ON t.empresa_id = e.id AND t.id = ${tramiteId} AND t.crea_empresa WHERE e.id = ${empresaId}`;
  if (!e) throw new ErrorEmpresaNueva("Este trámite no crea una empresa nueva.");
  return e;
}

// La historia empieza con el primer nombre que tuvo la empresa; se guarda la primera vez que se cambia.
async function abrirHistoria(tx: Tx, empresaId: string, tramiteId: string, nombre: string, creada: Date) {
  const [hay] = await tx`SELECT 1 FROM empresa_nombres WHERE empresa_id = ${empresaId} LIMIT 1`;
  if (!hay) await tx`INSERT INTO empresa_nombres (empresa_id, nombre, tramite_id, creado) VALUES (${empresaId}, ${nombre}, ${tramiteId}, ${creada})`;
}

const nota = (tx: Tx, empresaId: string, tramiteId: string, hoy: string, usuarioId: string, texto: string) =>
  tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por) VALUES (${empresaId}, ${tramiteId}, ${hoy}, ${texto.slice(0, 1000)}, ${usuarioId})`;

// Mientras ONAPI no responda, el nombre propuesto se puede cambiar las veces que haga falta.
export async function cambiarNombreProvisional(tx: Tx, d: { empresaId: string; tramiteId: string; usuarioId: string; hoy: string; nombre: string }) {
  const nombre = limpiarNombre(d.nombre);
  if (nombre.length < 2 || nombre.length > 200) throw new ErrorEmpresaNueva("Escribe el nombre propuesto (hasta 200 letras).");
  const e = await empresaDelTramite(tx, d.empresaId, d.tramiteId);
  if (!e.provisional) throw new ErrorEmpresaNueva("El nombre ya está aprobado: no se cambia aquí.");
  if (e.nombre === nombre) throw new ErrorEmpresaNueva("Ese ya es el nombre propuesto.");
  await abrirHistoria(tx, d.empresaId, d.tramiteId, e.nombre, e.creada);
  await tx`UPDATE empresas SET nombre = ${nombre} WHERE id = ${d.empresaId}`;
  await tx`INSERT INTO empresa_nombres (empresa_id, nombre, tramite_id, creado_por) VALUES (${d.empresaId}, ${nombre}, ${d.tramiteId}, ${d.usuarioId})`;
  await nota(tx, d.empresaId, d.tramiteId, d.hoy, d.usuarioId, `Nombre propuesto cambiado: «${e.nombre}» → «${nombre}».`);
}

// Cargar el nombre aprobado con el certificado de ONAPI: pasa a ser el nombre formal y el certificado queda como documento legal del cliente.
// Si el paso del nombre comercial no tiene documento todavía, se le pone este. Devuelve ese paso (para cerrarlo si le toca).
export async function aprobarNombre(tx: Tx, d: {
  empresaId: string; tramiteId: string; usuarioId: string; hoy: string; nombre: string; certificado: Archivo | undefined;
}): Promise<{ pasoId: string | null }> {
  const nombre = limpiarNombre(d.nombre);
  if (nombre.length < 2 || nombre.length > 200) throw new ErrorEmpresaNueva("Escribe el nombre aprobado (hasta 200 letras).");
  if (!d.certificado) throw new ErrorEmpresaNueva("Carga el certificado de ONAPI con el nombre aprobado.");
  const e = await empresaDelTramite(tx, d.empresaId, d.tramiteId);
  if (!e.provisional) throw new ErrorEmpresaNueva("El nombre de esta empresa ya está aprobado.");
  await abrirHistoria(tx, d.empresaId, d.tramiteId, e.nombre, e.creada);
  const [documento] = await guardarArchivos(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, archivos: [d.certificado], entidad: "tramite", entidadId: d.tramiteId, carpeta: null, anio: null,
    descripcion: "Certificado del nombre aprobado (ONAPI)",
  });
  await tx`UPDATE documentos SET clase_legal = 'onapi' WHERE id = ${documento}`;
  await tx`UPDATE empresas SET nombre = ${nombre}, nombre_provisional = false WHERE id = ${d.empresaId}`;
  await tx`INSERT INTO empresa_nombres (empresa_id, nombre, aprobado, documento_id, tramite_id, creado_por)
           VALUES (${d.empresaId}, ${nombre}, true, ${documento}, ${d.tramiteId}, ${d.usuarioId})`;
  const pasos = await tx<{ id: string; texto: string; documento_id: string | null }[]>`
    SELECT id, texto, documento_id FROM pendientes_tramite WHERE tramite_id = ${d.tramiteId} AND NOT hecho ORDER BY orden, creado`;
  const paso = pasos.find((p) => claseDePaso(p.texto) === "onapi") ?? null;
  if (paso && !paso.documento_id) await tx`UPDATE pendientes_tramite SET documento_id = ${documento} WHERE id = ${paso.id}`;
  await nota(tx, d.empresaId, d.tramiteId, d.hoy, d.usuarioId, `Nombre aprobado por ONAPI: «${nombre}».`);
  return { pasoId: paso?.id ?? null };
}

// Un paso del trámite que crea una empresa, al quedar hecho con su documento: ese documento sale en «Documentos del cliente» con su clase.
// No pisa una clase que ya tuviera.
export async function clasificarDocumentoDelPaso(tx: Tx, pendienteId: string): Promise<string | null> {
  const [p] = await tx<{ texto: string; documento_id: string | null; crea_empresa: boolean }[]>`
    SELECT p.texto, p.documento_id, t.crea_empresa FROM pendientes_tramite p JOIN tramites t ON t.id = p.tramite_id WHERE p.id = ${pendienteId}`;
  if (!p?.crea_empresa || !p.documento_id) return null;
  const clase = claseDePaso(p.texto);
  if (!clase) return null;
  await tx`UPDATE documentos SET clase_legal = ${clase} WHERE id = ${p.documento_id} AND clase_legal IS NULL AND NOT eliminado`;
  return clase;
}

// Al completar el trámite la empresa deja de estar «en constitución» y queda como cliente por trabajo (si ya tenía otro tipo, se respeta).
export async function cerrarCreacion(tx: Tx, d: { empresaId: string; tramiteId: string; usuarioId: string; hoy: string }) {
  await tx`UPDATE empresas SET en_constitucion = false, tipo_cliente = COALESCE(tipo_cliente, 'por_trabajo') WHERE id = ${d.empresaId}`;
  await nota(tx, d.empresaId, d.tramiteId, d.hoy, d.usuarioId, "La empresa quedó creada: ahora es cliente por trabajo realizado.");
}

// Si el trámite se reabre, la empresa vuelve a estar en constitución.
export const reabrirCreacion = (tx: Tx, empresaId: string) => tx`UPDATE empresas SET en_constitucion = true WHERE id = ${empresaId}`;
