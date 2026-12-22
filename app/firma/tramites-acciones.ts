"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid, exigirPermiso, } from "@/lib/acceso";
import { conEmpresa, conEmpresas, db, mensajeError, permitirSuspendido } from "@/lib/db";
import { empresasSuspendidas, esQuienAutoriza } from "@/lib/suspensiones";
import { AL_ENTREGAR, facturarAlEntregar, solicitudDeTramite, solicitudEntregada, } from "@/lib/facturar-trabajo";
import { ErrorTrabajo, leerRequisito } from "@/lib/trabajos";
import { aprobarNombre, cambiarNombreProvisional, ErrorEmpresaNueva } from "@/lib/empresa-nueva";
import { leerPasosDelTipo, tipoDesdeTramite, tiposDeTramite } from "@/lib/tipos-tramite";
import { leerRequisitos } from "@/lib/tipos-solicitud";
import { ErrorSolicitud, leerTiempo } from "@/lib/solicitudes";
import { limpiarRnc } from "@/lib/empresas";
import { puede } from "@/lib/permisos";
import { puedeVer } from "@/lib/pestanas";
import { clienteDeFormulario } from "@/lib/cliente-rapido";
import { ErrorExpediente, guardarArchivos, leerArchivos } from "@/lib/expediente";
import { hoyISO } from "@/lib/montos";
import {
  cambiarEtapa, cambiarPendiente, cerrarTramite, completarSolicitudDelTramite, crearTramiteNuevo, editarPaso, ErrorTramite, esEtapa, feriadosDe, INSTITUCIONES,
  marcarRequisitoTramite, moverPaso, ponerDefinitivo, quitarDefinitivo, quitarPaso, type PasoPlantilla, type SolicitudDelTramite,
} from "@/lib/tramites";
import { avisarEntregaLista } from "@/lib/entregas";
import { moverEntrega } from "@/lib/novedades";
import { cobrarAlCrear, leerCobroAlCrear } from "@/lib/cobro-al-crear";
import type { Estado } from "../acciones-cuenta";

// Prioridad 1.5 del prompt de Patricia (20-nov-2026): crear y seguir trámites desde «Trámites abiertos». Piden el permiso «registrar» en el
// expediente del cliente, como los trámites de antes.

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();
const mensaje = (e: unknown) => (e instanceof ErrorTramite || e instanceof ErrorExpediente || e instanceof ErrorTrabajo || e instanceof ErrorEmpresaNueva ? e.message : mensajeError(e));
const entero = (v: string) => (/^\d{1,3}$/.test(v) ? Number(v) : null);
const ruta = (firmaId: string, empresaId: string, tramiteId: string) => `/firma/${firmaId}/tramites/${empresaId}/${tramiteId}`;

const CON_SU_SOLICITUD: Record<NonNullable<SolicitudDelTramite>, string> = {
  completada: " Su solicitud quedó «Completada, por enviar».",
  sin_documento: " Para que su solicitud quede «Completada, por enviar», elige el documento que se entrega.",
  requisitos: " Su solicitud tiene requisitos sin recibir: márcalos allí para completarla.",
  otros: " Su solicitud sigue abierta: tiene otro trámite sin terminar.",
};

async function delEquipo(firmaId: string, usuarioId: string | null) {
  if (!usuarioId) return null;
  if (!esUuid(usuarioId)) throw new ErrorTramite("Elige el responsable de la lista.");
  const [m] = await db()`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${usuarioId}`;
  if (!m) throw new ErrorTramite("Esa persona no es del equipo de la firma.");
  return usuarioId;
}

export async function crearTramiteAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  let destino = "";
  try {
    const nombre = texto(fd, "nombre").replace(/\s+/g, " ").slice(0, 120);
    if (!nombre) throw new ErrorTramite("Escribe el nombre del trámite o elige uno de la lista.");
    // Si el nombre es el de una plantilla, el trámite nace de ella (con lo que se haya cambiado en la pantalla).
    const tipo = (await tiposDeTramite(firmaId)).find((p) => p.nombre.toLowerCase() === nombre.toLowerCase()) ?? null;
    const institucion = texto(fd, "institucion") || tipo?.institucion || "otra";
    if (!(institucion in INSTITUCIONES)) throw new ErrorTramite("Elige la institución.");
    const dias = entero(texto(fd, "dias")) ?? tipo?.dias_estimados ?? null;
    if (!dias || dias < 1) throw new ErrorTramite("Escribe el tiempo estimado en días laborables.");
    const pasos = leerPasosDelTipo(texto(fd, "pasos"));
    const requisitos = leerRequisitos(texto(fd, "requisitos"));
    const sinDefinitivo = fd.get("sin_definitivo") === "on";
    const numero = texto(fd, "numero").slice(0, 60) || null;
    const volante = await leerArchivos(fd, "volante", 3);
    const adjuntos = await leerArchivos(fd, "adjunto", 5);
    const fecha = /^\d{4}-\d{2}-\d{2}$/.test(texto(fd, "fecha")) ? texto(fd, "fecha") : hoyISO();
    const solicitud = texto(fd, "solicitud");
    const responsableElegido = texto(fd, "responsable");
    if (!responsableElegido) throw new ErrorTramite("Elige el responsable.");
    // Cómo se cobra: monto y abono se revisan antes de guardar nada. Si viene de una solicitud, ya lo tiene.
    const datosCobro = solicitud ? null : await leerCobroAlCrear(fd, (await accesoFirma(firmaId, false)).usuario.id);
    const cobro = datosCobro?.cobro ?? null;
    // Nombre provisional: un cliente nuevo que todavía no existe como empresa. No cuenta como cliente hasta tener RNC y nombre definitivo.
    const provisional = texto(fd, "empresa") === "nuevo" && (fd.get("cliente_completo") === "on" ? fd.get("cli_en_constitucion") === "on" : fd.get("cliente_constitucion") === "on" || !!tipo?.crea_empresa);
    if (provisional) fd.set(fd.get("cliente_completo") === "on" ? "cli_en_constitucion" : "cliente_constitucion", "on");
    const { id: empresaId, nuevo } = await clienteDeFormulario(firmaId, fd, { prospecto: provisional });
    const acceso = await exigirPermiso(empresaId, "registrar", "/expediente");
    const { usuario, empresa } = acceso;
    if (empresa.firma_id !== firmaId) throw new ErrorTramite("Ese cliente no es de la firma.");
    // 3b: a un cliente suspendido solo le abre un trámite quien autoriza. Se mira antes de guardar nada.
    const autoriza = await esQuienAutoriza(firmaId, usuario.id);
    if (!autoriza && (await empresasSuspendidas(firmaId)).has(empresaId)) {
      throw new ErrorTramite("Este cliente está suspendido por falta de pago: no se le abren trabajos nuevos. Solo quien autoriza puede hacerlo.");
    }
    // La solicitud de la que nace tiene que ser del cliente elegido (si se cambió de cliente, no se liga).
    const solicitudId = esUuid(solicitud) ? await conEmpresa(empresaId, async (tx) => ((await tx`SELECT 1 FROM solicitudes WHERE id = ${solicitud}`).length ? solicitud : null)) : null;
    const responsable = await delEquipo(firmaId, responsableElegido);
    const feriados = await feriadosDe(firmaId);
    const id = await conEmpresa(empresaId, async (tx) => {
      if (autoriza) await permitirSuspendido(tx);
      const nuevoId = await crearTramiteNuevo(tx, {
        empresaId, usuarioId: usuario.id, nombre, institucion, fecha, dias, etapa: "pendiente", esperaMotivo: null, esperaDias: null, responsable, pasos, requisitos, numero,
        plantillaId: tipo?.id ?? null, feriados, solicitudId, sinDefinitivo, creaEmpresa: provisional || !!tipo?.crea_empresa,
        descripcion: texto(fd, "descripcion").slice(0, 1000) || null, notas: texto(fd, "notas").slice(0, 2000) || null,
        contacto: texto(fd, "contacto").slice(0, 120) || null, telefono: texto(fd, "telefono").slice(0, 40) || null,
      });
      await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos: volante, entidad: "tramite", entidadId: nuevoId, carpeta: null, anio: null, descripcion: "Volante de recepción" });
      await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos: adjuntos, entidad: "tramite", entidadId: nuevoId, carpeta: null, anio: null, descripcion: "Lo que mandó el cliente" });
      return nuevoId;
    });
    // Un trámite escrito por primera vez queda como plantilla para la próxima vez, si así se marcó.
    if (!tipo && fd.get("guardar_tipo") === "on" && pasos.length) {
      await tipoDesdeTramite(firmaId, usuario.id, { nombre, institucion, dias, pasos, requisitos, sinDefinitivo, creaEmpresa: provisional })
        .catch((e) => console.error(e));
    }
    destino = `${ruta(firmaId, empresaId, id)}?creado=1`;
    // Quien llega por un trámite y se le cobra aparte queda en Empresas Empire como cliente por trabajo.
    if (nuevo && !provisional && cobro !== "iguala") await conEmpresa(empresaId, (tx) => tx`UPDATE empresas SET tipo_cliente = 'por_trabajo' WHERE id = ${empresaId} AND tipo_cliente IS NULL`);
    if (datosCobro) {
      try {
        if (!puede(acceso.permisos, "registrar") || !puedeVer(acceso.pestanas, "/solicitudes")) throw new ErrorTramite("Sin permiso para el cobro.");
        const sid = await conEmpresa(empresaId, (tx) => solicitudDeTramite(tx, { empresaId, tramiteId: id, usuarioId: usuario.id, servicio: null }));
        const r = await cobrarAlCrear({ firmaId, empresaId, solicitudId: sid, usuarioId: usuario.id, adminFirma: acceso.adminFirma, datos: datosCobro });
        if (r) destino += `&${r}`;
      } catch (e) {
        console.error(e);
        destino += "&cobro=pendiente";
      }
    }
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  redirect(destino);
}

async function delTramite(firmaId: string, empresaId: string, tramiteId: string) {
  if (!esUuid(empresaId) || !esUuid(tramiteId)) throw new ErrorTramite("Ese trámite no existe.");
  const acceso = await exigirPermiso(empresaId, "registrar", "/expediente");
  if (acceso.empresa.firma_id !== firmaId) throw new ErrorTramite("Ese trámite no es de la firma.");
  return acceso;
}

const listo = (firmaId: string, empresaId: string, tramiteId: string, ok: string): Estado => {
  revalidatePath(ruta(firmaId, empresaId, tramiteId));
  revalidatePath(`/firma/${firmaId}/tramites`);
  return { ok };
};

// Modificar los datos de un trámite (pendientes del 10-dic-2026, voz de Patricia): nombre, institución, número, qué se pide, fecha de entrega
// y responsable. Lo que cambió, y el comentario si se escribe, quedan en la cronología con quién y cuándo.
export async function modificarTramiteAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const nombre = texto(fd, "tipo").slice(0, 120);
    const institucion = texto(fd, "institucion");
    const plazo = texto(fd, "plazo");
    const responsable = await delEquipo(firmaId, texto(fd, "responsable") || null);
    if (!nombre) throw new ErrorTramite("Escribe el nombre del trámite.");
    if (!(institucion in INSTITUCIONES)) throw new ErrorTramite("Elige la institución.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(plazo) || Number.isNaN(Date.parse(`${plazo}T00:00:00Z`))) throw new ErrorTramite("Elige la fecha de entrega.");
    const numero = texto(fd, "numero").slice(0, 60) || null;
    const descripcion = texto(fd, "descripcion").slice(0, 1000) || null;
    const comentario = texto(fd, "comentario").slice(0, 600);
    const feriados = await feriadosDe(firmaId);
    await conEmpresa(empresaId, async (tx) => {
      const [a] = await tx<{ tipo: string; institucion: string; numero: string | null; descripcion: string | null; plazo: string; fecha: string; responsable_id: string | null; responsable: string | null }[]>`
        SELECT t.tipo, t.institucion, t.numero, t.descripcion, to_char(t.plazo, 'YYYY-MM-DD') AS plazo, to_char(t.fecha, 'YYYY-MM-DD') AS fecha, t.responsable_id, u.nombre AS responsable
          FROM tramites t LEFT JOIN usuarios u ON u.id = t.responsable_id WHERE t.id = ${tramiteId} AND t.empresa_id = ${empresaId} FOR UPDATE OF t`;
      if (!a) throw new ErrorTramite("Ese trámite no existe.");
      if (plazo < a.fecha) throw new ErrorTramite("La fecha de entrega no puede ser anterior al inicio del trámite.");
      const cambios: string[] = [];
      if (nombre !== a.tipo) cambios.push(`nombre: «${a.tipo}» a «${nombre}»`);
      if (institucion !== a.institucion) cambios.push(`institución: ${INSTITUCIONES[a.institucion] ?? a.institucion} a ${INSTITUCIONES[institucion]}`);
      if (numero !== a.numero) cambios.push("número del volante");
      if (descripcion !== a.descripcion) cambios.push("descripción");
      if (plazo !== a.plazo) cambios.push(`entrega: ${a.plazo.split("-").reverse().join("/")} a ${plazo.split("-").reverse().join("/")}`);
      if (responsable !== a.responsable_id) {
        const [n] = responsable ? await tx<{ nombre: string }[]>`SELECT nombre FROM usuarios WHERE id = ${responsable}` : [];
        cambios.push(`responsable: ${a.responsable ?? "sin responsable"} a ${n?.nombre ?? "sin responsable"}`);
      }
      if (!cambios.length && !comentario) throw new ErrorTramite("No cambiaste nada.");
      if (plazo !== a.plazo) await moverEntrega(tx, tramiteId, plazo, feriados);
      if (cambios.length) {
        await tx`UPDATE tramites SET tipo = ${nombre}, institucion = ${institucion}, numero = ${numero}, descripcion = ${descripcion}, plazo = ${plazo}, responsable_id = ${responsable} WHERE id = ${tramiteId}`;
      }
      const nota = `${cambios.length ? `Se modificó el trámite (${cambios.join("; ")}).` : "Comentario."}${comentario ? ` ${comentario}` : ""}`.slice(0, 1000);
      await tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por) VALUES (${empresaId}, ${tramiteId}, ${hoyISO()}, ${nota}, ${usuario.id})`;
    });
    revalidatePath(`/firma/${firmaId}`, "layout");
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Trámite modificado.");
}

export async function cambiarEtapaAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  let aviso = "Estado cambiado.";
  try {
    const { usuario, empresa } = await delTramite(firmaId, empresaId, tramiteId);
    const etapa = texto(fd, "etapa");
    if (!esEtapa(etapa)) throw new ErrorTramite("Elige el estado.");
    const feriados = await feriadosDe(firmaId);
    const documento = texto(fd, "entrega");
    const { titulo, solicitud } = await conEmpresa(empresaId, async (tx) => {
      await cambiarEtapa(tx, {
        id: tramiteId, etapa, esperaMotivo: texto(fd, "espera_motivo") || null, esperaDias: entero(texto(fd, "espera_dias")),
        usuarioId: usuario.id, hoy: hoyISO(), feriados, respuesta: texto(fd, "respuesta").slice(0, 1000) || null,
        entregaDocumento: etapa === "completado" && esUuid(documento) ? documento : null,
      });
      const solicitud = await completarSolicitudDelTramite(tx, tramiteId);
      return { titulo: (await tx<{ tipo: string }[]>`SELECT tipo FROM tramites WHERE id = ${tramiteId}`)[0].tipo, solicitud };
    });
    if (solicitud) aviso += CON_SU_SOLICITUD[solicitud];
    // Al terminar, el equipo se entera por el chat y quien envía las entregas recibe la tarea.
    if (etapa === "completado") await avisarEntregaLista({ firmaId, empresaId, tramiteId, titulo, cliente: empresa.nombre, usuarioId: usuario.id, hoy: hoyISO() });
    revalidatePath(`/firma/${firmaId}`, "layout");
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, aviso);
}

// El documento que se le entrega al cliente (de los adjuntos del trámite o de sus pasos).
// 6b: el definitivo se carga aquí (o se elige uno de los que ya tiene el trámite) y, si es legal (estatutos, acta…), se marca para que salga
// también en «Documentos del cliente». Cargarlo es lo que deja completar el trámite.
export async function elegirEntregaAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  let aviso = "Definitivo guardado.";
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    let documento = texto(fd, "entrega");
    if (documento && !esUuid(documento)) throw new ErrorTramite("Elige el documento de la lista.");
    const clase = texto(fd, "clase") || null;
    const subido = await leerArchivos(fd, "definitivo", 1);
    if (!subido.length && !documento && clase) throw new ErrorTramite("Carga o elige primero el documento.");
    await conEmpresa(empresaId, async (tx) => {
      // Un archivo cargado manda sobre lo elegido.
      if (subido.length) {
        const [nuevo] = await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos: subido, entidad: "tramite", entidadId: tramiteId, carpeta: null, anio: null, descripcion: "Definitivo" });
        documento = nuevo;
      }
      await ponerDefinitivo(tx, { tramiteId, documentoId: documento || null, clase });
      const solicitud = await completarSolicitudDelTramite(tx, tramiteId);
      if (solicitud === "completada") aviso += CON_SU_SOLICITUD.completada;
    });
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, aviso);
}

// Marcarla entregada cuando salió por otro medio (en persona, por correo) o no lleva documento.
export async function marcarEntregadaAccion(firmaId: string, empresaId: string, tramiteId: string): Promise<Estado> {
  let aviso = "Marcado como entregado.";
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const solicitudId = await conEmpresa(empresaId, async (tx) => {
      const r = await tx`UPDATE tramites SET entrega_enviada = now(), etapa_avisada = etapa WHERE id = ${tramiteId} AND etapa = 'completado' AND entrega_enviada IS NULL`;
      if (!r.count) throw new ErrorTramite("Solo se marca entregado un trámite completado que no se haya entregado.");
      return solicitudEntregada(tx, tramiteId);
    });
    const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${firmaId}`;
    if (solicitudId && f?.propia && f.propia !== empresaId) {
      const propia = f.propia;
      const factura = await conEmpresas((tx, en) => facturarAlEntregar(tx, en, { empresaId, propiaId: propia, solicitudId, usuarioId: usuario.id, hoy: hoyISO() }))
        .catch((e) => { console.error(e); return "error" as const; });
      aviso += ` ${AL_ENTREGAR[factura]}`;
      revalidatePath(`/e/${propia}/facturas`);
    }
    revalidatePath(`/firma/${firmaId}`, "layout");
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, aviso);
}

// ───── Pasos: se agregan, se cambian, se marcan, se mueven y se quitan en cualquier momento ─────
const laFecha = (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : null);

export async function agregarPendienteAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const que = texto(fd, "texto").slice(0, 300);
    if (que.length < 2) throw new ErrorTramite("Escribe el paso.");
    const espera = entero(texto(fd, "espera")) || null;
    if (espera && espera > 365) throw new ErrorTramite("La espera va hasta 365 días.");
    const responsable = await delEquipo(firmaId, texto(fd, "responsable") || null);
    await conEmpresa(empresaId, async (tx) => {
      const [t] = await tx`SELECT 1 FROM tramites WHERE id = ${tramiteId}`;
      if (!t) throw new ErrorTramite("Ese trámite no existe.");
      await tx`INSERT INTO pendientes_tramite (empresa_id, tramite_id, orden, texto, vence, espera_dias, responsable_id, creado_por)
               VALUES (${empresaId}, ${tramiteId}, (SELECT COALESCE(max(orden), -1) + 1 FROM pendientes_tramite WHERE tramite_id = ${tramiteId}),
                       ${que}, ${laFecha(texto(fd, "vence"))}, ${espera}, ${responsable}, ${usuario.id})`;
    });
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return listo(firmaId, empresaId, tramiteId, "Paso agregado.");
}

// La casilla del paso: hecho o de vuelta a pendiente.
export async function marcarPasoAccion(firmaId: string, empresaId: string, tramiteId: string, pendienteId: string, hecho: boolean): Promise<Estado> {
  let aviso = hecho ? "Paso hecho." : "Paso devuelto a pendiente.";
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    if (!esUuid(pendienteId)) throw new ErrorTramite("Ese paso no existe.");
    const feriados = await feriadosDe(firmaId);
    const siguiente = await conEmpresa(empresaId, (tx) => cambiarPendiente(tx, {
      tramiteId, pendienteId, estado: hecho ? "hecho" : "pendiente", usuarioId: usuario.id, hoy: hoyISO(), feriados,
    }));
    if (siguiente) aviso = `Paso hecho. El siguiente («${siguiente.siguiente}») toca desde el ${siguiente.vence.split("-").reverse().join("/")}.`;
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return listo(firmaId, empresaId, tramiteId, aviso);
}

// Todo lo de un paso: nombre, fecha, espera, responsable, notas, estado y documento (opcional).
export async function cambiarPendienteAccion(firmaId: string, empresaId: string, tramiteId: string, pendienteId: string, _: Estado, fd: FormData): Promise<Estado> {
  let aviso = "Paso guardado.";
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    if (!esUuid(pendienteId)) throw new ErrorTramite("Ese paso no existe.");
    const feriados = await feriadosDe(firmaId);
    const autoriza = await esQuienAutoriza(firmaId, usuario.id);
    const responsable = await delEquipo(firmaId, texto(fd, "responsable") || null);
    const archivos = await leerArchivos(fd, "archivo", 1);
    const elegido = texto(fd, "documento");
    const siguiente = await conEmpresa(empresaId, async (tx) => {
      let documentoId = esUuid(elegido) ? elegido : null;
      if (archivos.length) {
        [documentoId] = await guardarArchivos(tx, { empresaId, usuarioId: usuario.id, archivos, entidad: "tramite", entidadId: tramiteId, carpeta: null, anio: null,
          descripcion: `Paso: ${texto(fd, "texto")}`.slice(0, 120) });
      }
      await editarPaso(tx, {
        tramiteId, pendienteId, texto: texto(fd, "texto"), vence: laFecha(texto(fd, "vence")), espera: entero(texto(fd, "espera")) || null, responsable, notas: texto(fd, "notas") || null,
      });
      return cambiarPendiente(tx, {
        tramiteId, pendienteId, estado: texto(fd, "estado"), usuarioId: usuario.id, hoy: hoyISO(), feriados, documentoId, motivo: texto(fd, "motivo") || null, autoriza,
      });
    });
    if (siguiente) aviso = `Paso hecho. El siguiente («${siguiente.siguiente}») toca desde el ${siguiente.vence.split("-").reverse().join("/")}.`;
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return listo(firmaId, empresaId, tramiteId, aviso);
}

export async function moverPasoAccion(firmaId: string, empresaId: string, tramiteId: string, pendienteId: string, hacia: "arriba" | "abajo"): Promise<Estado> {
  try {
    await delTramite(firmaId, empresaId, tramiteId);
    if (!esUuid(pendienteId) || (hacia !== "arriba" && hacia !== "abajo")) throw new ErrorTramite("Ese paso no existe.");
    await conEmpresa(empresaId, (tx) => moverPaso(tx, tramiteId, pendienteId, hacia));
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Paso movido.");
}

export async function quitarPasoAccion(firmaId: string, empresaId: string, tramiteId: string, pendienteId: string): Promise<Estado> {
  try {
    await delTramite(firmaId, empresaId, tramiteId);
    if (!esUuid(pendienteId)) throw new ErrorTramite("Ese paso no existe.");
    await conEmpresa(empresaId, (tx) => quitarPaso(tx, tramiteId, pendienteId));
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return listo(firmaId, empresaId, tramiteId, "Paso quitado.");
}

// ───── Cerrar sin completar y tiempo dedicado (como en las solicitudes) ─────
export async function cerrarTramiteAccion(firmaId: string, empresaId: string, tramiteId: string, como: "descartado" | "cancelado", _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario, adminFirma } = await delTramite(firmaId, empresaId, tramiteId);
    if (como !== "descartado" && como !== "cancelado") throw new ErrorTramite("Datos no válidos.");
    if (como === "cancelado" && !adminFirma) throw new ErrorTramite("Solo la administradora puede cancelar. Si el cliente desistió, usa «Descartado por el cliente».");
    await conEmpresa(empresaId, (tx) => cerrarTramite(tx, { id: tramiteId, como, motivo: texto(fd, "motivo"), usuarioId: usuario.id, hoy: hoyISO() }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return listo(firmaId, empresaId, tramiteId, como === "descartado" ? "Quedó descartado por el cliente." : "Quedó cancelado.");
}

export async function anotarTiempoTramiteAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const t = leerTiempo(fd);
    await delEquipo(firmaId, t.usuarioId);
    await conEmpresa(empresaId, (tx) => tx`
      INSERT INTO tiempos_solicitud (empresa_id, tramite_id, usuario_id, fecha, dias, minutos_dia, creado_por)
      VALUES (${empresaId}, ${tramiteId}, ${t.usuarioId}, ${hoyISO()}, ${t.dias}, ${t.minutosDia}, ${usuario.id})`);
  } catch (e) {
    return { error: e instanceof ErrorSolicitud ? e.message : mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Tiempo anotado.");
}

export async function quitarTiempoTramiteAccion(firmaId: string, empresaId: string, tramiteId: string, tiempoId: string): Promise<Estado> {
  try {
    await delTramite(firmaId, empresaId, tramiteId);
    if (!esUuid(tiempoId)) throw new ErrorTramite("Datos no válidos.");
    await conEmpresa(empresaId, (tx) => tx`UPDATE tiempos_solicitud SET anulado = true WHERE id = ${tiempoId} AND tramite_id = ${tramiteId}`);
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Quitado.");
}

// El RNC que da la DGII, desde el mismo trámite: con el nombre ya aprobado, la empresa pasa a ser cliente sola.
export async function guardarRncAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  let aviso = "RNC guardado.";
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const rnc = limpiarRnc(texto(fd, "rnc"));
    if (!/^\d{9}$/.test(rnc)) throw new ErrorTramite("El RNC debe tener 9 dígitos.");
    await conEmpresa(empresaId, async (tx) => {
      const [t] = await tx`SELECT 1 FROM tramites WHERE id = ${tramiteId} AND crea_empresa`;
      if (!t) throw new ErrorTramite("Este trámite no crea una empresa nueva.");
      await tx`UPDATE empresas SET rnc = ${rnc} WHERE id = ${empresaId}`;
      await tx`INSERT INTO notas_tramite (empresa_id, tramite_id, fecha, texto, creado_por) VALUES (${empresaId}, ${tramiteId}, ${hoyISO()}, ${`RNC: ${rnc}.`}, ${usuario.id})`;
      const [e] = await tx<{ provisional: boolean; estado: string }[]>`SELECT nombre_provisional AS provisional, estado_cliente AS estado FROM empresas WHERE id = ${empresaId}`;
      if (e.provisional) aviso += " Falta el nombre definitivo para que quede como cliente.";
      else if (e.estado === "activo") aviso += " La empresa ya es cliente.";
    });
  } catch (e) {
    return { error: mensaje(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return listo(firmaId, empresaId, tramiteId, aviso);
}

// Guardar los pasos, el tiempo y lo que se pide en este trámite como un tipo (los tipos los pone la administración).
export async function guardarComoTipoAccion(firmaId: string, empresaId: string, tramiteId: string): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  try {
    await delTramite(firmaId, empresaId, tramiteId);
    const datos = await conEmpresa(empresaId, async (tx) => {
      const [t] = await tx<{ tipo: string; institucion: string; dias: number | null; fecha: string; plazo: string; con_reglas: boolean; pide_definitivo: boolean; crea_empresa: boolean }[]>`
        SELECT tipo, institucion, dias_estimados AS dias, to_char(fecha, 'YYYY-MM-DD') AS fecha, to_char(plazo, 'YYYY-MM-DD') AS plazo, con_reglas, pide_definitivo, crea_empresa FROM tramites WHERE id = ${tramiteId}`;
      const pasos = await tx<{ texto: string; dia: number | null; espera: number | null; pide_documento: boolean; formato_id: string | null }[]>`
        SELECT texto, dia, espera_dias AS espera, pide_documento, formato_id FROM pendientes_tramite WHERE tramite_id = ${tramiteId} ORDER BY orden, creado`;
      const requisitos = await tx<{ texto: string; obligatorio: boolean }[]>`SELECT texto, obligatorio FROM requisitos_tramite WHERE tramite_id = ${tramiteId} ORDER BY orden, creado`;
      return { t, pasos, requisitos };
    });
    if (!datos.t) throw new ErrorTramite("Ese trámite no existe.");
    const dias = datos.t.dias ?? Math.max(1, Math.round((Date.parse(datos.t.plazo) - Date.parse(datos.t.fecha)) / 86400000));
    // Un trámite de antes de la 6a no decía qué pasos llevan documento: en el tipo quedan pidiéndolo, que es lo normal.
    const pasos: PasoPlantilla[] = datos.pasos.map((p) => ({
      texto: p.texto, dia: p.dia, ...(p.espera ? { espera: p.espera } : {}),
      ...(datos.t.con_reglas && !p.pide_documento ? { documento: false } : {}), ...(p.formato_id ? { formato: p.formato_id } : {}),
    }));
    await tipoDesdeTramite(firmaId, usuario.id, {
      nombre: datos.t.tipo, institucion: datos.t.institucion, dias, pasos, requisitos: datos.requisitos.map((r) => ({ texto: r.texto, obligatorio: r.obligatorio })),
      sinDefinitivo: datos.t.con_reglas && !datos.t.pide_definitivo, creaEmpresa: datos.t.crea_empresa,
    });
    revalidatePath(`/firma/${firmaId}/tipos-tramite`);
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Guardado en Tipos de trámite con estos pasos y tiempos.");
}

// 6b: este trámite no entrega documento (solo quien autoriza).
export async function quitarDefinitivoAccion(firmaId: string, empresaId: string, tramiteId: string): Promise<Estado> {
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const autoriza = await esQuienAutoriza(firmaId, usuario.id);
    await conEmpresa(empresaId, (tx) => quitarDefinitivo(tx, { tramiteId, usuarioId: usuario.id, hoy: hoyISO(), autoriza }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Listo: este trámite se completa sin definitivo.");
}

export async function marcarRequisitoTramiteAccion(firmaId: string, empresaId: string, tramiteId: string, requisitoId: string, estado: string): Promise<Estado> {
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    if (!esUuid(requisitoId)) throw new ErrorTramite("Ese requisito no existe.");
    await conEmpresa(empresaId, (tx) => marcarRequisitoTramite(tx, { tramiteId, requisitoId, estado, usuarioId: usuario.id }));
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Requisito actualizado.");
}

export async function agregarRequisitoTramiteAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    await delTramite(firmaId, empresaId, tramiteId);
    const r = leerRequisito(fd);
    await conEmpresa(empresaId, (tx) => tx`
      INSERT INTO requisitos_tramite (empresa_id, tramite_id, texto, obligatorio, orden)
      VALUES (${empresaId}, ${tramiteId}, ${r.texto}, ${r.obligatorio}, (SELECT COALESCE(max(orden), -1) + 1 FROM requisitos_tramite WHERE tramite_id = ${tramiteId}))`);
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Requisito agregado.");
}

// Feriados de la firma (los de 2026 vienen cargados; se agregan los de 2027 y se corrigen los traslados).
export async function agregarFeriadoAccion(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  const fecha = texto(fd, "fecha"), nombre = texto(fd, "nombre").slice(0, 120);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha) || !nombre) return { error: "Escribe la fecha y el nombre del feriado." };
  await db()`INSERT INTO feriados (firma_id, fecha, nombre) VALUES (${firmaId}, ${fecha}, ${nombre})
             ON CONFLICT (firma_id, fecha) DO UPDATE SET nombre = EXCLUDED.nombre`;
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Feriado guardado. Los trámites nuevos lo cuentan." };
}

export async function quitarFeriadoAccion(firmaId: string, fecha: string): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) return { error: "Fecha no válida." };
  await db()`DELETE FROM feriados WHERE firma_id = ${firmaId} AND fecha = ${fecha}`;
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Feriado quitado." };
}


// 6c: el nombre de la empresa que crea el trámite. Mientras ONAPI no responda, el propuesto se cambia (queda su historia); al cargar el
// nombre aprobado con su certificado pasa a ser el formal.
export async function cambiarNombreAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    await conEmpresa(empresaId, (tx) => cambiarNombreProvisional(tx, { empresaId, tramiteId, usuarioId: usuario.id, hoy: hoyISO(), nombre: texto(fd, "nombre") }));
    revalidatePath(`/firma/${firmaId}`, "layout");
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, "Nombre propuesto cambiado. Queda en la historia de nombres.");
}

export async function aprobarNombreAccion(firmaId: string, empresaId: string, tramiteId: string, _: Estado, fd: FormData): Promise<Estado> {
  let aviso = "Nombre aprobado guardado: ya es el nombre formal de la empresa.";
  try {
    const { usuario } = await delTramite(firmaId, empresaId, tramiteId);
    const [certificado] = await leerArchivos(fd, "certificado", 1);
    const feriados = await feriadosDe(firmaId);
    const autoriza = await esQuienAutoriza(firmaId, usuario.id);
    const hoy = hoyISO();
    await conEmpresa(empresaId, async (tx) => {
      const { pasoId } = await aprobarNombre(tx, { empresaId, tramiteId, usuarioId: usuario.id, hoy, nombre: texto(fd, "nombre"), certificado });
      // El paso del nombre comercial queda hecho con ese certificado si le toca (si hay un paso anterior abierto, se cierra en su orden).
      if (!pasoId) return;
      const [antes] = await tx`
        SELECT 1 FROM pendientes_tramite p, pendientes_tramite este
         WHERE este.id = ${pasoId} AND p.tramite_id = este.tramite_id AND NOT p.hecho AND p.id <> este.id AND (p.orden, p.creado) < (este.orden, este.creado)`;
      if (antes) return;
      await cambiarPendiente(tx, { tramiteId, pendienteId: pasoId, estado: "hecho", usuarioId: usuario.id, hoy, feriados, autoriza });
      aviso += " El paso del nombre comercial quedó hecho.";
    });
    revalidatePath(`/firma/${firmaId}`, "layout");
  } catch (e) {
    return { error: mensaje(e) };
  }
  return listo(firmaId, empresaId, tramiteId, aviso);
}
