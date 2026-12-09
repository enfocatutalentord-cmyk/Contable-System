"use server";

import { accesoFirma, soloCliente } from "@/lib/acceso";
import { consultarTimbre, urlDeTimbre, urlDelQr, type EstadoTimbre } from "@/lib/consulta-dgii";
import { buscarRnc } from "@/lib/padron-db";
import { normalizarRnc } from "@/lib/padron";
import { estadoRnc } from "@/lib/verificacion-606";
import { identificacionValida, leerNcf, leerQr, SIN_CREDITO, TIPOS_NCF } from "@/lib/validar-fiscal";

// Entrega 7: Consultas DGII (Impuestos). Verificar al momento un RNC o una cédula, un NCF o e-NCF y el código QR de una factura electrónica.
// Solo lo usa el equipo de la firma. No guarda nada. Lo que no se pudo comprobar se dice; nada se da por válido sin haberlo comprobado.

async function equipo(fid: string) {
  const { usuario } = await accesoFirma(fid, false);
  if (await soloCliente(fid, usuario.id)) throw new Error("Solo el equipo de la firma");
}

export type RespRnc =
  | { tipo: "invalido"; texto: string }
  | { tipo: "sin_padron" }
  | { tipo: "no_esta"; al: string; rnc: string; digito: boolean }
  | { tipo: "encontrado"; al: string; rnc: string; digito: boolean; situacion: "activo" | "inactivo" | "desconocido";
      nombre: string; comercial: string | null; actividad: string | null; estado: string | null; regimen: string | null; inicio: string | null };

// RNC (9 dígitos) o cédula (11): lo que dice el padrón de la DGII cargado en la plataforma y si el dígito verificador cuadra.
export async function consultarRncDgii(fid: string, valor: string): Promise<RespRnc> {
  await equipo(fid);
  const rnc = normalizarRnc(String(valor ?? "").slice(0, 30));
  if (!/^(\d{9}|\d{11})$/.test(rnc)) return { tipo: "invalido", texto: "Escribe un RNC de 9 dígitos o una cédula de 11." };
  const digito = identificacionValida(rnc);
  const r = await buscarRnc(rnc);
  if (r.tipo === "sin_padron") return { tipo: "sin_padron" };
  if (r.tipo === "invalido") return { tipo: "invalido", texto: "Ese número no tiene la forma de un RNC o una cédula." };
  const al = r.al.toISOString().slice(0, 10);
  if (r.tipo === "no_esta") return { tipo: "no_esta", al, rnc, digito };
  const d = r.datos;
  return { tipo: "encontrado", al, rnc, digito, situacion: estadoRnc(d.estado), nombre: d.nombre, comercial: d.nombre_comercial, actividad: d.actividad, estado: d.estado, regimen: d.regimen, inicio: d.fecha_inicio };
}

export type RespTimbre = { ok: true; estado: EstadoTimbre; texto: string } | { ok: false; motivo: string };
export type RespNcf =
  | { ok: false; error: string }
  | { ok: true; ncf: string; tipo: string; nombreTipo: string; electronico: boolean; credito: boolean; emisor: RespRnc | null; timbre: RespTimbre | null; nota: string };

// NCF o e-NCF. El de serie B solo se puede revisar en su forma: la consulta de la DGII para esos números no se deja usar desde un programa.
// El e-NCF se consulta en la DGII con los datos que se den (con el QR de la factura el resultado es el exacto).
export async function consultarNcfDgii(fid: string, fd: FormData): Promise<RespNcf> {
  await equipo(fid);
  const n = leerNcf(String(fd.get("ncf") ?? "").slice(0, 30));
  if (!n) return { ok: false, error: "Ese NCF no tiene la forma de un comprobante de la DGII (B y 10 dígitos, o E y 12) o es de un tipo que no existe." };
  const rncEmisor = normalizarRnc(String(fd.get("rnc") ?? "").slice(0, 30));
  const emisor = rncEmisor ? await consultarRncDgii(fid, rncEmisor) : null;
  const electronico = n.tipo.startsWith("E");
  let timbre: RespTimbre | null = null;
  let nota = electronico
    ? "Para saber si la DGII tiene el e-CF aceptado hace falta el RNC del emisor y el código de seguridad (viene en el QR de la factura: con el QR el resultado es el exacto)."
    : "La serie B se revisa en su forma, el tipo y el RNC del emisor. Si el NCF está vencido o fuera del rango autorizado solo lo dice la DGII en su página.";
  if (electronico) {
    const dato = (k: string) => String(fd.get(k) ?? "").trim().slice(0, 60);
    if (rncEmisor && dato("codigo")) {
      const url = urlDeTimbre({ RncEmisor: rncEmisor, RncComprador: normalizarRnc(dato("comprador")), ENCF: n.ncf, FechaEmision: dato("fecha"), MontoTotal: dato("monto"), CodigoSeguridad: dato("codigo") }, n.tipo === "E32");
      const r = await consultarTimbre(url);
      timbre = r.ok ? { ok: true, estado: r.estado, texto: r.texto } : { ok: false, motivo: r.motivo };
      nota = "Resultado con los datos escritos: si la DGII no la encuentra, puede faltar un dato (fecha de emisión o monto). Con el código QR de la factura se consulta con todos sus datos.";
    }
  }
  return { ok: true, ncf: n.ncf, tipo: n.tipo, nombreTipo: TIPOS_NCF[n.tipo], electronico, credito: !SIN_CREDITO.includes(n.tipo), emisor, timbre, nota };
}

export type RespQr =
  | { ok: false; error: string }
  | { ok: true; datos: { ncf: string | null; rncEmisor: string | null; rncComprador: string | null; fecha: string | null; total: string | null; codigo: string | null };
      emisor: RespRnc | null; timbre: RespTimbre };

// El texto del código QR de una factura electrónica (lo lee el navegador de la foto): se consulta en la DGII al instante.
export async function consultarQrDgii(fid: string, texto: string): Promise<RespQr> {
  await equipo(fid);
  const q = leerQr(String(texto ?? "").slice(0, 1500));
  if (!q || !q.ncf) return { ok: false, error: "Ese código no es el QR de una factura electrónica de la DGII." };
  const emisor = q.rncEmisor ? await consultarRncDgii(fid, q.rncEmisor) : null;
  const dir = urlDelQr(q.url);
  const r = dir ? await consultarTimbre(dir) : ({ ok: false, motivo: "Esa dirección no es de la consulta de la DGII." } as const);
  return {
    ok: true,
    datos: { ncf: q.ncf, rncEmisor: q.rncEmisor, rncComprador: q.rncComprador, fecha: q.fecha, total: q.total, codigo: q.codigo },
    emisor, timbre: r.ok ? { ok: true, estado: r.estado, texto: r.texto } : { ok: false, motivo: r.motivo },
  };
}
