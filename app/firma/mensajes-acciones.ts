"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { accesoFirma, esUuid, soloCliente } from "@/lib/acceso";
import { conEmpresa, db, mensajeError } from "@/lib/db";
import { ErrorMensaje, quitarEnlace } from "@/lib/mensajes-db";
import { CUANDO, GRUPOS, MEDIOS, MODOS } from "@/lib/mensajes-programados";
import { hoyISO } from "@/lib/montos";
import type { Estado } from "../acciones-cuenta";

// Bloque 3, entrega 3c: los mensajes predeterminados los cambia un administrador de la firma (Patricia); un enlace compartido lo
// puede retirar cualquiera del equipo.

export async function guardarMensajeAccion(firmaId: string, plantillaId: string | null, _: Estado, fd: FormData): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId); // solo administradores
  const nombre = String(fd.get("nombre") ?? "").trim().replace(/\s+/g, " ");
  const texto = String(fd.get("texto") ?? "").trim();
  const medio = String(fd.get("medio") ?? "whatsapp"), modo = String(fd.get("modo") ?? "manual");
  const cuando = String(fd.get("cuando") ?? "ninguno"), grupo = String(fd.get("grupo") ?? "ninguno");
  if (plantillaId && !esUuid(plantillaId)) return { error: "Ese mensaje no existe." };
  if (!nombre || nombre.length > 80) return { error: "Ponle un nombre (hasta 80 caracteres)." };
  if (!texto || texto.length > 2000) return { error: "El texto va de 1 a 2,000 caracteres." };
  if (!(medio in MEDIOS) || !(modo in MODOS) || !(cuando in CUANDO) || !(grupo in GRUPOS)) return { error: "Revisa las opciones." };
  if (modo === "automatico" && medio !== "correo") return { error: "Automático solo puede salir por correo: WhatsApp no deja enviar solo." };
  if (modo === "automatico" && cuando === "ninguno") return { error: "Para que sea automático hay que decir cuándo sale." };
  const dia = cuando === "semanal" ? Number(fd.get("dia_semana")) : cuando === "mensual" ? Number(fd.get("dia_mes")) : null;
  if (dia !== null && !(Number.isInteger(dia) && dia >= 1 && dia <= (cuando === "semanal" ? 7 : 31))) return { error: "Di qué día sale." };
  const datos = { nombre, texto, medio, modo, cuando, dia, grupo };
  const hoy = hoyISO();
  let nuevo: string | null = null;
  try {
    if (plantillaId) {
      // Si se le cambia cuándo sale, o vuelve de estar pausado, corre desde hoy.
      const r = await db()`
        UPDATE plantillas_mensaje SET ${db()({ ...datos, activo: fd.get("activo") === "on" })}, editado_por = ${usuario.id}, editado = now(),
               desde_fecha = CASE WHEN cuando <> ${cuando} OR modo <> ${modo} OR NOT activo THEN ${hoy}::date ELSE desde_fecha END
         WHERE id = ${plantillaId} AND firma_id = ${firmaId}`;
      if (!r.count) return { error: "Ese mensaje no existe." };
    } else {
      const [p] = await db()<{ id: string }[]>`
        INSERT INTO plantillas_mensaje ${db()({ ...datos, firma_id: firmaId, clave: `propia_${randomUUID().slice(0, 8)}`, desde_fecha: hoy })}
        RETURNING id`;
      await db()`UPDATE plantillas_mensaje SET orden = (SELECT COALESCE(max(orden), 0) + 1 FROM plantillas_mensaje WHERE firma_id = ${firmaId}) WHERE id = ${p.id}`;
      nuevo = p.id;
    }
  } catch (e) {
    return { error: mensajeError(e) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  if (nuevo) redirect(`/firma/${firmaId}/mensajes/${nuevo}`);
  return { ok: "Mensaje guardado." };
}

// Agrega o quita a mano un cliente del grupo de un mensaje. Sin `empresaId`, toma el elegido en el formulario.
export async function clienteDelMensajeAccion(firmaId: string, plantillaId: string, empresaId: string, incluido: boolean, _: Estado, fd: FormData): Promise<Estado> {
  await accesoFirma(firmaId);
  const empresa = empresaId || String(fd.get("empresa") ?? "");
  if (!esUuid(plantillaId) || !esUuid(empresa)) return { error: "Elige un cliente." };
  const r = await db()`
    INSERT INTO mensaje_clientes (plantilla_id, empresa_id, incluido)
    SELECT p.id, e.id, ${incluido} FROM plantillas_mensaje p JOIN empresas e ON e.firma_id = p.firma_id
     WHERE p.id = ${plantillaId} AND p.firma_id = ${firmaId} AND e.id = ${empresa}
    ON CONFLICT (plantilla_id, empresa_id) DO UPDATE SET incluido = excluded.incluido`;
  if (!r.count) return { error: "No se pudo cambiar." };
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: incluido ? "Agregado." : "Quitado." };
}

export async function retirarEnlace(firmaId: string, empresaId: string, enlaceId: string): Promise<Estado> {
  const { usuario } = await accesoFirma(firmaId, false);
  if (await soloCliente(firmaId, usuario.id)) return { error: "Solo para el equipo de la firma." };
  if (!esUuid(empresaId) || !esUuid(enlaceId)) return { error: "Ese enlace no existe." };
  const [e] = await db()`SELECT 1 FROM empresas WHERE id = ${empresaId} AND firma_id = ${firmaId}`;
  if (!e) return { error: "Ese enlace no existe." };
  try {
    await conEmpresa(empresaId, (tx) => quitarEnlace(tx, enlaceId, usuario.id));
  } catch (x) {
    return { error: x instanceof ErrorMensaje ? x.message : mensajeError(x) };
  }
  revalidatePath(`/firma/${firmaId}`, "layout");
  return { ok: "Enlace retirado: ya no descarga el documento." };
}
