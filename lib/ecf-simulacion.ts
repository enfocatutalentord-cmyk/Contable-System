// Paso 4 de la certificación (portal CerteCF, «Pruebas de simulación»): el portal no da datos; pide los mismos tipos y cantidades de
// comprobantes con números e-NCF que no se hayan usado. Se parte de los casos del Paso 2 (etapa 2): cada uno se copia con un número
// nuevo, la fecha y hora de firma de ahora, las referencias de las notas apuntando a los números nuevos y el código de seguridad
// del resumen igual al de su factura íntegra nueva; todo vuelve a firmarse con el certificado de quien lo pide.
import { bitacora, ErrorContable } from "./asientos.ts";
import type { Tx } from "./db";
import { abrirCertificado } from "./ecf-emision.ts";
import { codigoSeguridad, firmarXml } from "./ecf-firma.ts";
import { fechaHoraFirma } from "./ecf-xml.ts";

export const SALTO_SIMULACION = 100;   // E310000000001 → E310000000101

export const encfNuevo = (encf: string, salto = SALTO_SIMULACION) => `${encf.slice(0, 3)}${String(Number(encf.slice(3)) + salto).padStart(10, "0")}`;

const sinFirma = (xml: string) => xml.replace(/<Signature[\s\S]*<\/Signature>/, "");
const poner = (xml: string, etiqueta: string, valor: string) => xml.replace(new RegExp(`(<${etiqueta}>)[^<]*(</${etiqueta}>)`), `$1${valor}$2`);

type Base = { caso: string; clase: "ecf" | "rfce"; tipo: string; encf: string; monto_total: string | null; archivo: string; xml: string };
export type Copia = { caso: string; clase: "ecf" | "rfce"; tipo: string; encf: string; monto_total: string | null; archivo: string; xml: string; codigo: string };

// Pura: arma las copias firmadas (las íntegras primero, para que cada resumen lleve el código de la suya).
export function copiasDeSimulacion(base: Base[], cert: { llavePem: string; certBase64: string }, ahora: Date): Copia[] {
  const mapa = new Map(base.filter((b) => b.clase === "ecf").map((b) => [b.encf, encfNuevo(b.encf)]));
  const firma = fechaHoraFirma(ahora);
  const codigos = new Map<string, string>();
  const salida: Copia[] = [];
  for (const b of [...base.filter((x) => x.clase === "ecf"), ...base.filter((x) => x.clase === "rfce")]) {
    const nuevo = encfNuevo(b.encf);
    let xml = sinFirma(b.xml);
    xml = poner(xml, "eNCF", nuevo);
    xml = poner(xml, "FechaHoraFirma", firma);
    xml = xml.replace(/(<NCFModificado>)([^<]*)(<\/NCFModificado>)/g, (_m, a, v, c) => `${a}${mapa.get(v) ?? v}${c}`);
    if (b.clase === "rfce") {
      const c = codigos.get(b.encf);
      if (!c) throw new ErrorContable(`El resumen ${b.encf} no tiene su factura íntegra en el set`);
      xml = poner(xml, "CodigoSeguridadeCF", c);
    }
    const firmado = firmarXml(xml, cert);
    const codigo = codigoSeguridad(firmado);
    if (b.clase === "ecf") codigos.set(b.encf, codigo);
    salida.push({ caso: `${b.caso}-S`, clase: b.clase, tipo: b.tipo, encf: nuevo, monto_total: b.monto_total, archivo: b.archivo.replace(b.encf, nuevo), xml: firmado, codigo });
  }
  return salida;
}

export async function prepararSimulacion(tx: Tx, d: { empresaId: string; usuarioId: string; ahora?: Date }): Promise<number> {
  const base = await tx<Base[]>`SELECT caso, clase, tipo, encf, monto_total, archivo, xml FROM ecf_set_pruebas WHERE etapa = 2 ORDER BY clase, tipo, encf`;
  if (!base.length) throw new ErrorContable("Primero carga el Excel del set de pruebas (Paso 2): la simulación parte de esos casos");
  const [enviados] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ecf_set_pruebas WHERE etapa = 4 AND estado <> 'generado'`;
  if (enviados.n) throw new ErrorContable("Ya hay comprobantes de la simulación enviados a la DGII: no se pueden volver a armar con los mismos números");
  const { cert } = await abrirCertificado(tx, d.usuarioId);
  const copias = copiasDeSimulacion(base, cert, d.ahora ?? new Date());
  await tx`DELETE FROM ecf_set_pruebas WHERE etapa = 4`;
  for (const c of copias) {
    await tx`INSERT INTO ecf_set_pruebas (empresa_id, etapa, caso, clase, tipo, encf, monto_total, archivo, xml, codigo_seguridad, creado_por)
             VALUES (${d.empresaId}, 4, ${c.caso}, ${c.clase}, ${c.tipo}, ${c.encf}, ${c.monto_total}, ${c.archivo}, ${c.xml}, ${c.codigo}, ${d.usuarioId})`;
  }
  await bitacora(tx, d.empresaId, d.usuarioId, "ecf_simulacion_preparada", { casos: copias.length });
  return copias.length;
}
