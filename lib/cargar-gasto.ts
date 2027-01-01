import { createHash } from "node:crypto";
import { ErrorContable } from "./asientos.ts";
import type { Tx } from "./db.ts";
import { tipoDeArchivo, type Archivo } from "./expediente.ts";
import { verMonto } from "./montos.ts";
import { anotarPersonal, cuentasPersonales } from "./personal.ts";
import { categoriasDe, cuentasFiscales, montosDelAnio, realDelAnio } from "./presupuesto.ts";
import { saldosDeBancos } from "./presupuesto-metas.ts";
import { registrarFacturaRapida } from "./registrar-factura.ts";
import { cuentasParaSalida, registrarSalida } from "./salidas.ts";

// Fase 2, entrega 6: un gasto se carga con su foto. Según de dónde se pagó y qué es, queda como lo de siempre: factura con NCF desde la
// empresa = compra con su pago (va al 606); sin NCF desde la empresa = salida con su asiento; desde una cuenta personal = movimiento
// personal, fuera de la contabilidad y del presupuesto.

export const QUE_SUBE = { factura: "Factura", pago: "Comprobante de pago", recibo: "Recibo sin factura" } as const;
export type QueSube = keyof typeof QUE_SUBE;
export const FOTO_MAXIMA = 4 * 1024 * 1024;

const igual = (v: string) => v.trim().toUpperCase().slice(0, 80);

export type TipoDeGasto = { nombre: string; cuentaId: string };
export type CuentaDePago = { valor: string; nombre: string; personal: boolean; saldo: bigint };
export type Disponible = { presupuestado: bigint; gastado: bigint };

// Los tipos de gasto que se pueden elegir (los de impuestos se pagan por su lado).
export async function tiposDeGasto(tx: Tx): Promise<TipoDeGasto[]> {
  const fiscales = await cuentasFiscales(tx);
  return (await categoriasDe(tx, "oficina")).filter((c) => c.cuentaId && !fiscales.has(c.cuentaId)).map((c) => ({ nombre: c.nombre, cuentaId: c.cuentaId! }));
}

export async function cuentasDePago(tx: Tx, hoy: string): Promise<CuentaDePago[]> {
  const efectivo = new Set((await cuentasParaSalida(tx)).efectivo.map((c) => c.id));
  const empresa = (await saldosDeBancos(tx, hoy, hoy)).filter((s) => efectivo.has(s.id))
    .map((s) => ({ valor: `e:${s.id}`, nombre: s.nombre, personal: false, saldo: s.saldo }));
  const personal = (await cuentasPersonales(tx)).map((c) => ({ valor: `p:${c.id}`, nombre: c.nombre, personal: true, saldo: c.saldo }));
  return [...empresa, ...personal];
}

// Presupuestado y gastado de cada tipo en los meses de esos años: clave «NOMBRE|AAAA-MM».
export async function disponibles(tx: Tx, anios: number[], tipos: TipoDeGasto[]): Promise<Record<string, Disponible>> {
  const r: Record<string, Disponible> = {};
  for (const anio of anios) {
    const montos = await montosDelAnio(tx, anio);
    const real = await realDelAnio(tx, anio);
    for (let mes = 1; mes <= 12; mes++) {
      for (const t of tipos) {
        const presupuestado = montos.get(`oficina|${t.nombre}|${mes}`) ?? 0n;
        const gastado = [...real[mes - 1].oficina].reduce((s, [k, v]) => (igual(k) === igual(t.nombre) ? s + v : s), 0n);
        if (presupuestado || gastado) r[`${igual(t.nombre)}|${anio}-${String(mes).padStart(2, "0")}`] = { presupuestado, gastado };
      }
    }
  }
  return r;
}

// El tipo que se sugiere: lo último que se le compró o pagó a ese proveedor; si no, el tipo que lo tiene como proveedor de siempre.
export async function tipoSugerido(tx: Tx, rnc: string | null, nombre: string | null): Promise<string | null> {
  const limpio = (rnc ?? "").replace(/\D/g, ""), n = (nombre ?? "").trim();
  if (!limpio && n.length < 3) return null;
  const tipos = await tiposDeGasto(tx);
  const deCuenta = (id: string | undefined) => tipos.find((t) => t.cuentaId === id)?.nombre ?? null;
  const [p] = await tx<{ id: string }[]>`
    SELECT id FROM proveedores WHERE (${limpio} <> '' AND rnc = ${limpio}) OR (${n} <> '' AND lower(nombre) = lower(${n}))
     ORDER BY (rnc = ${limpio}) DESC NULLS LAST LIMIT 1`;
  if (p) {
    const [l] = await tx<{ cuenta: string }[]>`
      SELECT l.cuenta_id AS cuenta FROM compras c JOIN lineas_compra l ON l.compra_id = c.id
       WHERE c.proveedor_id = ${p.id} AND c.estado <> 'anulada' ORDER BY c.fecha DESC, c.creado DESC, l.orden LIMIT 1`;
    if (deCuenta(l?.cuenta)) return deCuenta(l?.cuenta);
    const suyo = (await categoriasDe(tx, "oficina")).find((c) => c.proveedores.includes(p.id));
    if (suyo && tipos.some((t) => t.nombre === suyo.nombre)) return suyo.nombre;
  }
  if (n.length < 3) return null;
  const [s] = await tx<{ categoria: string }[]>`
    SELECT categoria FROM salidas WHERE NOT anulada AND tipo = 'oficina' AND categoria IS NOT NULL AND position(lower(${n}) in lower(descripcion)) > 0
     ORDER BY fecha DESC, numero DESC LIMIT 1`;
  return tipos.find((t) => t.nombre === s?.categoria)?.nombre ?? null;
}

export type Gasto = {
  que: QueSube; concepto: string; proveedor: string; rnc: string; fecha: string; monto: bigint; itbis: bigint; ncf: string;
  tipo: string; tipoPersonal: string; cuenta: string; tipoGasto606: string; referencia: string | null; archivo: Archivo | null;
};

export async function guardarGasto(tx: Tx, empresaId: string, usuarioId: string, d: Gasto): Promise<string> {
  if (!Object.hasOwn(QUE_SUBE, d.que)) throw new ErrorContable("Elige qué estás subiendo.");
  const concepto = d.concepto.trim();
  if (!concepto) throw new ErrorContable("Escribe el concepto: qué se pagó.");
  if (d.monto <= 0n) throw new ErrorContable("Escribe el monto.");
  if (!d.archivo) throw new ErrorContable("Falta la foto o el PDF.");
  if (d.archivo.bytes.length > FOTO_MAXIMA) throw new ErrorContable("El archivo pesa más de 4 MB.");
  const clase = tipoDeArchivo(d.archivo.bytes, d.archivo.nombre);
  if (!clase || !["application/pdf", "image/jpeg", "image/png"].includes(clase)) throw new ErrorContable("Sube una foto (JPG o PNG) o un PDF.");
  const huella = createHash("sha256").update(d.archivo.bytes).digest("hex");
  const [repetida] = await tx`
    SELECT 1 FROM documentos WHERE sha256 = ${huella} AND NOT eliminado AND entidad IN ('asiento', 'compra')
     UNION ALL SELECT 1 FROM fotos_personales f JOIN movimientos_personales m ON m.id = f.movimiento_id WHERE f.sha256 = ${huella} AND NOT m.anulado
     LIMIT 1`;
  if (repetida) throw new ErrorContable("Ese mismo archivo ya se cargó. Revisa los movimientos antes de repetirlo.");
  const nombre = d.archivo.nombre.slice(0, 200) || "gasto";
  const personal = d.cuenta.startsWith("p:"), cuentaId = d.cuenta.slice(2);
  if (!/^[ep]:.+/.test(d.cuenta)) throw new ErrorContable("Elige de qué cuenta se pagó.");
  const monto = `RD$${verMonto(d.monto)}`;

  if (personal) {
    const texto = [d.tipoPersonal.trim(), concepto, d.proveedor.trim()].filter(Boolean).join(" · ");
    const id = await anotarPersonal(tx, empresaId, usuarioId, { cuentaId, fecha: d.fecha, monto: d.monto, entra: false, concepto: texto });
    await tx`INSERT INTO fotos_personales (movimiento_id, empresa_id, nombre, tipo, sha256, contenido)
             VALUES (${id}, ${empresaId}, ${nombre}, ${clase}, ${huella}, ${Buffer.from(d.archivo.bytes)})`;
    return `Gasto personal de ${monto} guardado con su foto. No entra a la contabilidad ni al presupuesto.`;
  }

  const tipo = (await tiposDeGasto(tx)).find((t) => t.nombre === d.tipo);
  if (!tipo) throw new ErrorContable("Elige el tipo de gasto.");
  const origen = (await cuentasParaSalida(tx)).efectivo.find((c) => c.id === cuentaId);
  if (!origen) throw new ErrorContable("Elige el banco o la caja de donde se pagó.");
  const ncf = d.que === "factura" ? d.ncf.toUpperCase().replace(/[\s-]/g, "") : "";

  if (ncf) {
    const r = await registrarFacturaRapida(tx, empresaId, usuarioId, {
      proveedorId: "", nombre: d.proveedor, rnc: d.rnc, ncf, fecha: d.fecha, concepto, cuentaId: tipo.cuentaId, total: d.monto, itbis: d.itbis,
      tipoGasto: d.tipoGasto606, vence: d.fecha, archivo: { nombre, bytes: d.archivo.bytes }, pendienteId: null,
      pago: { origenId: cuentaId, fecha: d.fecha, formaPago: /caja/i.test(origen.nombre) ? "01" : "02", referencia: d.referencia },
    });
    return `Factura ${r.ncf} de ${monto} registrada y pagada. Va al 606 y se descontó de «${tipo.nombre}».`;
  }

  const s = await registrarSalida(tx, empresaId, usuarioId, {
    tipo: "oficina", fecha: d.fecha, origenId: cuentaId, destinoId: tipo.cuentaId, monto: d.monto, categoria: tipo.nombre,
    descripcion: [concepto, d.proveedor.trim()].filter(Boolean).join(" · ").slice(0, 300), referencia: d.referencia,
  });
  const [{ asiento_id }] = await tx<{ asiento_id: string }[]>`SELECT asiento_id FROM salidas WHERE id = ${s.id}`;
  await tx`INSERT INTO documentos (empresa_id, entidad, entidad_id, nombre, tipo, tamano, sha256, contenido, subido_por)
           VALUES (${empresaId}, 'asiento', ${asiento_id}, ${nombre}, ${clase}, ${d.archivo.bytes.length}, ${huella}, ${Buffer.from(d.archivo.bytes)}, ${usuarioId})`;
  return `Gasto de ${monto} guardado con su foto y su asiento n.º ${s.asiento}. Se descontó de «${tipo.nombre}».`;
}
