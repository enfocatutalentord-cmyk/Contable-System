import { ErrorContable } from "./asientos.ts";
import type { EstadoTimbre, Timbre } from "./consulta-dgii.ts";
import type { Tx } from "./db";
import type { Celda, Tabla } from "./exportar.ts";
import { verFecha, verMonto } from "./montos.ts";
import { normalizarRnc, rncConForma } from "./padron.ts";
import type { ResultadoRnc } from "./padron-db.ts";
import { identificacionValida, leerNcf } from "./validar-fiscal.ts";

// Reconstrucción, entrega 7: verificación automática de las facturas de gasto del 606 (documento «Sistema Empire · Recopilación general»,
// Impuestos de clientes). Cada compra de un proveedor se revisa al registrarla; lo que no es válido queda marcado y fuera del 606 hasta
// resolverse. Solo se marca lo que se comprobó que está mal: lo que no se pudo comprobar pasa con un aviso («verificada en parte»).

export type Motivo = { nivel: "error" | "aviso"; texto: string };
export type Resultado = "valida" | "parcial" | "invalida";
export type Evaluacion = { resultado: Resultado; motivos: Motivo[] };
export type Gestion = "pendiente" | "solicitada" | "corregida" | "aceptada" | "descartada";

export const RESULTADOS: Record<Resultado, string> = { valida: "Verificada", parcial: "Verificada en parte", invalida: "Marcada" };
export const GESTIONES: Record<Gestion, string> = {
  pendiente: "Pendiente", solicitada: "Solicitada al suplidor", corregida: "Corregida", aceptada: "Aceptada de todos modos", descartada: "Descartada",
};

// Los comprobantes que emite la propia empresa (compras a informales, gastos menores, pagos al exterior) no los tiene el suplidor: no se verifican.
export const PROPIOS = ["B11", "B13", "B17", "E41", "E43", "E47"];
export const seVerifica = (tipo: string) => !PROPIOS.includes(tipo);

// Cómo dice el padrón de la DGII que está un contribuyente.
export function estadoRnc(estado: string | null): "activo" | "inactivo" | "desconocido" {
  const e = (estado ?? "").trim().toUpperCase();
  if (!e) return "desconocido";
  if (/^ACTIVO/.test(e)) return "activo";
  if (/SUSPEN|BAJA|CESE|CESAD|INACTIV|CANCEL|ANUL|RADIAD|CERRAD|NO LOCALIZ/.test(e)) return "inactivo";
  return "desconocido";
}

export type PadronDe = ResultadoRnc | { tipo: "no_consultado" };
export type EnVivo = { estado: EstadoTimbre; texto: string };

// Lo que se pudo comprobar de una compra. Función pura: se prueba sin base de datos.
export function evaluar(d: { ncf: string | null; rnc: string | null; exterior: boolean; padron: PadronDe; vivo: EnVivo | null }): Evaluacion {
  const motivos: Motivo[] = [];
  const n = d.ncf ? leerNcf(d.ncf) : null;
  if (!n) {
    motivos.push({ nivel: "error", texto: `El NCF ${d.ncf || "(vacío)"} no tiene la forma de un comprobante de la DGII (B y 10 dígitos, o E y 12) o es de un tipo que no existe.` });
  }
  if (d.rnc && !d.exterior) {
    const nombre = d.rnc.length === 9 ? "RNC" : "número de cédula";
    if (!identificacionValida(d.rnc)) {
      motivos.push({ nivel: "aviso", texto: `El ${nombre} ${d.rnc} del suplidor no pasa el dígito verificador: revísalo.` });
    } else if (d.padron.tipo === "encontrado") {
      const e = estadoRnc(d.padron.datos.estado);
      if (e === "inactivo") motivos.push({ nivel: "error", texto: `El ${nombre} ${d.rnc} (${d.padron.datos.nombre}) figura «${d.padron.datos.estado}» en el padrón de la DGII del ${d.padron.al.toISOString().slice(0, 10)}: no está activo.` });
      else if (e === "desconocido") motivos.push({ nivel: "aviso", texto: `El padrón de la DGII dice que el ${nombre} ${d.rnc} está «${d.padron.datos.estado ?? "sin estado"}»: confírmalo.` });
    } else if (d.padron.tipo === "no_esta") {
      motivos.push({ nivel: "aviso", texto: `El ${nombre} ${d.rnc} no aparece en el padrón de la DGII cargado (${d.padron.al.toISOString().slice(0, 10)}): puede ser nuevo o estar mal escrito.` });
    } else {
      motivos.push({ nivel: "aviso", texto: "No se pudo comprobar el RNC del suplidor: el padrón de la DGII no está cargado." });
    }
  }
  if (n && n.tipo.startsWith("E")) {
    if (!d.vivo) motivos.push({ nivel: "aviso", texto: "No se consultó el e-CF en la DGII: hace falta el código QR de la factura." });
    else if (d.vivo.estado === "no_encontrada") motivos.push({ nivel: "error", texto: "La DGII no encontró este e-CF. Puede ser que el suplidor todavía no lo haya enviado o que esté mal el código." });
    else if (d.vivo.estado === "rechazada") motivos.push({ nivel: "error", texto: "La DGII tiene este e-CF como rechazado." });
    else if (d.vivo.estado === "indeterminada") motivos.push({ nivel: "aviso", texto: `La DGII respondió algo que el sistema no pudo interpretar: ${d.vivo.texto.slice(0, 200)}` });
  }
  return { resultado: motivos.some((m) => m.nivel === "error") ? "invalida" : motivos.length ? "parcial" : "valida", motivos };
}

type Previa = { resultado: Resultado; gestion: Gestion | null; en_vivo: EstadoTimbre | null };

// Cómo queda la gestión al volver a verificar: lo marcado queda pendiente; lo que estaba pendiente o solicitado y ahora pasa, corregido.
// Lo que alguien aceptó o descartó se queda así.
export function gestionNueva(resultado: Resultado, gestion: Gestion | null): Gestion | null {
  if (resultado === "invalida") return !gestion || gestion === "corregida" ? "pendiente" : gestion;
  return gestion === "pendiente" || gestion === "solicitada" ? "corregida" : gestion;
}

// La dirección del QR con que se subió la factura de esta compra, si la hay.
export async function qrDeCompra(tx: Tx, compraId: string): Promise<string | null> {
  const [f] = await tx<{ qr_url: string | null }[]>`SELECT qr_url FROM facturas_subidas WHERE compra_id = ${compraId} AND qr_url IS NOT NULL ORDER BY subido_en DESC LIMIT 1`;
  return f?.qr_url ?? null;
}

// El padrón es de la plataforma: se lee dentro de la misma transacción con dos funciones de la base (así no se pide otra conexión mientras la
// compra tiene la suya). Nunca falla: si no se puede leer, queda «no consultado».
async function buscarEnPadron(tx: Tx, valor: string): Promise<PadronDe> {
  try {
    const rnc = normalizarRnc(valor);
    if (!rncConForma(rnc)) return { tipo: "no_consultado" };
    const [{ al }] = await tx<{ al: string | null }[]>`SELECT to_char(padron_cargado(), 'YYYY-MM-DD') AS al`;
    if (!al) return { tipo: "sin_padron" };
    const fecha = new Date(`${al}T00:00:00Z`);
    const [f] = await tx<NonNullable<Extract<ResultadoRnc, { tipo: "encontrado" }>["datos"]>[]>`SELECT * FROM padron_de(${rnc})`;
    return f ? { tipo: "encontrado", al: fecha, datos: f } : { tipo: "no_esta", al: fecha };
  } catch {
    return { tipo: "no_consultado" };
  }
}

// Verifica una compra y deja el resultado. Se llama al registrarla y desde «Verificar de nuevo». `vivo`: lo que dijo la DGII al consultar el
// timbre (se consulta fuera de la transacción); sin él se usa lo último que se supo. Nunca falla por la red ni por el padrón.
export async function verificarCompra(tx: Tx, empresaId: string, compraId: string, vivo?: Timbre | null): Promise<Evaluacion | null> {
  const [c] = await tx<{ tipo: string; ncf: string | null; estado: string; rnc: string | null; exterior: boolean }[]>`
    SELECT c.tipo_comprobante AS tipo, c.ncf, c.estado, p.rnc, p.del_exterior AS exterior FROM compras c JOIN proveedores p ON p.id = c.proveedor_id WHERE c.id = ${compraId}`;
  if (!c || c.estado !== "registrada" || !seVerifica(c.tipo)) return null;
  const [previa] = await tx<Previa[]>`SELECT resultado, gestion, en_vivo FROM verificaciones_compra WHERE compra_id = ${compraId}`;
  let padron: PadronDe = { tipo: "no_consultado" };
  if (c.rnc && !c.exterior) {
    padron = await buscarEnPadron(tx, c.rnc);
  }
  const enVivo: EnVivo | null = vivo ?? (previa?.en_vivo ? { estado: previa.en_vivo, texto: "" } : null);
  const ev = evaluar({ ncf: c.ncf, rnc: c.rnc, exterior: c.exterior, padron, vivo: enVivo });
  const gestion = gestionNueva(ev.resultado, previa?.gestion ?? null);
  const cambia = !previa || previa.gestion !== gestion;
  await tx`
    INSERT INTO verificaciones_compra (empresa_id, compra_id, resultado, motivos, en_vivo, en_vivo_en, gestion, gestion_en)
    VALUES (${empresaId}, ${compraId}, ${ev.resultado}, ${tx.json(ev.motivos as never)}, ${vivo?.estado ?? previa?.en_vivo ?? null}, ${vivo ? new Date() : null},
            ${gestion}, ${gestion ? new Date() : null})
    ON CONFLICT (compra_id) DO UPDATE SET
      resultado = EXCLUDED.resultado, motivos = EXCLUDED.motivos, verificada_en = now(),
      en_vivo = COALESCE(EXCLUDED.en_vivo, verificaciones_compra.en_vivo), en_vivo_en = COALESCE(EXCLUDED.en_vivo_en, verificaciones_compra.en_vivo_en),
      gestion = EXCLUDED.gestion,
      gestion_en = CASE WHEN ${cambia} THEN now() ELSE verificaciones_compra.gestion_en END,
      gestion_por = CASE WHEN ${cambia} THEN NULL ELSE verificaciones_compra.gestion_por END`;
  return ev;
}

// ───── Gestión de lo marcado ─────

async function marcada(tx: Tx, compraId: string) {
  const [v] = await tx<{ gestion: Gestion; resultado: Resultado }[]>`SELECT gestion, resultado FROM verificaciones_compra WHERE compra_id = ${compraId} FOR UPDATE`;
  if (!v || v.resultado !== "invalida" || !(v.gestion === "pendiente" || v.gestion === "solicitada")) throw new ErrorContable("Esa factura no está marcada o ya se resolvió.");
  return v;
}

export async function pedirAlSuplidor(tx: Tx, d: { compraId: string; usuarioId: string; nota: string | null }) {
  const v = await marcada(tx, d.compraId);
  if (v.gestion !== "pendiente") throw new ErrorContable("Ya se pidió al suplidor.");
  await tx`UPDATE verificaciones_compra SET gestion = 'solicitada', solicitada_en = now(), gestion_nota = ${d.nota?.trim().slice(0, 500) || null}, gestion_por = ${d.usuarioId}, gestion_en = now()
            WHERE compra_id = ${d.compraId}`;
}

const motivoDe = (m: string, falta: string) => {
  if (m.trim().length < 5) throw new ErrorContable(falta);
  return m.trim().slice(0, 500);
};

// Quien tiene el permiso la deja pasar al 606 aunque la verificación diga otra cosa (por ejemplo, un padrón desactualizado).
export async function aceptarDeTodosModos(tx: Tx, d: { compraId: string; usuarioId: string; motivo: string }) {
  const nota = motivoDe(d.motivo, "Escribe por qué se acepta (al menos 5 letras): queda en el registro.");
  await marcada(tx, d.compraId);
  await tx`UPDATE verificaciones_compra SET gestion = 'aceptada', gestion_nota = ${nota}, gestion_por = ${d.usuarioId}, gestion_en = now() WHERE compra_id = ${d.compraId}`;
}

export async function descartarFactura(tx: Tx, d: { compraId: string; usuarioId: string; motivo: string }) {
  const nota = motivoDe(d.motivo, "Escribe por qué se descarta (al menos 5 letras).");
  await marcada(tx, d.compraId);
  await tx`UPDATE verificaciones_compra SET gestion = 'descartada', gestion_nota = ${nota}, gestion_por = ${d.usuarioId}, gestion_en = now() WHERE compra_id = ${d.compraId}`;
}

// ───── Lo que se ve ─────

export type FacturaFuera = {
  id: string; compra_id: string; proveedor: string; rnc: string | null; ncf: string; fecha: string; total: string; itbis: string; moneda: string;
  resultado: Resultado; motivos: Motivo[]; gestion: Gestion; gestion_nota: string | null; gestion_en: Date | null; solicitada_en: Date | null;
  fuera: boolean; en_vivo: EstadoTimbre | null; gestionada_por: string | null;
};

export const listarFuera = (tx: Tx, resueltas: boolean) => tx<FacturaFuera[]>`
  SELECT v.id, v.compra_id, p.nombre AS proveedor, p.rnc, c.ncf, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.total::text, c.itbis::text, c.moneda,
         v.resultado, v.motivos, v.gestion, v.gestion_nota, v.gestion_en, v.solicitada_en, v.fuera_606 AS fuera, v.en_vivo, u.nombre AS gestionada_por
    FROM verificaciones_compra v JOIN compras c ON c.id = v.compra_id JOIN proveedores p ON p.id = c.proveedor_id LEFT JOIN usuarios u ON u.id = v.gestion_por
   WHERE NOT c.anulada AND ${resueltas ? tx`(v.gestion IN ('corregida', 'aceptada', 'descartada'))` : tx`(v.gestion IN ('pendiente', 'solicitada'))`}
   ORDER BY c.fecha, c.ncf LIMIT 300`;

// Cuántas están fuera del 606 y de qué meses (alertas y avisos del 606).
export const contarFuera = (tx: Tx) => tx<{ mes: string; n: number }[]>`
  SELECT to_char(c.fecha, 'YYYY-MM') AS mes, count(*)::int AS n
    FROM verificaciones_compra v JOIN compras c ON c.id = v.compra_id WHERE v.fuera_606 AND NOT c.anulada GROUP BY 1 ORDER BY 1`;

// El reporte para el cliente: suplidor, NCF, fecha, monto, ITBIS y el motivo (los errores; lo demás son avisos y no sacan la factura del 606).
export function tablaFuera(filas: FacturaFuera[], d: { empresa: string; generado: string }): Tabla {
  return {
    titulo: "Facturas de gasto fuera del 606", empresa: d.empresa, detalle: "Facturas que no pasaron la verificación y no se incluyen en el 606 hasta resolverse", generado: d.generado,
    horizontal: true,
    columnas: [
      { titulo: "Suplidor", ancho: 26 }, { titulo: "RNC", ancho: 13 }, { titulo: "NCF", ancho: 16 }, { titulo: "Fecha", ancho: 11 },
      { titulo: "Monto", num: true, ancho: 14 }, { titulo: "ITBIS", num: true, ancho: 12 }, { titulo: "Motivo", ancho: 52 },
    ],
    filas: filas.map((f): Celda[] => [
      f.proveedor, f.rnc ?? "", f.ncf, verFecha(f.fecha), `${f.moneda === "DOP" ? "" : f.moneda + " "}${verMonto(f.total)}`, verMonto(f.itbis),
      f.motivos.filter((m) => m.nivel === "error").map((m) => m.texto).join(" ") || "Sin detalle",
    ]),
  };
}
