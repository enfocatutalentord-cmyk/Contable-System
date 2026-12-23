import { ErrorContable } from "./asientos.ts";
import { guardarBorradorCompra, registrarCompra, registrarPago, COMPROBANTES_PROVEEDOR, TIPOS_GASTO, type TipoCompra } from "./compras.ts";
import type { Tx } from "./db.ts";
import { tipoDeArchivo, type Archivo } from "./expediente.ts";
import { itbisDeFactura, listarImpuestos } from "./fiscal.ts";
import { createHash } from "node:crypto";
import { aCentavos } from "./montos.ts";
import { reemplazarPorCompra } from "./plan-pagos.ts";
import { tasaDeTexto } from "./ventas.ts";

// Rediseño de la firma, entrega 12: «+ Registrar › Gasto con factura». La factura de un suplidor con NCF se registra de una vez (va al 606)
// y, si ya se pagó, con su pago. Es la misma compra de siempre, con una sola línea; lo demás (varias líneas, dólares, retenciones) se hace
// en el formulario completo.

export type FacturaRapida = {
  proveedorId: string; // uno de la lista, o vacío si es nuevo
  nombre: string; rnc: string; // del suplidor nuevo
  ncf: string; fecha: string; concepto: string; cuentaId: string; total: bigint; itbis: bigint; tipoGasto: string;
  pago: { origenId: string; fecha: string; formaPago: string; referencia: string | null } | null;
  vence: string; archivo: Archivo | null; pendienteId: string | null;
};

async function proveedorDe(tx: Tx, empresaId: string, d: FacturaRapida): Promise<string> {
  if (d.proveedorId) return d.proveedorId;
  const nombre = d.nombre.trim(), rnc = d.rnc.replace(/\D/g, "");
  if (!nombre) throw new ErrorContable("Elige el suplidor o escribe el nombre del nuevo.");
  if (rnc.length !== 9 && rnc.length !== 11) throw new ErrorContable("El RNC lleva 9 dígitos y la cédula 11.");
  const [ya] = await tx<{ id: string }[]>`SELECT id FROM proveedores WHERE rnc = ${rnc} LIMIT 1`;
  if (ya) return ya.id;
  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO proveedores (empresa_id, nombre, rnc, tipo_identificacion) VALUES (${empresaId}, ${nombre}, ${rnc}, ${rnc.length === 9 ? "rnc" : "cedula"}) RETURNING id`;
  return id;
}

export async function registrarFacturaRapida(tx: Tx, empresaId: string, usuarioId: string, d: FacturaRapida): Promise<{ compraId: string; ncf: string; pago: number | null }> {
  const ncf = d.ncf.toUpperCase().replace(/\s/g, "");
  const tipo = ncf.slice(0, 3);
  if (!(COMPROBANTES_PROVEEDOR as readonly string[]).includes(tipo)) throw new ErrorContable("El NCF debe empezar con B01, B02, B14, B15, E31, E32, E44 o E45.");
  if (!d.concepto.trim()) throw new ErrorContable("Escribe qué se compró o pagó.");
  if (!TIPOS_GASTO[d.tipoGasto]) throw new ErrorContable("Elige el tipo de gasto del 606.");
  if (d.total <= 0n || d.itbis < 0n || d.itbis >= d.total) throw new ErrorContable("Revisa el total y el ITBIS de la factura.");
  const precio = d.total - d.itbis;
  // La tasa sale de lo que dice la factura: la vigente cuyo cálculo coincide (hasta RD$1.00 de redondeo).
  const vigentes = await listarImpuestos(tx, d.fecha);
  const impuesto = d.itbis === 0n
    ? vigentes.find((i) => i.tipo === "exento")
    : vigentes.filter((i) => i.tipo === "itbis").find((i) => itbisDeFactura(d.itbis, (precio * BigInt(Math.round(Number(i.tasa) * 100))) / 10000n) === d.itbis);
  if (!impuesto) throw new ErrorContable(d.itbis === 0n ? "No hay un impuesto «exento» vigente en esa fecha." : "Ese ITBIS no corresponde al 18 % ni al 16 % del resto de la factura. Si mezcla partes, usa el formulario completo.");
  const proveedorId = await proveedorDe(tx, empresaId, d);
  const compraId = await guardarBorradorCompra(tx, {
    empresaId, usuarioId, proveedorId, tipo: tipo as TipoCompra, ncf, fecha: d.fecha, vence: d.vence < d.fecha ? d.fecha : d.vence, moneda: "DOP",
    tasa: tasaDeTexto("1"), tipoGasto: d.tipoGasto, itbisAlCosto: false, notas: null,
    lineas: [{ descripcion: d.concepto.trim().slice(0, 200), clase: "servicio", cantidad: 10000n, precio, cuentaId: d.cuentaId, impuestoIds: [impuesto.id], itbisExacto: d.itbis }],
  });
  if (d.archivo) {
    const clase = tipoDeArchivo(d.archivo.bytes, d.archivo.nombre);
    if (!clase) throw new ErrorContable("La foto de la factura debe ser PDF, JPG, PNG, Word o Excel.");
    await tx`INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por)
             VALUES (${empresaId}, 'compra', ${compraId}, ${d.archivo.nombre.slice(0, 200)}, ${clase}, ${d.archivo.bytes.length},
                     ${createHash("sha256").update(d.archivo.bytes).digest("hex")}, ${Buffer.from(d.archivo.bytes)}, ${usuarioId})`;
  }
  await registrarCompra(tx, { empresaId, usuarioId, compraId }, { autorizada: true });
  if (d.pendienteId) await reemplazarPorCompra(tx, d.pendienteId, compraId);
  let pago: number | null = null;
  if (d.pago) {
    const [p] = await tx<{ retenciones: number }[]>`SELECT cardinality(retenciones)::int AS retenciones FROM proveedores WHERE id = ${proveedorId}`;
    if (p.retenciones) throw new ErrorContable("A este suplidor se le retiene: guárdala como «Falta pagarla» y registra el pago en Pagos.");
    const [{ total }] = await tx<{ total: string }[]>`SELECT total::text FROM compras WHERE id = ${compraId}`;
    pago = await registrarPago(tx, {
      empresaId, usuarioId, proveedorId, fecha: d.pago.fecha, moneda: "DOP", tasa: tasaDeTexto("1"), cuentaOrigenId: d.pago.origenId,
      formaPago: d.pago.formaPago, referencia: d.pago.referencia, notas: "Registrado desde el presupuesto", pagado: aCentavos(total), retenciones: [],
      aplicaciones: [{ compraId, monto: aCentavos(total) }],
    });
  }
  return { compraId, ncf, pago };
}
