"use server";

import { headers } from "next/headers";
import { archivoPorToken, ErrorFirma, firmarPorToken, leerFirma, porToken, rechazarPorToken } from "@/lib/firma-digital";
import { enviarConDetalle } from "@/lib/correo";
import { conEmpresa, mensajeError } from "@/lib/db";
import { correoDe } from "@/lib/mensajes-db";
import type { Estado } from "../acciones-cuenta";

// Prioridad 3 · P3e: las dos cosas que hace el cliente desde el enlace, sin cuenta: firmar o decir por qué no firma. Se guarda la dirección de internet y el
// dispositivo desde los que se hizo.

async function origen() {
  const h = await headers();
  return { ip: h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || null, agente: h.get("user-agent") };
}

// La copia firmada se le manda al cliente por correo: al que escriba al firmar y, si no, al de su ficha. Si no sale, la firma ya quedó
// guardada y la copia se baja desde la misma página.
async function enviarCopia(token: string, escrito: string): Promise<string | null> {
  try {
    const s = await porToken(token);
    const copia = await archivoPorToken(token, "firmado");
    if (!s || !copia) return null;
    const para = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(escrito) ? escrito : await conEmpresa(s.empresa_id, (tx) => correoDe(tx, s.empresa_id, null));
    if (!para) return null;
    const r = await enviarConDetalle({
      para, asunto: `Copia firmada: ${copia.titulo}`, titulo: "Su copia firmada", parrafos: [`Le adjuntamos la copia firmada de «${copia.titulo}».`, `La copia también queda guardada en ${s.firma}.`],
      remitente: s.firma, adjuntos: [{ nombre: `${copia.titulo} (firmado).pdf`.replace(/[^\p{L}\p{N} ._()-]/gu, ""), contenido: Buffer.from(copia.bytes), tipo: "application/pdf" }],
    });
    return r.ok ? para : null;
  } catch (e) {
    console.error("No se pudo enviar la copia firmada", e);
    return null;
  }
}

export async function firmarDocumento(token: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const datos = leerFirma(fd);
    const { ip, agente } = await origen();
    await firmarPorToken(token, datos, ip, agente);
  } catch (e) {
    return { error: e instanceof ErrorFirma ? e.message : mensajeError(e) };
  }
  const enviada = await enviarCopia(token, String(fd.get("correo") ?? "").trim().slice(0, 200));
  return { ok: `Listo: el documento quedó firmado. ${enviada ? `Le enviamos una copia a ${enviada}. ` : ""}Puede bajar su copia aquí abajo.` };
}

export async function rechazarDocumento(token: string, _: Estado, fd: FormData): Promise<Estado> {
  try {
    const { ip } = await origen();
    await rechazarPorToken(token, String(fd.get("motivo") ?? ""), ip);
  } catch (e) {
    return { error: e instanceof ErrorFirma ? e.message : mensajeError(e) };
  }
  return { ok: "Gracias. Le avisamos a la firma que no firmó y por qué." };
}
