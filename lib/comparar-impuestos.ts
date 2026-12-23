import { calcularDeclaracion } from "./declaraciones.ts";
import { huella as huellaDe, nombreSeguro, tipoPorContenido } from "./documentos.ts";
import type { Tx } from "./db";
import { armarFormato, periodoDe, type Armado, type Formato } from "./formatos-dgii.ts";
import type { Constancia } from "./impuestos-mes.ts";
import { aCentavos, deCentavos, leerMonto } from "./montos.ts";

// Rediseño de la firma, entrega 15: lo que calcula el sistema con las facturas cargadas contra lo que de verdad se presentó en la DGII,
// línea por línea. Los montos van en centavos y las cantidades en unidades.

export type FormatoComparado = "606" | "607" | "608" | "IT-1" | "IR-17";
export type Concepto = { clave: string; nombre: string; cantidad?: boolean };

export const CONCEPTOS: Record<FormatoComparado, Concepto[]> = {
  "IT-1": [
    { clave: "I1", nombre: "Total de operaciones del período (casilla 1)" },
    { clave: "I21", nombre: "ITBIS cobrado (casilla 21)" },
    { clave: "I25", nombre: "ITBIS pagado, deducible (casilla 25)" },
    { clave: "I34", nombre: "Nuevo saldo a favor (casilla 34)" },
    { clave: "I68", nombre: "A pagar (casilla 68)" },
  ],
  "IR-17": [
    { clave: "R25", nombre: "Total otras retenciones (casilla 25)" },
    { clave: "R37", nombre: "A pagar (casilla 37)" },
  ],
  "606": [
    { clave: "registros", nombre: "Cantidad de registros", cantidad: true },
    { clave: "totalFacturado", nombre: "Monto facturado" },
    { clave: "itbisFacturado", nombre: "ITBIS facturado" },
    { clave: "itbisRetenido", nombre: "ITBIS retenido" },
    { clave: "itbisAdelantar", nombre: "ITBIS por adelantar" },
  ],
  "607": [
    { clave: "registros", nombre: "Comprobantes uno por uno", cantidad: true },
    { clave: "montoFacturado", nombre: "Monto facturado, uno por uno" },
    { clave: "itbisFacturado", nombre: "ITBIS facturado, uno por uno" },
    { clave: "consumoCantidad", nombre: "Facturas de consumo del resumen", cantidad: true },
    { clave: "consumoMonto", nombre: "Monto del resumen de consumo" },
    { clave: "consumoItbis", nombre: "ITBIS del resumen de consumo" },
  ],
  "608": [{ clave: "registros", nombre: "Comprobantes anulados", cantidad: true }],
};

export const esComparado = (f: string): f is FormatoComparado => f in CONCEPTOS;
// Los formatos cuyo TXT se puede leer.
export const conArchivo = (f: FormatoComparado): f is Formato => f === "606" || f === "607" || f === "608";

export class ErrorComparar extends Error {}

export type Cifras = Record<string, bigint>;

// Lo que da un formato ya armado (606, 607 o 608).
export function cifrasDeFormato(a: Armado): Cifras {
  const suma = (clave: string) => {
    const i = a.columnas.findIndex(([k]) => k === clave);
    return i < 0 ? 0n : a.filas.reduce((s, f) => s + (f[i] as bigint), 0n);
  };
  const r: Cifras = { registros: BigInt(a.filas.length) };
  for (const c of CONCEPTOS[a.formato]) if (!c.cantidad && !c.clave.startsWith("consumo")) r[c.clave] = suma(c.clave);
  if (a.formato === "607") {
    r.consumoCantidad = BigInt(a.consumo?.cantidad ?? 0);
    r.consumoMonto = a.consumo?.montoFacturado ?? 0n;
    r.consumoItbis = a.consumo?.itbis ?? 0n;
  }
  return r;
}

// Según el sistema (corre en conEmpresa).
export async function segunSistema(tx: Tx, formato: FormatoComparado, periodo: string): Promise<Cifras> {
  const p = periodoDe(periodo);
  if (!p) throw new ErrorComparar("Período no válido.");
  if (conArchivo(formato)) return cifrasDeFormato(await armarFormato(tx, formato, p));
  const { valores } = await calcularDeclaracion(tx, formato, p);
  return Object.fromEntries(CONCEPTOS[formato].map((c) => [c.clave, valores[c.clave] ?? 0n]));
}

export type Linea = Concepto & { sistema: bigint; presentado: bigint | null; diferencia: bigint | null; motivo: string | null };
export type Estado = "sin_cargar" | "coincide" | "incompleto" | "diferencia";
export type Declarado = { valores: Record<string, string>; motivos: Record<string, string> };

const aNumero = (v: string, c: Concepto) => (c.cantidad ? BigInt(v) : aCentavos(v));

export function comparar(formato: FormatoComparado, sistema: Cifras, d: Declarado | null): { lineas: Linea[]; estado: Estado } {
  const lineas = CONCEPTOS[formato].map((c) => {
    const v = d?.valores[c.clave];
    const presentado = v === undefined ? null : aNumero(v, c);
    const diferencia = presentado === null ? null : presentado - (sistema[c.clave] ?? 0n);
    return { ...c, sistema: sistema[c.clave] ?? 0n, presentado, diferencia, motivo: diferencia ? d?.motivos[c.clave] ?? null : null };
  });
  const cargadas = lineas.filter((l) => l.presentado !== null);
  // Una línea sin escribir que el sistema tiene en cero no hace falta: no hay nada que comparar.
  const falta = lineas.some((l) => l.presentado === null && l.sistema !== 0n);
  const estado: Estado = !cargadas.length ? "sin_cargar" : cargadas.some((l) => l.diferencia !== 0n) ? "diferencia" : falta ? "incompleto" : "coincide";
  return { lineas, estado };
}

// El TXT que se envió a la DGII: encabezado «606|RNC|AAAAMM|registros» y un registro por línea. Las columnas son las mismas con las que
// el sistema lo genera. El 607 no trae el resumen de consumo: eso se escribe a mano.
const POSICIONES: Record<Formato, Record<string, number>> = {
  "606": { totalFacturado: 9, itbisFacturado: 10, itbisRetenido: 11, itbisAdelantar: 14 },
  "607": { montoFacturado: 7, itbisFacturado: 8 },
  "608": {},
};

export function leerTxt(texto: string, formato: Formato, rnc: string | null, periodo: string): Record<string, string> {
  const lineas = texto.replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim() !== "");
  const [tipo, rncArchivo, periodoArchivo, cantidad] = (lineas[0] ?? "").split("|").map((x) => x.trim());
  if (tipo !== formato) throw new ErrorComparar(`Ese archivo no es un ${formato}: su primera línea no dice «${formato}|…».`);
  const solo = (v: string | null) => (v ?? "").replace(/\D/g, "");
  if (solo(rnc) && solo(rncArchivo) !== solo(rnc)) throw new ErrorComparar(`El archivo es del RNC ${rncArchivo}, no del cliente elegido (${rnc}).`);
  if (periodoArchivo !== periodo) throw new ErrorComparar(`El archivo es del período ${periodoArchivo}, no de ${periodo}.`);
  const registros = lineas.slice(1).map((l) => l.split("|"));
  if (cantidad && Number(cantidad) !== registros.length) throw new ErrorComparar(`El encabezado dice ${cantidad} registros y el archivo trae ${registros.length}.`);
  const valores: Record<string, string> = { registros: String(registros.length) };
  for (const [clave, i] of Object.entries(POSICIONES[formato])) {
    let suma = 0n;
    registros.forEach((r, n) => {
      const v = (r[i] ?? "").trim();
      if (!v) return;
      const m = leerMonto(v);
      if (m === null) throw new ErrorComparar(`Línea ${n + 2} del archivo: «${v}» no es un monto.`);
      suma += aCentavos(m);
    });
    valores[clave] = deCentavos(suma);
  }
  return valores;
}

// Lo que se escribió en la pantalla: «v_<concepto>» y «m_<concepto>». Vacío = no se compara.
export function leerDeclarado(fd: FormData, formato: FormatoComparado): Declarado {
  const valores: Record<string, string> = {}, motivos: Record<string, string> = {};
  for (const c of CONCEPTOS[formato]) {
    const txt = String(fd.get(`v_${c.clave}`) ?? "").trim();
    if (txt) {
      if (c.cantidad) {
        if (!/^\d{1,7}$/.test(txt)) throw new ErrorComparar(`${c.nombre}: escribe un número entero.`);
        valores[c.clave] = String(Number(txt));
      } else {
        const m = leerMonto(txt);
        if (m === null) throw new ErrorComparar(`${c.nombre}: el monto no es válido.`);
        valores[c.clave] = m;
      }
    }
    const motivo = String(fd.get(`m_${c.clave}`) ?? "").trim().replace(/\s+/g, " ").slice(0, 300);
    if (motivo) motivos[c.clave] = motivo;
  }
  return { valores, motivos };
}

export type Guardado = Declarado & { id: string; actualizado: Date; quien: string | null };

export async function declaradoDe(tx: Tx, periodo: string): Promise<Partial<Record<FormatoComparado, Guardado>>> {
  const filas = await tx<(Guardado & { formato: FormatoComparado })[]>`
    SELECT d.id, d.formato, d.valores, d.motivos, d.actualizado, u.nombre AS quien
      FROM declarado_dgii d LEFT JOIN usuarios u ON u.id = d.cargado_por WHERE d.periodo = ${periodo}`;
  return Object.fromEntries(filas.map((f) => [f.formato, f]));
}

export async function guardarDeclarado(tx: Tx, d: { empresaId: string; usuarioId: string; formato: FormatoComparado; periodo: string; declarado: Declarado; acuse: Constancia }) {
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO declarado_dgii (empresa_id, formato, periodo, valores, motivos, cargado_por)
    VALUES (${d.empresaId}, ${d.formato}, ${d.periodo}, ${tx.json(d.declarado.valores)}, ${tx.json(d.declarado.motivos)}, ${d.usuarioId})
    ON CONFLICT (empresa_id, formato, periodo) DO UPDATE SET valores = EXCLUDED.valores, motivos = EXCLUDED.motivos, cargado_por = EXCLUDED.cargado_por, actualizado = now()
    RETURNING id`;
  if (!d.acuse) return;
  const b = d.acuse.bytes;
  await tx`
    INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, descripcion, subido_por)
    VALUES (${d.empresaId}, 'declaracion', ${id}, ${nombreSeguro(d.acuse.nombre)}, ${tipoPorContenido(b)}, ${b.length}, ${huellaDe(b)}, ${Buffer.from(b)},
            ${`Acuse ${d.formato} · ${d.periodo.slice(4)}/${d.periodo.slice(0, 4)}`}, ${d.usuarioId})`;
}

// Los acuses del formato en ese mes: el que se cargó al comparar y el que ya tenía la marca de presentada.
export const acusesDe = (tx: Tx, formato: string, periodo: string) => tx<{ id: string; nombre: string }[]>`
  SELECT d.id, d.nombre FROM documentos d
   WHERE NOT d.eliminado AND (
         EXISTS (SELECT 1 FROM declarado_dgii x WHERE x.formato = ${formato} AND x.periodo = ${periodo} AND d.entidad = 'declaracion' AND d.entidad_id = x.id)
      OR EXISTS (SELECT 1 FROM envios_dgii v WHERE v.formato = ${formato} AND v.periodo = ${periodo}
                    AND (d.id = v.constancia_id OR (d.entidad = 'notificacion' AND d.entidad_id = v.notificacion_id))))
   ORDER BY d.subido_en`;
