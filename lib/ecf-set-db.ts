// Guarda el set de pruebas de la certificación: lee el Excel, firma cada caso con el certificado de quien lo carga y lo deja en la base.
import { bitacora, ErrorContable } from "./asientos.ts";
import type { Tx } from "./db";
import { abrirCertificado } from "./ecf-emision.ts";
import { generarCasos, leerSet, type CasoPrueba } from "./ecf-set-pruebas.ts";

export type CasoGuardado = {
  id: string; caso: string; clase: "ecf" | "rfce"; tipo: string; encf: string; monto_total: string | null; archivo: string;
  codigo_seguridad: string; avisos: string[]; estado: string; track_id: string | null; mensaje: string | null;
};

export async function casosDelSet(tx: Tx, etapa: 2 | 4 = 2): Promise<CasoGuardado[]> {
  return tx<CasoGuardado[]>`
    SELECT id, caso, clase, tipo, encf, monto_total, archivo, codigo_seguridad, avisos, estado, track_id, mensaje
      FROM ecf_set_pruebas WHERE etapa = ${etapa} ORDER BY clase, tipo, encf`;
}

// Carga el Excel del portal. Si ya hay casos enviados no se reemplaza nada (la certificación va en curso); los solo generados sí se reemplazan.
export async function cargarSet(tx: Tx, d: { empresaId: string; usuarioId: string; datos: Uint8Array; ahora: Date }): Promise<{ casos: CasoPrueba[]; avisos: number }> {
  const [e] = await tx<{ rnc: string | null }[]>`SELECT rnc FROM empresas WHERE id = ${d.empresaId}`;
  const rnc = (e?.rnc ?? "").replace(/\D/g, "");
  if (!rnc) throw new ErrorContable("La empresa no tiene RNC: escríbelo en su ficha antes de cargar el set de pruebas");
  const [enviados] = await tx<{ n: number }[]>`SELECT count(*)::int AS n FROM ecf_set_pruebas WHERE etapa = 2 AND estado <> 'generado'`;
  if (enviados.n) throw new ErrorContable("Ya hay casos del set enviados a la DGII: no se puede reemplazar el set mientras la certificación está en curso");
  const set = await leerSet(d.datos);
  const filas = [...set.ecf, ...set.rfce];
  const ajenos = new Set(filas.map((f) => f.valores.get("rncemisor")).filter((r): r is string => !!r && r !== rnc));
  if (ajenos.size) throw new ErrorContable(`El set es del RNC ${[...ajenos].join(", ")} y esta empresa es ${rnc}: sube el set que descargaste con el RNC de esta empresa`);
  const { cert, titular } = await abrirCertificado(tx, d.usuarioId).then((c) => ({ cert: c.cert, titular: c.titular }));
  const casos = generarCasos(set, cert, d.ahora);
  await tx`DELETE FROM ecf_set_pruebas WHERE etapa = 2`;
  for (const c of casos) {
    const avisos = [...c.faltan.map((x) => `Falta ${x}`), ...c.sinUsar.map((x) => `El esquema no tiene ${x}`)];
    await tx`INSERT INTO ecf_set_pruebas (empresa_id, caso, clase, tipo, encf, monto_total, archivo, xml, codigo_seguridad, avisos, creado_por)
             VALUES (${d.empresaId}, ${c.caso}, ${c.clase}, ${c.tipo}, ${c.encf}, ${c.montoTotal}, ${c.archivo}, ${c.xmlFirmado}, ${c.codigoSeguridad}, ${avisos}, ${d.usuarioId})`;
  }
  await bitacora(tx, d.empresaId, d.usuarioId, "ecf_set_pruebas_cargado", { casos: casos.length, firmante: titular });
  return { casos, avisos: casos.reduce((n, c) => n + c.faltan.length + c.sinUsar.length, 0) };
}
