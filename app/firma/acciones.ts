"use server";

import { guardarMarca } from "@/lib/marca-firma";
import { TIPOS_CLIENTE } from "@/lib/ficha";
import { revalidatePath } from "next/cache";
import { accesoFirma, esUuid, exigirPermiso } from "@/lib/acceso";
import { ErrorContable } from "@/lib/asientos";
import { conEmpresa, conUsuario, db, mensajeError } from "@/lib/db";
import { enviarCorreo } from "@/lib/correo";
import { prepararEmpresaPropia } from "@/lib/empresa-propia";
import { fechaValida } from "@/lib/reportes";
import { crearEnlace, enviarEnlace, urlApp } from "@/lib/enlaces";
import { cambiarActivo } from "@/lib/ficha";
import { hoyISO } from "@/lib/montos";
import { guardarResponsabilidades, soltarResponsabilidades } from "@/lib/responsables";
import { avisarCambio, quitarDosPasos } from "@/lib/cuenta-dos-pasos";
import { asegurarUsuario, avisoEnlace, revisarQueQuedeAdministrador } from "@/lib/equipo";
import { esPermiso, TODOS_LOS_PERMISOS } from "@/lib/permisos";
import { esPestana, pestanasAGuardar } from "@/lib/pestanas";
import { accesosDe, leerModulos } from "@/lib/modulos";
import { correosAdministradores, registrar } from "@/lib/plataforma";
import type { Estado } from "../acciones-cuenta";

const texto = (fd: FormData, c: string) => String(fd.get(c) ?? "").trim();

export async function agregarPersona(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId);
  const email = texto(fd, "email").toLowerCase();
  const nombre = texto(fd, "nombre");
  const administrador = fd.get("administrador") === "on";
  const empresaId = texto(fd, "empresa");
  const perfilId = texto(fd, "perfil");
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: "El correo no es válido." };
  if (!administrador && (!!empresaId !== !!perfilId)) return { error: "Elige el cliente y el rol que tendrá en ese cliente." };
  if ((empresaId && !esUuid(empresaId)) || (perfilId && !esUuid(perfilId))) return { error: "Datos no válidos." };
  try {
    const r = await conUsuario(usuario.id, async (tx) => {
      const u = await asegurarUsuario(tx, email, nombre);
      const x = await tx`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firmaId}, ${u.id}, ${administrador}) ON CONFLICT DO NOTHING`;
      if (x.count === 0) throw new ErrorContable("Esa persona ya es parte de la firma");
      if (!administrador && empresaId) {
        const [ok] = await tx`SELECT 1 FROM empresas e JOIN perfiles p ON p.firma_id = e.firma_id
                               WHERE e.id = ${empresaId} AND e.firma_id = ${firmaId} AND p.id = ${perfilId}`;
        if (!ok) throw new ErrorContable("Cliente o rol no válido");
        await tx`INSERT INTO miembros (empresa_id, usuario_id, perfil_id) VALUES (${empresaId}, ${u.id}, ${perfilId})`;
      }
      return { ...u, url: u.nuevo ? await crearEnlace(tx, u.id, "invitacion", usuario.id) : null };
    });
    revalidatePath(`/firma/${firmaId}/equipo`);
    if (r.url) {
      const enviado = await enviarEnlace({ para: email, nombre: r.nombre, url: r.url, tipo: "invitacion", firma: firma.nombre, quien: usuario.nombre });
      return { ok: `${avisoEnlace(email, enviado, r.url)}${empresaId || administrador ? "" : " Asígnale clientes abajo."}` };
    }
    // Ya tenía cuenta: solo se le avisa, entra con su contraseña de siempre.
    await enviarCorreo({
      para: email, asunto: `Acceso a ${firma.nombre}`, titulo: `Hola, ${r.nombre}`,
      parrafos: [`${usuario.nombre} te agregó a la firma ${firma.nombre} en el sistema contable.`, "Entra con tu correo y tu contraseña de siempre."],
      boton: { texto: "Entrar al sistema", url: `${await urlApp()}/entrar` },
    });
    return { ok: `${email} ya tenía cuenta: ahora es parte de la firma y entra con su contraseña de siempre. Asígnale clientes abajo.` };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}

// Envía (o reenvía) a una persona del equipo el enlace para crear su contraseña: sirve si no le llegó la invitación
// o si la olvidó. El enlace anterior deja de servir.
export async function enviarAcceso(firmaId: string, personaId: string, _: Estado): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId);
  if (!esUuid(personaId)) return { error: "Persona no válida." };
  try {
    const r = await conUsuario(usuario.id, async (tx) => {
      const [p] = await tx<{ email: string; nombre: string; verificado: boolean }[]>`
        SELECT u.email, u.nombre, u.correo_verificado IS NOT NULL AS verificado
          FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id WHERE mf.firma_id = ${firmaId} AND mf.usuario_id = ${personaId}`;
      if (!p) throw new ErrorContable("Esa persona no es parte de la firma");
      const tipo = p.verificado ? "recuperacion" as const : "invitacion" as const;
      return { ...p, tipo, url: await crearEnlace(tx, personaId, tipo, usuario.id) };
    });
    const enviado = await enviarEnlace({ para: r.email, nombre: r.nombre, url: r.url, tipo: r.tipo, firma: firma.nombre, quien: usuario.nombre });
    return { ok: avisoEnlace(r.email, enviado, r.url, r.tipo === "invitacion") };
  } catch (e) {
    return { error: mensajeError(e) };
  }
}

export async function guardarAccesos(firmaId: string, personaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (!esUuid(personaId)) return { error: "Persona no válida." };
  try {
    await conUsuario(usuario.id, async (tx) => {
      const [m] = await tx`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${personaId}`;
      if (!m) throw new ErrorContable("Esa persona no es parte de la firma");
      // «Sin negocio»: no ve Contabilidad Empire, el presupuesto ni los reportes del negocio (migración 092). Una administradora no se lo pone a sí misma
      // por descuido ni se lo quita: quien lo cambia es otra.
      const sinNegocio = fd.get("sin_negocio") === "on";
      if (personaId === usuario.id && sinNegocio) throw new ErrorContable("No te puedes quitar a ti misma la contabilidad de Empire");
      await tx`UPDATE miembros_firma SET administrador = ${fd.get("administrador") === "on"}, sin_negocio = ${sinNegocio}
               WHERE firma_id = ${firmaId} AND usuario_id = ${personaId}`;
      await revisarQueQuedeAdministrador(tx, firmaId);
      const empresas = await tx<{ id: string }[]>`SELECT id FROM empresas WHERE firma_id = ${firmaId}`;
      const perfiles = new Set((await tx<{ id: string }[]>`SELECT id FROM perfiles WHERE firma_id = ${firmaId}`).map((p) => p.id));
      for (const { id } of empresas) {
        if (!fd.has(`acceso_${id}`)) continue;
        const perfil = texto(fd, `acceso_${id}`);
        if (!perfil) {
          await tx`DELETE FROM miembros WHERE empresa_id = ${id} AND usuario_id = ${personaId}`;
        } else if (perfiles.has(perfil)) {
          await tx`INSERT INTO miembros (empresa_id, usuario_id, perfil_id) VALUES (${id}, ${personaId}, ${perfil})
                   ON CONFLICT (empresa_id, usuario_id) DO UPDATE SET perfil_id = EXCLUDED.perfil_id`;
        }
      }
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/equipo`);
  return { ok: "Accesos guardados." };
}

// Rediseño por menú, entrega C: activar o inactivar un cliente desde la lista. Solo administradoras.
export async function cambiarActivoCliente(firmaId: string, empresaId: string, activar: boolean, _: Estado): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(empresaId)) return { error: "Cliente no válido." };
  const { empresa } = await exigirPermiso(empresaId, "empresa");
  if (empresa.firma_id !== firmaId) return { error: "Ese cliente no es de esta firma." };
  try {
    if (!(await conEmpresa(empresaId, (tx) => cambiarActivo(tx, empresaId, activar)))) return { error: "Tus empresas no se inactivan desde aquí." };
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: activar ? "Activado." : "Inactivado." };
}

// El tipo de cliente se cambia desde la misma lista. Solo administradoras: quitar «Fijo» detiene su iguala.
export async function cambiarTipoCliente(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  if (!esUuid(empresaId)) return { error: "Cliente no válido." };
  const { empresa } = await exigirPermiso(empresaId, "empresa");
  if (empresa.firma_id !== firmaId) return { error: "Ese cliente no es de esta firma." };
  const tipo = String(fd.get("tipo") ?? "");
  if (tipo && !(tipo in TIPOS_CLIENTE)) return { error: "Tipo de cliente no válido." };
  try {
    await conEmpresa(empresaId, (tx) => tx`UPDATE empresas SET tipo_cliente = ${tipo || null} WHERE id = ${empresaId} AND NOT contabilidad_propia`);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: "Tipo de cliente guardado." };
}

// «Responsable de» (entrega D): qué renglones del cronograma le tocan a una persona y si envía las entregas de los trámites.
export async function guardarResponsableDe(firmaId: string, personaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (!esUuid(personaId)) return { error: "Persona no válida." };
  try {
    await conUsuario(usuario.id, (tx) => guardarResponsabilidades(tx, {
      firmaId, personaId, plantillas: fd.getAll("responsabilidad").map(String).filter(esUuid), entregas: fd.get("entregas") === "on", agenda: fd.get("agenda") === "on", hoy: hoyISO(),
    }));
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Guardado. Las tareas pendientes de este mes en adelante quedaron repartidas así." };
}

export async function quitarDeFirma(firmaId: string, personaId: string, _: Estado): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  try {
    await conUsuario(usuario.id, async (tx) => {
      await tx`DELETE FROM miembros WHERE usuario_id = ${personaId} AND empresa_id IN (SELECT id FROM empresas WHERE firma_id = ${firmaId})`;
      await soltarResponsabilidades(tx, firmaId, personaId);
      await tx`DELETE FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${personaId}`;
      await revisarQueQuedeAdministrador(tx, firmaId);
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/equipo`);
  return { ok: "La persona ya no tiene acceso a la firma." };
}

export async function guardarPerfil(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  const id = texto(fd, "id");
  const nombre = texto(fd, "nombre");
  const permisos = fd.getAll("permisos").map(String).filter(esPermiso);
  const marcadas = fd.getAll("pestanas").map(String).filter(esPestana);
  const paraClientes = fd.get("para_clientes") === "on";
  if (!nombre) return { error: "Escribe el nombre del rol." };
  if (marcadas.length === 0) return { error: "Marca al menos una pestaña." };
  if (!permisos.includes("ver")) permisos.unshift("ver");
  // Todas las comunes marcadas se guarda como «todas» (NULL), así las pestañas que se agreguen después también las ve; las
  // privadas de la socia solo si se marcan a propósito.
  const pestanas = pestanasAGuardar(marcadas);
  try {
    await conUsuario(usuario.id, async (tx) => {
      if (id) {
        const [p] = await tx<{ nombre: string; sistema: boolean }[]>`SELECT nombre, sistema FROM perfiles WHERE id = ${id} AND firma_id = ${firmaId}`;
        if (!p) throw new ErrorContable("El rol no existe");
        // El rol Administrador siempre ve todo y tiene todos los permisos.
        const admin = p.sistema && p.nombre === "Administrador";
        await tx`UPDATE perfiles SET nombre = ${p.sistema ? p.nombre : nombre}, permisos = ${admin ? TODOS_LOS_PERMISOS : permisos},
                 pestanas = ${admin ? null : pestanas}, para_clientes = ${admin ? false : paraClientes} WHERE id = ${id}`;
      } else {
        await tx`INSERT INTO perfiles (firma_id, nombre, permisos, pestanas, para_clientes) VALUES (${firmaId}, ${nombre}, ${permisos}, ${pestanas}, ${paraClientes})`;
      }
    });
  } catch (e) {
    const err = e as { code?: string };
    return { error: err.code === "23505" ? "Ya hay un rol con ese nombre." : mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: id ? "Rol actualizado." : `Rol «${nombre}» creado.` };
}

export async function eliminarPerfil(firmaId: string, perfilId: string, _: Estado): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  try {
    await conUsuario(usuario.id, async (tx) => {
      const [p] = await tx<{ sistema: boolean; usos: number }[]>`
        SELECT sistema, (SELECT count(*)::int FROM miembros WHERE perfil_id = perfiles.id) AS usos
          FROM perfiles WHERE id = ${perfilId} AND firma_id = ${firmaId}`;
      if (!p) throw new ErrorContable("El perfil no existe");
      if (p.sistema) throw new ErrorContable("Los perfiles base no se eliminan; puedes ajustar sus permisos");
      if (p.usos > 0) throw new ErrorContable(`El perfil está asignado ${p.usos} ${p.usos === 1 ? "vez" : "veces"}; cambia esos accesos primero`);
      await tx`DELETE FROM perfiles WHERE id = ${perfilId}`;
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}/perfiles`);
  return { ok: "Perfil eliminado." };
}

// Nombre y RNC de la firma (salen arriba en todas las pantallas y en los correos de acceso).
export async function guardarFirma(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  const nombre = texto(fd, "nombre");
  const rnc = texto(fd, "rnc").replace(/[-\s]/g, "");
  if (!nombre) return { error: "Escribe el nombre de la firma." };
  if (rnc && !/^(\d{9}|\d{11})$/.test(rnc)) return { error: "El RNC debe tener 9 dígitos (o 11 si es cédula)." };
  const arranque = texto(fd, "fecha_arranque");
  if (arranque && !fechaValida(arranque)) return { error: "La fecha de «Trabajar desde» no es válida." };
  try {
    // alta_clientes: la página pública «Crear mi cuenta» de la aplicación (bloque 8a).
    await conUsuario(usuario.id, (tx) => tx`UPDATE firmas SET nombre = ${nombre}, rnc = ${rnc || null}, fecha_arranque = ${arranque || null},
                                                 alta_clientes = ${fd.get("alta_clientes") === "on"} WHERE id = ${firmaId}`);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Datos de la firma guardados." };
}

// Logo y colores de la firma (fase 2, entrega 13a). Solo administradoras.
export async function guardarMarcaFirma(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  try {
    await guardarMarca(firmaId, fd);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Logo y colores guardados." };
}

// Empresa propia de la firma (bloque 1b): su contabilidad se lleva como un cliente más. Al marcarla, cada otra empresa de la
// firma queda como cliente en su facturación (lo hace la base) y se le crean las unidades de negocio y las cuentas propias.
// Volver a marcarla la misma solo completa lo que falte.
export async function marcarEmpresaPropia(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  const empresaId = texto(fd, "empresa");
  if (empresaId && !esUuid(empresaId)) return { error: "Elige una de las empresas de la firma." };
  let mensaje = "La firma ya no tiene empresa propia marcada.";
  try {
    await conUsuario(usuario.id, async (tx) => {
      await tx`UPDATE firmas SET empresa_propia_id = ${empresaId || null} WHERE id = ${firmaId}`;
      if (!empresaId) return;
      await tx`SELECT set_config('app.empresa_id', ${empresaId}, true)`;
      await tx`SET LOCAL ROLE contable_app`;
      const r = await prepararEmpresaPropia(tx, empresaId);
      const [{ n }] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM clientes WHERE empresa_vinculada_id IS NOT NULL`;
      mensaje = [
        `Empresa propia guardada. ${n} ${n === 1 ? "cliente queda enlazado" : "clientes quedan enlazados"} con su facturación.`,
        r.unidades.length ? `Unidades nuevas: ${r.unidades.join(", ")}.` : "",
        r.cuentas.length ? `Cuentas nuevas: ${r.cuentas.join(", ")}.` : "",
        ...r.avisos,
      ].filter(Boolean).join(" ");
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  if (empresaId) revalidatePath(`/e/${empresaId}`, "layout");
  return { ok: mensaje };
}

// Persona del equipo que se ocupa de un cliente.
export async function asignarResponsable(firmaId: string, empresaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  const responsable = texto(fd, "responsable");
  if (!esUuid(empresaId) || (responsable && !esUuid(responsable))) return { error: "Datos no válidos." };
  try {
    await conUsuario(usuario.id, async (tx) => {
      if (responsable) {
        const [m] = await tx`SELECT 1 FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${responsable}`;
        if (!m) throw new ErrorContable("Esa persona no es parte de la firma");
      }
      await tx`SELECT set_config('app.empresa_id', ${empresaId}, true)`;
      const r = await tx`UPDATE empresas SET responsable_id = ${responsable || null} WHERE id = ${empresaId} AND firma_id = ${firmaId}`;
      if (r.count === 0) throw new ErrorContable("Cliente no encontrado");
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Responsable guardado." };
}

// Para quien perdió el celular y sus códigos de recuperación: el administrador le quita la verificación en dos pasos
// (se cierran sus sesiones y se le avisa por correo). La vuelve a configurar en Mi cuenta al entrar.
export async function reiniciarDosPasos(firmaId: string, personaId: string, _: Estado): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId);
  if (!esUuid(personaId) || personaId === usuario.id) return { error: "Persona no válida." };
  let persona: { email: string; nombre: string } | undefined;
  try {
    persona = await conUsuario(usuario.id, async (tx) => {
      const [p] = await tx<{ email: string; nombre: string }[]>`
        SELECT u.email, u.nombre FROM miembros_firma mf JOIN usuarios u ON u.id = mf.usuario_id
         WHERE mf.firma_id = ${firmaId} AND mf.usuario_id = ${personaId} AND u.dos_pasos_desde IS NOT NULL`;
      if (!p) throw new ErrorContable("Esa persona no tiene la verificación en dos pasos activa");
      await quitarDosPasos(tx, personaId);
      await tx`DELETE FROM sesiones WHERE usuario_id = ${personaId}`;
      return p;
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  await avisarCambio(persona!.email, persona!.nombre, `${usuario.nombre} (${firma.nombre}) quitó tu verificación en dos pasos`,
    "Se cerraron tus sesiones. Al entrar, configúrala de nuevo en Mi cuenta con tu celular.");
  revalidatePath(`/firma/${firmaId}/equipo`);
  return { ok: "Verificación en dos pasos quitada. La persona la configura de nuevo al entrar." };
}

// Supervisión de la plataforma: un administrador de la firma la permite por 24 horas, 7 días o hasta quitarla, y la quita
// cuando quiera (también termina cualquier supervisión en curso). Cada cambio va al registro y se avisa a los administradores.
const DURACIONES: Record<string, { horas: number | null; texto: string }> = {
  "24h": { horas: 24, texto: "por 24 horas" }, "7d": { horas: 24 * 7, texto: "por 7 días" }, siempre: { horas: null, texto: "hasta que se quite" },
};

async function avisarSupervision(firmaId: string, firmaNombre: string, asunto: string, parrafo: string) {
  for (const a of await correosAdministradores(firmaId)) {
    await enviarCorreo({ para: a.email, asunto, titulo: asunto, parrafos: [`Hola, ${a.nombre}.`, parrafo, `Firma: ${firmaNombre}. Lo ves en Personas y accesos.`],
      boton: { texto: "Ver Personas y accesos", url: `${await urlApp()}/firma/${firmaId}/equipo` } });
  }
}

export async function darPermisoSupervision(firmaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId);
  const d = DURACIONES[texto(fd, "duracion")];
  if (!d) return { error: "Elige por cuánto tiempo." };
  try {
    await db()`
      INSERT INTO permisos_supervision (firma_id, hasta, otorgado_por)
      VALUES (${firmaId}, ${d.horas === null ? null : new Date(Date.now() + d.horas * 3_600_000)}, ${usuario.id})
      ON CONFLICT (firma_id) DO UPDATE SET hasta = EXCLUDED.hasta, otorgado_por = EXCLUDED.otorgado_por, otorgado_en = now()`;
    await registrar(usuario, firma, "permiso_dado", d.texto);
  } catch (e) {
    return { error: mensajeError(e) };
  }
  await avisarSupervision(firmaId, firma.nombre, "Se permitió la supervisión de la plataforma",
    `${usuario.nombre} permitió que la dueña de la plataforma vea los datos de la firma en solo lectura ${d.texto}. Cada entrada pide un motivo, dura una hora y queda registrada.`);
  revalidatePath(`/firma/${firmaId}/equipo`);
  return { ok: `Supervisión permitida ${d.texto}.` };
}

export async function quitarPermisoSupervision(firmaId: string, _: Estado): Promise<Estado> {
  const { usuario, firma } = await accesoFirma(firmaId);
  try {
    const r = await db()`DELETE FROM permisos_supervision WHERE firma_id = ${firmaId}`;
    if (r.count === 0) return { error: "La supervisión no estaba permitida." };
    await db()`UPDATE supervisiones SET terminada_en = now() WHERE firma_id = ${firmaId} AND terminada_en IS NULL AND expira > now()`;
    await registrar(usuario, firma, "permiso_quitado");
  } catch (e) {
    return { error: mensajeError(e) };
  }
  await avisarSupervision(firmaId, firma.nombre, "Se quitó el permiso de supervisión",
    `${usuario.nombre} quitó el permiso de supervisión de la plataforma. Si había una supervisión en curso, terminó.`);
  revalidatePath(`/firma/${firmaId}/equipo`);
  return { ok: "Permiso de supervisión quitado." };
}

// Permisos propios de una persona del equipo (rediseño R6): casillas por sección y alcance. Solo una administradora los cambia.
export async function guardarModulos(firmaId: string, personaId: string, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId);
  if (!esUuid(personaId)) return { error: "Persona no válida." };
  const modulos = leerModulos(fd);
  if (!Object.keys(modulos).length) return { error: "Marca al menos un módulo. Si ya no trabaja con la firma, usa «Quitar de la firma»." };
  const a = accesosDe(modulos, { aprobar: fd.get("aprobar") === "on", conAprobacion: fd.get("con_aprobacion") === "on" });
  try {
    await conUsuario(usuario.id, async (tx) => {
      const [m] = await tx<{ administrador: boolean }[]>`SELECT administrador FROM miembros_firma WHERE firma_id = ${firmaId} AND usuario_id = ${personaId}`;
      if (!m) throw new ErrorContable("Esa persona no es parte de la firma");
      if (m.administrador) throw new ErrorContable("Una administradora ya ve todo: no se le marcan módulos");
      await tx`UPDATE miembros_firma SET modulos = ${tx.json(modulos)},
                 permisos_clientes = ${a.permisosClientes}, pestanas_clientes = ${a.pestanasClientes}, alcance = 'todos', clientes = '{}'::uuid[],
                 permisos_empire = ${a.permisosEmpire}, pestanas_empire = ${a.pestanasEmpire},
                 crear_clientes = ${fd.get("crear_clientes") === "on"}, permisos_por = ${usuario.nombre}, permisos_en = now()
               WHERE firma_id = ${firmaId} AND usuario_id = ${personaId}`;
    });
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Módulos guardados. Valen desde su próxima pantalla." };
}
