// Reconstrucción, entrega 4a: nada se paga fuera del presupuesto. Encendida la regla, un gasto, un pago a suplidor, una deuda del negocio, un
// asiento a mano o un movimiento del banco se detienen si su categoría no tiene monto ese mes o ya no alcanza. Quien autoriza puede subirlo.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { contabilizarAsiento, insertarAsiento, revertirAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarBorradorCompra, registrarCompra, registrarPago } from "../lib/compras.ts";
import { registrarDesdeMovimiento } from "../lib/conciliacion.ts";
import { autorizaPresupuesto } from "../lib/db.ts";
import { claveMonto, guardarMonto, montosDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";
import { fueraDelMes } from "../lib/regla-presupuesto.ts";
import { registrarSalida } from "../lib/salidas.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c, deuda, cuentaBanco, importacion;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const subir = () => { const f = new FormData(); f.set("subir_presupuesto", "1"); return f; };
const regla = (desde) => sql`UPDATE firmas SET regla_presupuesto_desde = ${desde} WHERE id = ${firma}`;
const poner = (categoria, centavos, lista = "oficina", mes = 5) => leer((tx) => guardarMonto(tx, empresa, 2026, mes, lista, categoria, centavos));
const presupuesto = async (categoria, lista = "oficina", mes = 5) => (await leer((tx) => montosDelAnio(tx, 2026))).get(claveMonto(lista, categoria, mes)) ?? 0n;
const cuantos = async (tabla) => (await leer((tx) => tx`SELECT count(*)::int AS n FROM ${tx(tabla)} WHERE empresa_id = ${empresa}`))[0].n;

// Una salida de dinero: por defecto un gasto de alquiler desde el banco el 10 de mayo.
const salida = (d, modo) => leer(async (tx) => {
  if (modo) await autorizaPresupuesto(tx, true, modo === "subir" ? subir() : null);
  return registrarSalida(tx, empresa, ana, {
    tipo: "oficina", fecha: "2026-05-10", origenId: c["110103"] ?? c["110102"], destinoId: "", categoria: "Alquiler local", ...d,
  });
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-regla-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma regla ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire Regla SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of [...CATALOGO_RD, ["110204", "Cuenta corriente – Patricia Paulino"]]) {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, r.id);
    }
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    await tx`SELECT configurar_tributaria(${empresa})`;
    return Object.fromEntries(ids);
  });
  await leer(async (tx) => {
    await sembrarCategorias(tx, empresa);
    [{ id: deuda }] = await tx`
      INSERT INTO deudas_presupuesto (empresa_id, acreedor, tipo, de_negocio, balance_inicial, pago_mensual, cuenta_prestamo_id, cuenta_interes_id)
      VALUES (${empresa}, 'Banco del préstamo', 'Financiamiento negocio', true, 100000, 5000, ${c["220101"]}, ${c["620102"] ?? c["620101"]}) RETURNING id`;
    [{ id: cuentaBanco }] = await tx`
      INSERT INTO cuentas_bancarias (empresa_id, cuenta_id, banco, nombre, saldo_inicial, fecha_inicial, creado_por)
      VALUES (${empresa}, ${c["110102"]}, 'Popular', 'Corriente', 0, '2026-01-01', ${ana}) RETURNING id`;
    [{ id: importacion }] = await tx`
      INSERT INTO importaciones_banco (empresa_id, cuenta_bancaria_id, estado, nombre, tipo, tamano, sha256, contenido, creado_por)
      VALUES (${empresa}, ${cuentaBanco}, 'importada', 'mayo.csv', 'csv', 1, ${`h${marca}`}, ${Buffer.from("x")}, ${ana}) RETURNING id`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally { await sql.end(); }
});

test("apagada no cambia nada; encendida detiene lo que no está en el presupuesto y no guarda nada", conBase, async () => {
  await salida({ monto: 10000n, fecha: "2026-04-10" });
  await regla("2026-05-01");
  const antes = [await cuantos("salidas"), await cuantos("asientos")];
  await assert.rejects(salida({ monto: 60000n }), (e) => /no está en el presupuesto de mayo.*Patricia/.test(e.message) && !/RD\$/.test(e.message));
  await assert.rejects(salida({ monto: 60000n }, "ver"), /«Alquiler local» no tiene monto/);
  assert.deepEqual([await cuantos("salidas"), await cuantos("asientos")], antes);
  await salida({ monto: 60000n, fecha: "2026-04-20" }); // antes del mes en que se encendió

  await poner("Alquiler local", 100000n);
  await salida({ monto: 60000n });
  await assert.rejects(salida({ monto: 60000n }, "ver"), /llegaría a RD\$1,200\.00 y tiene RD\$1,000\.00/);
  await salida({ monto: 40000n }); // justo lo que queda
  await assert.rejects(salida({ monto: 1n }), /no está en el presupuesto/);
});

test("quien autoriza puede subirlo al registrar, y queda anotado", conBase, async () => {
  await salida({ monto: 25000n }, "subir");
  assert.equal(await presupuesto("Alquiler local"), 125000n);
  const [f] = await leer((tx) => fueraDelMes(tx, 2026, 5));
  assert.deepEqual([f.categoria, f.como, f.presupuesto, f.exceso, f.quien], ["Alquiler local", "subido", "1000.00", "250.00", "Ana"]);
});

test("lo personal, el ahorro y los traspasos no pasan por la regla", conBase, async () => {
  const origenId = c["110102"];
  await salida({ tipo: "personal", origenId, destinoId: c["110204"], categoria: "Vivienda", monto: 500000n });
  const otra = c["110103"] ?? c["110101"];
  await salida({ tipo: "ahorro", origenId, destinoId: otra, categoria: null, monto: 500000n });
  await salida({ tipo: "traspaso", origenId, destinoId: otra, categoria: null, monto: 500000n });
});

test("la deuda del negocio se compara con lo presupuestado para deudas", conBase, async () => {
  const pago = () => salida({ tipo: "deuda", origenId: c["110102"], deudaId: deuda, categoria: null, monto: 500000n, interes: 0n }, "ver");
  await assert.rejects(pago(), /«Pago de deudas» no tiene monto/);
  await poner("Total", 500000n, "deuda");
  await pago();
  await assert.rejects(pago(), /Pago de deudas/);
});

test("el pago a un suplidor se compara con la categoría de la cuenta de su compra", conBase, async () => {
  const { proveedorId, compraId } = await leer(async (tx) => {
    const [{ id: proveedorId }] = await tx`
      INSERT INTO proveedores (empresa_id, nombre, tipo_identificacion, rnc) VALUES (${empresa}, 'Papelería', 'rnc', '101000001') RETURNING id`;
    const [{ id: exento }] = await tx`SELECT id FROM impuestos WHERE tipo = 'exento' LIMIT 1`;
    const compraId = await guardarBorradorCompra(tx, {
      empresaId: empresa, usuarioId: ana, proveedorId, tipo: "B01", ncf: "B0100000001", fecha: "2026-05-02", vence: "2026-06-02", moneda: "DOP",
      tasa: 10000n, tipoGasto: "02", itbisAlCosto: false, notas: null,
      lineas: [{ cuentaId: c["610206"], descripcion: "Papel", clase: "bien", cantidad: 10000n, precio: 30000n, impuestoIds: [exento] }],
    });
    await registrarCompra(tx, { empresaId: empresa, usuarioId: ana, compraId });
    return { proveedorId, compraId };
  });
  const pagar = () => leer((tx) => registrarPago(tx, {
    empresaId: empresa, usuarioId: ana, proveedorId, fecha: "2026-05-12", moneda: "DOP", tasa: 10000n, cuentaOrigenId: c["110102"], formaPago: "02",
    referencia: null, notas: null, pagado: 30000n, retenciones: [], aplicaciones: [{ compraId, monto: 30000n }],
  }));
  const pagos = await cuantos("pagos");
  await assert.rejects(pagar(), /no está en el presupuesto/);
  assert.equal(await cuantos("pagos"), pagos);
  await poner("Material gastable", 30000n);
  await pagar();
});

test("un asiento a mano que paga un gasto se detiene; el borrador, lo que no mueve dinero y la reversión no", conBase, async () => {
  const lineas = (cuenta, contra) => [
    { cuentaId: c[cuenta], debe: 70000n, haber: 0n }, { cuentaId: c[contra], debe: 0n, haber: 70000n },
  ];
  const asiento = (l, extra = {}) => leer((tx) => insertarAsiento(tx, {
    empresaId: empresa, usuarioId: ana, fecha: "2026-05-15", concepto: "Internet", origen: "manual", juntar: false, lineas: l, ...extra,
  }));
  await assert.rejects(asiento(lineas("610204", "110102")), /no está en el presupuesto/);
  const { id } = await asiento(lineas("610204", "110102"), { contabilizar: false });
  await assert.rejects(leer((tx) => contabilizarAsiento(tx, empresa, id, ana)), /no está en el presupuesto/);
  await asiento(lineas("610204", "210101")); // queda por pagar: todavía no sale dinero
  await leer(async (tx) => { await autorizaPresupuesto(tx, true, subir()); await contabilizarAsiento(tx, empresa, id, ana); });
  await leer((tx) => revertirAsiento(tx, { empresaId: empresa, asientoId: id, usuarioId: ana, fecha: "2026-05-16", motivo: "error" }));
});

test("lo que el banco cobra solo entra y queda marcado; un gasto cualquiera desde el banco se detiene", conBase, async () => {
  let n = 0;
  const movimiento = async (monto) => (await leer((tx) => tx`
    INSERT INTO movimientos_banco (empresa_id, cuenta_bancaria_id, importacion_id, fecha, descripcion, monto, huella, orden)
    VALUES (${empresa}, ${cuentaBanco}, ${importacion}, '2026-05-20', ${`mov ${++n}`}, ${monto}, ${`m${n}`}, ${n}) RETURNING id`))[0].id;
  const registrar = (movimientoId, cuenta) => leer((tx) => registrarDesdeMovimiento(tx, {
    empresaId: empresa, movimientoId, cuentaId: c[cuenta], concepto: "Del banco", tasa: null, usuarioId: ana,
  }));

  await registrar(await movimiento("-150.00"), "620101");
  const [f] = await leer((tx) => fueraDelMes(tx, 2026, 5));
  assert.deepEqual([f.como, f.exceso], ["banco", "150.00"]);

  const luz = await movimiento("-900.00");
  await assert.rejects(registrar(luz, "610202"), /no está en el presupuesto/);
  const [{ estado }] = await leer((tx) => tx`SELECT estado FROM movimientos_banco WHERE id = ${luz}`);
  assert.equal(estado, "pendiente");
  await registrar(await movimiento("5000.00"), "620101"); // entra dinero: no es un pago
});

test("en una empresa que no es la que factura la regla no existe", conBase, async () => {
  await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
  await sql`UPDATE empresas SET contabilidad_propia = true WHERE id = ${empresa}`;
  try {
    await salida({ monto: 99900n, categoria: "Software" });
  } finally {
    await sql`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
  }
});
