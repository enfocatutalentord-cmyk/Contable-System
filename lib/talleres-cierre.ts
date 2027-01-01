// Laboratorio de Imperios (fase 3, entrega 17): cerrar una edición. El cierre crea, en una sola transacción, lo que queda por pagar del
// curso, la transferencia de la parte de la dueña, el fondo y el pago a la socia con su retención (que así sale en el 606 y el IR-17).
import { anularCompra, anularPago, guardarBorradorCompra, registrarCompra, registrarPago, TIPOS_COMPRA, type TipoCompra } from "./compras.ts";
import type { Tx } from "./db.ts";
import { cuentaBajo } from "./empresa-propia.ts";
import { listarImpuestos, listarRetenciones } from "./fiscal.ts";
import { aCentavos, deCentavos, leerMonto, verMonto } from "./montos.ts";
import { anotar } from "./personal.ts";
import { agregarPendiente, descartarPendiente } from "./presupuesto-pendientes.ts";
import { anularSalida, cuentasDeSocia, cuentasParaSalida, registrarSalida } from "./salidas.ts";
import { costosDe, edicionesDe, ErrorTaller, reglasDe } from "./talleres.ts";
import { calcular, repartoDeCierre } from "./talleres-calculo.ts";
import { inscripcionesDe } from "./talleres-inscripciones.ts";
import { tasaDeTexto } from "./ventas.ts";

const mal = (m: string) => new ErrorTaller(m);
export const COMO_GASTO = { pagado: "Ya está pagado", pendiente: "Queda por pagar", factura: "Por pagar, con comprobante y retención" } as const;
export type ComoGasto = keyof typeof COMO_GASTO;
export const CATEGORIA_REPARTO_TALLER = "Reparto de talleres";

export type GastoCierre = { concepto: string; monto: bigint; como: ComoGasto; persona: string | null };

// Lo que hay que mirar antes de cerrar: lo cobrado, quién debe, el presupuesto de gastos y el equipo.
export async function preparacionDeCierre(tx: Tx, edicionId: string) {
  const [edicion] = await edicionesDe(tx, { id: edicionId });
  if (!edicion) throw mal("Esa edición ya no existe.");
  const inscritos = await inscripcionesDe(tx, { edicionId });
  const conPago = inscritos.filter((i) => aCentavos(i.pagado) > 0n);
  const cobrado = conPago.reduce((a, i) => a + aCentavos(i.pagado), 0n);
  const deudores = conPago.map((i) => ({ nombre: i.nombre, debe: aCentavos(i.precio) - aCentavos(i.pagado) })).filter((d) => d.debe > 0n);
  const [t] = await tx<{ itbis: string }[]>`
    SELECT COALESCE(sum(f.itbis), 0)::text AS itbis FROM taller_pagos p JOIN facturas f ON f.id = p.factura_id AND NOT f.anulada
      JOIN taller_inscripciones i ON i.id = p.inscripcion_id WHERE i.edicion_id = ${edicionId}`;
  const itbis = aCentavos(t.itbis);
  const reglas = await reglasDe(tx);
  const lineas = await costosDe(tx, edicionId);
  const calculo = calcular({
    lineas, sesiones: edicion.fechas.length || 1, cupo: conPago.length, cobro: "grupo",
    precio: deCentavos(cobrado - itbis), margen: "0.00",
  });
  const personas = await tx<{ id: string; nombre: string; cobra: string }[]>`
    SELECT p.id, p.nombre, r.cobra FROM edicion_equipo q JOIN taller_personas p ON p.id = q.persona_id JOIN taller_roles r ON r.id = p.rol_id
     WHERE q.edicion_id = ${edicionId}`;
  const nombres = new Map(personas.map((p) => [p.id, p.nombre]));
  const gastos = lineas.map((l, i) => ({
    concepto: l.concepto, monto: calculo.porLinea[i], persona: l.personaId ? nombres.get(l.personaId) ?? null : null,
    como: (l.personaId ? "pendiente" : "pagado") as ComoGasto,
  })).filter((g) => g.monto > 0n);
  const [socia] = await tx<{ nombre: string }[]>`
    SELECT p.nombre FROM taller_personas p JOIN taller_roles r ON r.id = p.rol_id WHERE r.cobra = 'reparto' AND p.activa
     ORDER BY EXISTS (SELECT 1 FROM edicion_equipo q WHERE q.persona_id = p.id AND q.edicion_id = ${edicionId}) DESC, lower(p.nombre) LIMIT 1`;
  return { edicion, cobrado, itbis, deudores, gastos, estudiantes: conPago.length, socia: socia?.nombre ?? "", reglas };
}

export type DatosCierre = {
  edicionId: string; fecha: string; hoy: string; gastos: { concepto: string; monto: string; como: string; nombre: string; cedula: string }[];
  motivoDeuda: string;
  propiaOrigen: string; propiaDestino: string; sociaCuentaId: string | null;
  fondoDestino: string;
  socia: { nombre: string; cedula: string; ncf: string; origen: string; formaPago: string; referencia: string | null };
};

async function proveedorPersona(tx: Tx, empresaId: string, nombre: string, cedula: string, retencionId: string | null): Promise<string> {
  const documento = cedula.replace(/\D/g, "");
  if (!nombre.trim()) throw mal("Escribe el nombre de la persona que cobra.");
  if (documento.length !== 11 && documento.length !== 9) throw mal(`Escribe la cédula de ${nombre.trim()} (11 dígitos) o su RNC (9).`);
  const [ya] = await tx<{ id: string; activo: boolean }[]>`SELECT id, activo FROM proveedores WHERE rnc = ${documento} ORDER BY activo DESC LIMIT 1`;
  if (ya && !ya.activo) throw mal(`El proveedor con la cédula de ${nombre.trim()} está inactivo.`);
  const id = ya?.id ?? (await tx<{ id: string }[]>`
    INSERT INTO proveedores (empresa_id, nombre, rnc, tipo_identificacion)
    VALUES (${empresaId}, ${nombre.trim().slice(0, 160)}, ${documento}, ${documento.length === 9 ? "rnc" : "cedula"}) RETURNING id`)[0].id;
  // Para que «Pagos» sugiera la retención cuando le toque.
  if (retencionId) await tx`UPDATE proveedores SET retenciones = ARRAY[${retencionId}::uuid] WHERE id = ${id} AND cardinality(retenciones) = 0`;
  return id;
}

// La factura de sus honorarios: con su NCF, o el comprobante de compras (B11) que emite Empire.
async function facturaDeHonorarios(tx: Tx, d: {
  empresaId: string; usuarioId: string; proveedorId: string; ncf: string; fecha: string; monto: bigint; concepto: string; cuentaId: string;
}): Promise<string> {
  const ncf = d.ncf.toUpperCase().replace(/\s/g, "");
  const tipo = (ncf ? ncf.slice(0, 3) : "B11") as TipoCompra;
  if (!(TIPOS_COMPRA as readonly string[]).includes(tipo)) throw mal("El NCF no es de un comprobante de compra.");
  const exento = (await listarImpuestos(tx, d.fecha)).find((i) => i.tipo === "exento");
  if (!exento) throw mal("No hay un impuesto «exento» vigente en esa fecha.");
  const compraId = await guardarBorradorCompra(tx, {
    empresaId: d.empresaId, usuarioId: d.usuarioId, proveedorId: d.proveedorId, tipo, ncf: ncf || null, fecha: d.fecha, vence: d.fecha,
    moneda: "DOP", tasa: tasaDeTexto("1"), tipoGasto: "02", itbisAlCosto: false, notas: null,
    lineas: [{ descripcion: d.concepto.slice(0, 200), clase: "servicio", cantidad: 10000n, precio: d.monto, cuentaId: d.cuentaId, impuestoIds: [exento.id] }],
  });
  await registrarCompra(tx, { empresaId: d.empresaId, usuarioId: d.usuarioId, compraId }, { autorizada: true });
  return compraId;
}

async function retencionDeHonorarios(tx: Tx, fecha: string, pct: string): Promise<string | null> {
  if (aCentavos(pct) === 0n) return null;
  const todas = (await listarRetenciones(tx, fecha)).filter((r) => r.impuesto === "isr" && aCentavos(Number(r.tasa).toFixed(2)) === aCentavos(pct));
  const r = todas.find((x) => x.codigo_606 === 2) ?? todas[0];
  if (!r) throw mal(`No hay una retención de ISR del ${Number(pct)} % vigente en esa fecha. Revisa la retención en Configuración de talleres o en los impuestos de Empire.`);
  return r.id;
}

export async function cerrarEdicion(tx: Tx, empresaId: string, usuarioId: string, d: DatosCierre): Promise<string> {
  await tx`SELECT 1 FROM taller_ediciones WHERE id = ${d.edicionId} FOR UPDATE`;
  const p = await preparacionDeCierre(tx, d.edicionId);
  if (p.edicion.estado === "cancelado") throw mal("Esa edición está cancelada: no se cierra.");
  const ultima = p.edicion.fechas[p.edicion.fechas.length - 1];
  if (!ultima || ultima > d.hoy) throw mal("El taller se cierra cuando ya pasó su última fecha.");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.fecha)) throw mal("Escribe la fecha del cierre.");
  if (d.fecha > d.hoy) throw mal("La fecha del cierre no puede ser futura.");
  const [ya] = await tx`SELECT 1 FROM taller_cierres WHERE edicion_id = ${d.edicionId} AND NOT anulado`;
  if (ya) throw mal("Esta edición ya está cerrada.");
  if (p.cobrado <= 0n) throw mal("No hay nada cobrado en esta edición: no hay qué cerrar.");
  const deben = p.deudores.reduce((a, x) => a + x.debe, 0n);
  if (deben > 0n && d.motivoDeuda.trim().length < 3) throw mal(`Hay estudiantes que deben RD$${verMonto(deben)}. Escribe por qué se cierra así.`);

  const gastos = d.gastos.map((g) => {
    const concepto = g.concepto.trim().slice(0, 120);
    const m = leerMonto(g.monto);
    if (m === null) throw mal(`Revisa el monto de «${concepto || "un gasto"}».`);
    if (!(g.como in COMO_GASTO)) throw mal(`Revisa cómo se paga «${concepto}».`);
    return { ...g, concepto, monto: aCentavos(m), como: g.como as ComoGasto };
  }).filter((g) => g.monto > 0n);
  if (gastos.some((g) => !g.concepto)) throw mal("Hay un gasto sin nombre.");
  const totalGastos = gastos.reduce((a, g) => a + g.monto, 0n);
  const r = repartoDeCierre({
    cobrado: p.cobrado, itbis: p.itbis, gastos: totalGastos, fondoPct: p.reglas.fondo_pct, fondoBase: p.reglas.fondo_base,
    repartoPct: p.reglas.reparto_pct, retencionPct: p.reglas.retencion_pct,
  });

  const nombre = `${p.edicion.taller} · ${p.edicion.nombre}`;
  const efectivo = (await cuentasParaSalida(tx)).efectivo;
  const banco = (valor: string, que: string) => {
    const id = valor.startsWith("e:") ? valor.slice(2) : "";
    if (!efectivo.some((c) => c.id === id)) throw mal(`Elige ${que}.`);
    return id;
  };

  const [{ id }] = await tx<{ id: string }[]>`
    INSERT INTO taller_cierres (empresa_id, edicion_id, fecha, cobrado, itbis, gastos, ganancia, fondo, parte_propia, parte_socia, retencion,
                                deben, motivo_deuda, socia_nombre, creado_por)
    VALUES (${empresaId}, ${d.edicionId}, ${d.fecha}, ${deCentavos(p.cobrado)}, ${deCentavos(p.itbis)}, ${deCentavos(totalGastos)},
            ${deCentavos(r.ganancia)}, ${deCentavos(r.fondo)}, ${deCentavos(r.propia)}, ${deCentavos(r.socia)}, ${deCentavos(r.retencion)},
            ${deCentavos(deben)}, ${d.motivoDeuda.trim().slice(0, 300) || null}, ${d.socia.nombre.trim().slice(0, 120) || null}, ${usuarioId})
    RETURNING id`;

  const retencionId = await retencionDeHonorarios(tx, d.fecha, p.reglas.retencion_pct);
  let cuentaGasto: string | null = null;
  const gastoDe = async () => cuentaGasto ??= await cuentaBajo(tx, empresaId, "6102", "Gastos de talleres", []);
  for (const [orden, g] of gastos.entries()) {
    let pendienteId: string | null = null, compraId: string | null = null;
    if (g.como !== "pagado") {
      const cuenta = await gastoDe();
      if (!cuenta) throw mal("No se pudo crear la cuenta «Gastos de talleres».");
      const concepto = `${g.concepto} · ${nombre}`.slice(0, 200);
      if (g.como === "pendiente") {
        pendienteId = await agregarPendiente(tx, empresaId, usuarioId, {
          tipo: "oficina", fecha: d.fecha, categoria: null, descripcion: g.nombre.trim() ? `${concepto} · ${g.nombre.trim()}`.slice(0, 200) : concepto, monto: g.monto, cuentaId: cuenta,
        });
      } else {
        const proveedorId = await proveedorPersona(tx, empresaId, g.nombre, g.cedula, retencionId);
        compraId = await facturaDeHonorarios(tx, { empresaId, usuarioId, proveedorId, ncf: "", fecha: d.fecha, monto: g.monto, concepto, cuentaId: cuenta });
      }
    }
    await tx`INSERT INTO taller_cierre_gastos (empresa_id, cierre_id, orden, concepto, monto, como, gasto_pendiente_id, compra_id)
             VALUES (${empresaId}, ${id}, ${orden}, ${g.concepto}, ${deCentavos(g.monto)}, ${g.como}, ${pendienteId}, ${compraId})`;
  }

  // Parte de la socia: su factura y su pago, con la retención.
  if (r.socia > 0n) {
    const origenId = banco(d.socia.origen, "de qué cuenta se le paga a la socia");
    const cuenta = await cuentaBajo(tx, empresaId, "6102", "Honorarios por reparto de talleres", []);
    if (!cuenta) throw mal("No se pudo crear la cuenta de honorarios de la socia.");
    const proveedorId = await proveedorPersona(tx, empresaId, d.socia.nombre, d.socia.cedula, retencionId);
    const compraId = await facturaDeHonorarios(tx, {
      empresaId, usuarioId, proveedorId, ncf: d.socia.ncf, fecha: d.fecha, monto: r.socia, concepto: `Honorarios por reparto · ${nombre}`, cuentaId: cuenta,
    });
    const numero = await registrarPago(tx, {
      empresaId, usuarioId, proveedorId, fecha: d.fecha, moneda: "DOP", tasa: tasaDeTexto("1"), cuentaOrigenId: origenId,
      formaPago: d.socia.formaPago, referencia: d.socia.referencia, notas: `Reparto de talleres · ${nombre}`.slice(0, 300), pagado: r.netoSocia,
      retenciones: retencionId && r.retencion > 0n ? [{ retencionId, monto: r.retencion }] : [], aplicaciones: [{ compraId, monto: r.socia }],
    });
    const [pago] = await tx<{ id: string }[]>`SELECT id FROM pagos WHERE numero = ${numero}`;
    await tx`UPDATE taller_cierres SET compra_socia_id = ${compraId}, pago_socia_id = ${pago.id} WHERE id = ${id}`;
  }

  // Parte de la dueña: a una cuenta personal (cuenta corriente de la socia, como el reparto de la ganancia) o a otra de la empresa.
  if (r.propia > 0n) {
    const origenId = banco(d.propiaOrigen, "de qué cuenta sale tu parte");
    const descripcion = `Mi parte · ${nombre}`.slice(0, 200);
    let salidaId: string | null = null;
    if (d.propiaDestino.startsWith("p:")) {
      const socias = await cuentasDeSocia(tx);
      const socia = socias.find((c) => c.id === d.sociaCuentaId) ?? (socias.length === 1 ? socias[0] : null);
      if (!socia) throw mal(socias.length ? "Elige la cuenta corriente de la socia." : "Falta la cuenta corriente de la socia: registra a la socia en la ficha de Empire.");
      const s = await registrarSalida(tx, empresaId, usuarioId, {
        tipo: "personal", fecha: d.fecha, origenId, destinoId: socia.id, monto: r.propia, categoria: CATEGORIA_REPARTO_TALLER, descripcion,
      });
      await anotar(tx, empresaId, usuarioId, { cuentaId: d.propiaDestino.slice(2), fecha: d.fecha, monto: r.propia, tipo: "traspaso", concepto: descripcion, salidaId: s.id });
      salidaId = s.id;
    } else {
      const destinoId = banco(d.propiaDestino, "a qué cuenta entra tu parte");
      if (destinoId !== origenId) salidaId = (await registrarSalida(tx, empresaId, usuarioId, { tipo: "traspaso", fecha: d.fecha, origenId, destinoId, monto: r.propia, descripcion })).id;
    }
    await tx`UPDATE taller_cierres SET salida_propia_id = ${salidaId} WHERE id = ${id}`;
  }

  // Fondo: si se pone en otra cuenta, se transfiere; si no, queda apartado donde está.
  if (r.fondo > 0n && d.fondoDestino) {
    const destinoId = banco(d.fondoDestino, "dónde se guarda el fondo");
    const origenId = banco(d.propiaOrigen, "de qué cuenta sale el fondo");
    if (destinoId !== origenId) {
      const s = await registrarSalida(tx, empresaId, usuarioId, { tipo: "ahorro", fecha: d.fecha, origenId, destinoId, monto: r.fondo, descripcion: `Fondo de talleres · ${nombre}`.slice(0, 200) });
      await tx`UPDATE taller_cierres SET salida_fondo_id = ${s.id} WHERE id = ${id}`;
    }
  }
  return id;
}

// Deshacer anula todo lo que creó el cierre. Si algo ya se pagó, o está conciliado o en un período cerrado, no cambia nada.
export async function deshacerCierre(tx: Tx, empresaId: string, usuarioId: string, cierreId: string) {
  const motivo = "Se deshizo el cierre del taller";
  const [c] = await tx<{ salida_propia_id: string | null; salida_fondo_id: string | null; compra_socia_id: string | null; pago: number | null; pago_anulado: boolean | null }[]>`
    SELECT c.salida_propia_id, c.salida_fondo_id, c.compra_socia_id, p.numero AS pago, p.anulado AS pago_anulado
      FROM taller_cierres c LEFT JOIN pagos p ON p.id = c.pago_socia_id WHERE c.id = ${cierreId} AND NOT c.anulado FOR UPDATE OF c`;
  if (!c) throw mal("Ese cierre no existe.");
  const anular = async (compraId: string) => {
    const [x] = await tx<{ anulada: boolean; tipo_comprobante: string }[]>`SELECT anulada, tipo_comprobante FROM compras WHERE id = ${compraId}`;
    if (x && !x.anulada) await anularCompra(tx, { empresaId, usuarioId, compraId, motivo, motivo608: "04" });
  };
  if (c.pago !== null && !c.pago_anulado) await anularPago(tx, { empresaId, usuarioId, numero: c.pago, motivo });
  if (c.compra_socia_id) await anular(c.compra_socia_id);
  const gastos = await tx<{ concepto: string; gasto_pendiente_id: string | null; compra_id: string | null; estado: string | null }[]>`
    SELECT g.concepto, g.gasto_pendiente_id, g.compra_id, p.estado FROM taller_cierre_gastos g
      LEFT JOIN gastos_pendientes p ON p.id = g.gasto_pendiente_id WHERE g.cierre_id = ${cierreId}`;
  for (const g of gastos) {
    if (g.estado === "pagado") throw mal(`«${g.concepto}» ya se pagó: anula primero ese pago.`);
    if (g.gasto_pendiente_id && g.estado === "pendiente") await descartarPendiente(tx, g.gasto_pendiente_id);
    if (g.compra_id) await anular(g.compra_id);
  }
  for (const salidaId of [c.salida_propia_id, c.salida_fondo_id]) {
    if (!salidaId) continue;
    const [s] = await tx<{ anulada: boolean }[]>`SELECT anulada FROM salidas WHERE id = ${salidaId}`;
    if (s && !s.anulada) await anularSalida(tx, salidaId, usuarioId, motivo);
  }
  await tx`UPDATE taller_cierres SET anulado = true WHERE id = ${cierreId}`;
}

export type Cierre = {
  id: string; edicion_id: string; taller_id: string; taller: string; nombre: string; fecha: string; cobrado: string; itbis: string; gastos: string;
  ganancia: string; fondo: string; parte_propia: string; parte_socia: string; retencion: string; deben: string; motivo_deuda: string | null; socia_nombre: string | null;
};

export const cierresDe = (tx: Tx, f: { edicionId?: string | null; tallerId?: string | null; desde?: string | null; hasta?: string | null } = {}) => tx<Cierre[]>`
  SELECT c.id, c.edicion_id, t.id AS taller_id, t.nombre AS taller, e.nombre, to_char(c.fecha, 'YYYY-MM-DD') AS fecha, c.cobrado::text, c.itbis::text,
         c.gastos::text, c.ganancia::text, c.fondo::text, c.parte_propia::text, c.parte_socia::text, c.retencion::text, c.deben::text, c.motivo_deuda, c.socia_nombre
    FROM taller_cierres c JOIN taller_ediciones e ON e.id = c.edicion_id JOIN talleres t ON t.id = e.taller_id
   WHERE NOT c.anulado AND (${f.edicionId ?? null}::uuid IS NULL OR e.id = ${f.edicionId ?? null}::uuid)
     AND (${f.tallerId ?? null}::uuid IS NULL OR t.id = ${f.tallerId ?? null}::uuid)
     AND (${f.desde ?? null}::date IS NULL OR c.fecha >= ${f.desde ?? null}::date) AND (${f.hasta ?? null}::date IS NULL OR c.fecha <= ${f.hasta ?? null}::date)
   ORDER BY c.fecha DESC, t.nombre`;

export const gastosDelCierre = (tx: Tx, cierreId: string) => tx<{ concepto: string; monto: string; como: ComoGasto; pagado: boolean }[]>`
  SELECT g.concepto, g.monto::text, g.como,
         (g.como = 'pagado' OR COALESCE(p.estado = 'pagado', false)
          OR COALESCE((SELECT s.saldo <= 0 FROM saldos_compra s WHERE s.compra_id = g.compra_id), false)) AS pagado
    FROM taller_cierre_gastos g LEFT JOIN gastos_pendientes p ON p.id = g.gasto_pendiente_id WHERE g.cierre_id = ${cierreId} ORDER BY g.orden`;
