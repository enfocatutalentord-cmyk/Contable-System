import { readFile } from "node:fs/promises";
import path from "node:path";
import { conEmpresa } from "./db";
import { informeDe, revisar } from "./informe-financiero";
import { dictamenDocx, estadosDocx, type Cliente } from "./informe-word";
import { membreteDe, type Membrete } from "./membrete";
import { medidasImagen } from "./imagenes-pdf";
import { ponerMembrete } from "./plantillas-word";
import { verRnc } from "./plantillas-documento";
import { verMonto } from "./montos";
import { leerFicha } from "./ficha";

export type Documento = "estados" | "dictamen";
export const NOMBRE_DOCUMENTO: Record<Documento, string> = { estados: "Estados financieros", dictamen: "Dictamen del auditor" };

async function clienteDe(empresaId: string): Promise<Cliente> {
  return conEmpresa(empresaId, async (tx) => {
    const [e] = await tx<{ nombre: string; rnc: string | null; direccion: string | null; actividad: string | null }[]>`
      SELECT nombre, rnc, direccion, actividad_economica AS actividad FROM empresas WHERE id = ${empresaId}`;
    const { ficha, socios } = await leerFicha(tx, empresaId, false);
    const f = typeof ficha.fecha_constitucion === "string" ? ficha.fecha_constitucion.split("-").reverse().join("/") : "";
    return {
      nombre: e.nombre, rnc: verRnc(e.rnc), direccion: e.direccion ?? "", actividad: e.actividad ?? "", constituida: f,
      ciudad: String(ficha.municipio ?? ""), capital: ficha.capital_social ? verMonto(ficha.capital_social) : "",
      socios: socios.map((s) => ({ nombre: s.nombre, porcentaje: s.porcentaje ? String(Number(s.porcentaje)) : "" })),
    };
  });
}

// El dictamen sale con el membrete de Empire: el de su ficha y, si no tiene logo cargado, el logo de la marca.
async function membreteDeFirma(empireId: string | null): Promise<Membrete> {
  const m = empireId ? await conEmpresa(empireId, (tx) => membreteDe(tx, empireId)) : { logo: null, datos: [] };
  if (m.logo) return m;
  const bytes = await readFile(path.join(process.cwd(), "public", "marca", "logo.png"));
  return { ...m, logo: { tipo: "image/png", bytes: new Uint8Array(bytes), ...medidasImagen("image/png", bytes)! } };
}

export async function archivoInforme(d: {
  empresa: { id: string; rnc: string | null }; firma: { nombre: string; rnc: string | null; empireId: string | null }; cierre: string; documento: Documento;
}) {
  const { datos, guardado } = await conEmpresa(d.empresa.id, (tx) => informeDe(tx, d.cierre));
  if (!guardado) return "Primero escribe y guarda los montos.";
  const problemas = revisar(datos);
  if (problemas.length) return problemas[0];
  const cliente = await clienteDe(d.empresa.id);
  const bytes = d.documento === "estados"
    ? ponerMembrete(estadosDocx(datos, cliente, d.cierre), await conEmpresa(d.empresa.id, (tx) => membreteDe(tx, d.empresa.id)))
    : ponerMembrete(dictamenDocx(datos, cliente, d.cierre, { nombre: d.firma.nombre, rnc: verRnc(d.firma.rnc) || "133-09734-6" }), await membreteDeFirma(d.firma.empireId));
  const nombre = `${d.documento === "estados" ? "Estados_financieros" : "Dictamen"}_${d.empresa.rnc ?? "cliente"}_${d.cierre.replaceAll("-", "")}.docx`;
  return { nombre, datos: bytes };
}
