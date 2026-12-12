"use server";

import { revalidatePath } from "next/cache";
import { esUuid, exigirPermiso, misFirmas, soloCliente } from "@/lib/acceso";
import { enviarConDetalle } from "@/lib/correo";
import { conEmpresa, conEmpresas, db, mensajeError } from "@/lib/db";
import { urlApp } from "@/lib/enlaces";
import { facturarAlEntregar, solicitudEntregada } from "@/lib/facturar-trabajo";
import { hoyISO } from "@/lib/montos";
import { armarArchivo } from "@/lib/archivo-compartido";
import { CAMPOS, conAdjunto, type Datos, faltantes, TIPOS_ARCHIVO } from "@/lib/mensajes";
import {
  armarTexto, correoDe, datosDe, deshacerEnvio, ErrorMensaje, nuevoToken, plantillasDe, type Ref, registrarEnvio, TIPOS_REF,
} from "@/lib/mensajes-db";

// Bloque 3, entrega 3c: «Enviar por WhatsApp». Se arma el mensaje, la persona lo revisa y abre WhatsApp; al abrirlo queda en la
// bitácora (con un deshacer). Pide el permiso «exportar» (comparte un PDF) y no lo usan los usuarios de los clientes.

async function acceso(empresaId: string) {
  const a = await exigirPermiso(empresaId, "exportar");
  if (await soloCliente(a.empresa.firma_id, a.usuario.id)) throw new Error("Solo para el equipo de la firma");
  return a;
}

function leerRef(ref: Ref | null): Ref | null {
  if (!ref) return null;
  if (!TIPOS_REF.includes(ref.tipo) || !esUuid(ref.id)) throw new ErrorMensaje("Documento no válido.");
  return { tipo: ref.tipo, id: ref.id };
}

// Solo campos conocidos y cortos (vienen de la pantalla: alertas, por ejemplo).
function leerExtra(extra: Record<string, string> | undefined): Datos {
  const r: Record<string, string> = {};
  for (const [k, v] of Object.entries(extra ?? {})) if ((CAMPOS as readonly string[]).includes(k) && typeof v === "string") r[k] = v.slice(0, k === "requisitos" ? 1500 : 120);
  return r;
}

export type Preparacion = {
  error?: string; clave?: string; nombre?: string; texto?: string; faltan?: string[]; telefono?: string | null; contacto?: string | null;
  grupo?: string | null; token?: string | null; enlace?: string | null; correo?: string | null;
  adjunto?: boolean; firmaId?: string; // adjunto: se envía el archivo en sí, no un enlace
};

export async function prepararMensaje(empresaId: string, clave: string, refEntrada: Ref | null, extra?: Record<string, string>): Promise<Preparacion> {
  const { empresa } = await acceso(empresaId); // fuera del try: si no tiene permiso, lleva a otra pantalla
  try {
    const ref = leerRef(refEntrada);
    const plantilla = (await plantillasDe(empresa.firma_id)).find((p) => p.clave === clave);
    if (!plantilla) return { error: "Ese mensaje no está en la configuración de la firma." };
    const { p, correo } = await conEmpresa(empresaId, async (tx) => ({ p: await datosDe(tx, empresaId, ref), correo: await correoDe(tx, empresaId, ref) }));
    const adjunto = !!p.enlace && TIPOS_ARCHIVO.includes(p.enlace.tipo);
    const token = p.enlace && !adjunto ? nuevoToken() : null;
    const url = token ? `${await urlApp()}/${p.enlace?.tipo === "formulario" ? "f" : p.enlace?.tipo === "firma" ? "firmar" : p.enlace?.tipo === "cronograma" ? "c" : "d"}/${token}` : null;
    const texto = armarTexto(adjunto ? conAdjunto(p.texto || plantilla.texto) : plantilla.texto, adjunto ? { ...p, texto: null } : p, url, leerExtra(extra));
    return {
      clave, nombre: plantilla.nombre, texto, faltan: faltantes(texto), telefono: p.destinatario.telefono, contacto: p.destinatario.nombre,
      grupo: p.destinatario.grupo, token, enlace: p.enlace?.titulo ?? null, correo, adjunto, firmaId: empresa.firma_id,
    };
  } catch (e) {
    return { error: e instanceof ErrorMensaje ? e.message : mensajeError(e) };
  }
}

export async function registrarMensaje(empresaId: string, d: {
  clave: string; texto: string; destino: "contacto" | "elegir" | "correo"; ref: Ref | null; token: string | null;
}): Promise<{ id?: string; error?: string }> {
  const { empresa, usuario, propia: esPropia } = await acceso(empresaId); // fuera del try: si no tiene permiso, lleva a otra pantalla
  try {
    const ref = leerRef(d.ref);
    const plantilla = (await plantillasDe(empresa.firma_id)).find((p) => p.clave === d.clave);
    if (!plantilla) return { error: "Ese mensaje no está en la configuración de la firma." };
    if (d.token !== null && !/^[A-Za-z0-9_-]{20,64}$/.test(d.token)) return { error: "Enlace no válido." };
    // Si va como archivo, se comprueba aquí (no se toma de la pantalla) y para el correo se arma antes de la transacción.
    const previo = await conEmpresa(empresaId, (tx) => datosDe(tx, empresaId, ref));
    const adjunto = !!previo.enlace && TIPOS_ARCHIVO.includes(previo.enlace.tipo);
    const archivo = adjunto && d.destino === "correo" ? await armarArchivo({ tipo: previo.enlace!.tipo as "documento", empresaId, refId: previo.enlace!.refId }) : null;
    if (adjunto && d.destino === "correo" && !archivo) return { error: "El documento ya no está disponible." };
    const id = await conEmpresa(empresaId, async (tx) => {
      const p = await datosDe(tx, empresaId, ref); // lo que se comparte se vuelve a leer aquí, no se toma de la pantalla
      const destino = d.destino === "contacto" || d.destino === "correo" ? d.destino : "elegir";
      const correo = destino === "correo" ? await correoDe(tx, empresaId, ref) : null;
      if (destino === "correo" && !correo) throw new ErrorMensaje("El cliente no tiene correo en su ficha.");
      const envio = await registrarEnvio(tx, {
        empresaId, usuarioId: usuario.id, clave: plantilla.clave, nombre: plantilla.nombre, texto: d.texto, destino,
        telefono: p.destinatario.telefono, correo, ref, enlace: p.enlace, token: adjunto ? null : d.token, adjunto,
      });
      // El correo sale dentro de la misma operación: si no sale, no queda anotado ni cambia nada.
      if (correo) {
        const enlace = d.token ? d.texto.match(/https?:\/\/\S+/g)?.find((u) => u.includes(d.token!)) : undefined;
        const r = await enviarConDetalle({
          para: correo, asunto: `${plantilla.nombre} · Empire Tax & Legal`, titulo: plantilla.nombre, parrafos: d.texto.trim().split(/\n+/),
          boton: enlace ? { texto: "Abrir el documento", url: enlace.replace(/[.,;)]+$/, "") } : undefined, remitente: "Empire Tax & Legal",
          adjuntos: archivo ? [{ nombre: archivo.nombre, contenido: Buffer.from(archivo.datos), tipo: archivo.tipo }] : undefined,
        });
        if (!r.ok) throw new ErrorMensaje(r.error);
      }
      return envio;
    });
    revalidatePath(`/e/${empresaId}`, "layout");
    // Enviar lo terminado de una solicitud es entregarla: queda su factura en borrador, igual que al marcarla a mano (5b).
    // Lo mismo al enviar la entrega del trámite que la completó (6a).
    const solicitudId = ref?.tipo === "entrega_solicitud" ? ref.id : ref?.tipo === "entrega" ? await conEmpresa(empresaId, (tx) => solicitudEntregada(tx, ref.id)) : null;
    if (solicitudId && !esPropia) {
      const [f] = await db()<{ propia: string | null }[]>`SELECT empresa_propia_id AS propia FROM firmas WHERE id = ${empresa.firma_id}`;
      if (f?.propia) {
        const propia = f.propia;
        await conEmpresas((tx, en) => facturarAlEntregar(tx, en, { empresaId, propiaId: propia, solicitudId, usuarioId: usuario.id, hoy: hoyISO() })).catch((e) => console.error(e));
        revalidatePath(`/e/${propia}/facturas`);
      }
      revalidatePath(`/firma/${empresa.firma_id}/solicitudes`);
    }
    return { id };
  } catch (e) {
    return { error: e instanceof ErrorMensaje ? e.message : mensajeError(e) };
  }
}

export async function deshacerMensaje(empresaId: string, mensajeId: string): Promise<{ ok?: boolean; error?: string }> {
  const { empresa, usuario } = await acceso(empresaId); // fuera del try: si no tiene permiso, lleva a otra pantalla
  try {
    if (!esUuid(mensajeId)) return { error: "Ese envío ya no está." };
    const administrador = (await misFirmas(usuario.id)).some((f) => f.id === empresa.firma_id && f.administrador);
    await conEmpresa(empresaId, (tx) => deshacerEnvio(tx, { mensajeId, usuarioId: usuario.id, administrador }));
    revalidatePath(`/e/${empresaId}`, "layout");
    return { ok: true };
  } catch (e) {
    return { error: e instanceof ErrorMensaje ? e.message : mensajeError(e) };
  }
}
