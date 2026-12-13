// Reconstrucción, entrega 4b: las deudas del negocio con su cuota y su fecha, y los pagos de ITBIS, TSS y retenciones dentro del presupuesto.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { insertarAsiento, revertirAsiento } from "../lib/asientos.ts";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarBorradorCompra, registrarCompra, registrarPago } from "../lib/compras.ts";
import { avisosDeCuotas, cuotaPendiente, fechaCuota } from "../lib/cuotas.ts";
import { autorizaPresupuesto } from "../lib/db.ts";
import { CATEGORIAS_FISCALES, categoriasDe, montosDelAnio, montosEscritos, realDelAnio, sembrarCategorias } from "../lib/presupuesto.ts";
import { aprobarPlan, guardarDeuda, listarDeudas, quitarDeuda } from "../lib/presupuesto-metas.ts";
import { anularSalida, registrarSalida } from "../lib/salidas.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, c;
const padre = (k) => (k.length === 1 ? null : k.length === 2 ? k[0] : k.slice(0, -2));
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
// Lo gastado de un mes, por categoría, en centavos.
const gastado = async (mes) => Object.fromEntries((await leer((tx) => realDelAnio(tx, 2026)))[mes - 1].oficina);
const asiento = (fecha, lineas) => leer((tx) => insertarAsiento(tx, {
  empresaId: empresa, usuarioId: ana, fecha, concepto: "Pago", origen: "manual", juntar: false,
  lineas: lineas.map(([codigo, debe, haber]) => ({ cuentaId: c[codigo], debe, haber })),
}));

test("las cuotas: mismo día cada mes, una por pago, y se avisa desde cinco días antes", () => {
  assert.deepEqual([0, 1, 2].map((n) => fechaCuota("2026-12-31", n)), ["2026-12-31", "2027-01-31", "2027-02-28"]);
  const base = { primera: "2026-12-15", cuota: 500000n, saldo: 10000000n, hoy: "2027-02-20", pagos: 0 };
  assert.deepEqual(cuotaPendiente(base), { fecha: "2026-12-15", monto: 500000n, atrasadas: 3, debe: 1500000n });
  assert.deepEqual(cuotaPendiente({ ...base, pagos: 3 }), { fecha: "2027-03-15", monto: 500000n, atrasadas: 0, debe: 500000n });
  assert.deepEqual(cuotaPendiente({ ...base, saldo: 200000n }), { fecha: "2026-12-15", monto: 200000n, atrasadas: 3, debe: 200000n });
  assert.equal(cuotaPendiente({ ...base, saldo: 0n }), null);
  assert.equal(cuotaPendiente({ ...base, primera: null }), null);

  const deuda = (hoy, pagos = 0) => [{ acreedor: "Banco", deNegocio: true, cuota: cuotaPendiente({ ...base, hoy, pagos }) }];
  assert.deepEqual(avisosDeCuotas(deuda("2026-12-09"), "2026-12-09"), []);
  assert.match(avisosDeCuotas(deuda("2026-12-10"), "2026-12-10")[0].texto, /Cuota de Banco: RD\$5,000\.00, vence el/);
  assert.equal(avisosDeCuotas(deuda("2026-12-15"), "2026-12-15")[0].nivel, "aviso");
  assert.equal(avisosDeCuotas(deuda("2026-12-16"), "2026-12-16")[0].nivel, "urgente");
  assert.match(avisosDeCuotas(deuda("2027-02-20"), "2027-02-20")[0].texto, /^3 cuotas atrasadas de Banco: RD\$15,000\.00/);
  assert.deepEqual(avisosDeCuotas([{ ...deuda("2027-02-20")[0], deNegocio: false }], "2027-02-20"), []);
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-4b-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma 4b ${marca}`}) RETURNING id`;
  c = await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id) VALUES ('Empire 4b SRL', ${firma}) RETURNING id`;
    await tx`UPDATE firmas SET empresa_propia_id = ${empresa} WHERE id = ${firma}`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of CATALOGO_RD) {
      const [r] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, r.id);
    }
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    await tx`SELECT configurar_tributaria(${empresa})`;
    return Object.fromEntries(ids);
  });
  await leer((tx) => sembrarCategorias(tx, empresa));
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

test("la persona queda como suplidor, cada pago cierra una cuota y anularlo la devuelve", conBase, async () => {
  const datos = {
    tipo: "Financiamiento negocio", inicial: 3000000n, pagoMensual: 1000000n, cuentaPrestamoId: c["210401"], cuentaInteresId: c["620102"],
  };
  const guardar = (d) => leer((tx) => guardarDeuda(tx, empresa, { ...datos, ...d }));
  const ver = async (id, hoy = "2026-03-01") => (await leer((tx) => listarDeudas(tx, hoy))).find((x) => x.id === id);
  const suplidores = () => leer((tx) => tx`SELECT nombre FROM proveedores ORDER BY nombre`);

  await assert.rejects(guardar({ acreedor: "  " }), /suplidor o escribe el nombre/);
  const id = await guardar({ acreedor: "Don Pedro Pérez", proxima: "2026-03-15" });
  assert.deepEqual((await suplidores()).map((s) => s.nombre), ["Don Pedro Pérez"]);
  assert.deepEqual((await ver(id)).cuota, { fecha: "2026-03-15", monto: 1000000n, atrasadas: 0, debe: 1000000n });

  const pagar = (monto, interes = 0n) => leer((tx) => registrarSalida(tx, empresa, ana, {
    tipo: "deuda", fecha: "2026-03-10", origenId: c["110103"], destinoId: "", monto, interes, deudaId: id,
  }));
  const primero = await pagar(900000n); // el monto se puede cambiar: igual cierra la cuota de marzo
  assert.deepEqual([(await ver(id)).cuota.fecha, (await ver(id)).saldo], ["2026-04-15", 2100000n]);

  // Cambiar la deuda sin tocar la fecha no mueve el calendario; ni quita al suplidor.
  await guardar({ id, acreedor: "", proxima: "2026-04-15", pagoMensual: 1100000n });
  assert.deepEqual([(await ver(id)).cuota.fecha, (await ver(id)).cuota.monto, (await ver(id)).acreedor], ["2026-04-15", 1100000n, "Don Pedro Pérez"]);
  await leer((tx) => anularSalida(tx, primero.id, ana, "Se registró dos veces"));
  assert.equal((await ver(id)).cuota.fecha, "2026-03-15");

  // Otra fecha: el calendario arranca de ella.
  await guardar({ id, acreedor: "Don Pedro Pérez", proxima: "2026-06-30" });
  assert.equal((await ver(id)).cuota.fecha, "2026-06-30");

  // Un suplidor que ya existe se reutiliza, por nombre o elegido.
  const [{ id: proveedorId }] = await leer((tx) => tx`INSERT INTO proveedores (empresa_id, nombre) VALUES (${empresa}, 'Muebles del Este') RETURNING id`);
  const porNombre = await guardar({ acreedor: "muebles del este" });
  assert.deepEqual([(await ver(porNombre)).proveedorId, (await ver(porNombre)).acreedor, (await ver(porNombre)).cuota], [proveedorId, "Muebles del Este", null]);
  assert.equal((await suplidores()).length, 2);
  await assert.rejects(guardar({ acreedor: "Otro", pagoMensual: 0n, proxima: "2026-06-30" }), /monto de la cuota/);
});

test("una deuda nueva espera la aprobación de su plan; aprobada, cada cuota cae en su mes", conBase, async () => {
  const id = await leer((tx) => guardarDeuda(tx, empresa, {
    acreedor: "Imprenta del plan", tipo: "Financiamiento negocio", inicial: 900000n, pagoMensual: 300000n, frecuencia: "mensual",
    cuentaPrestamoId: c["210401"], cuentaInteresId: c["620102"], proxima: "2029-02-10", porAprobar: true,
  }));
  const ver = async () => (await leer((tx) => listarDeudas(tx, "2029-01-01"))).find((x) => x.id === id);
  const delMes = async (mes) => (await leer((tx) => montosDelAnio(tx, 2029))).get(`deuda|Total|${mes}`) ?? 0n;
  assert.deepEqual([(await ver()).estado, (await ver()).cuota, await delMes(2)], ["Por aprobar", null, 0n]);
  await leer((tx) => aprobarPlan(tx, id));
  assert.equal((await ver()).cuota.fecha, "2029-02-10");
  assert.deepEqual([await delMes(1), await delMes(2), await delMes(4), await delMes(5)], [0n, 300000n, 300000n, 0n]);
  assert.equal((await leer((tx) => montosEscritos(tx, 2029))).size, 0, "lo del plan no queda escrito a mano");
  await assert.rejects(leer((tx) => aprobarPlan(tx, id)), /ya estaba aprobado/);
  await leer((tx) => quitarDeuda(tx, id));
});

test("cada pago a la DGII o a la TSS tiene su categoría", conBase, async () => {
  const nombres = (await leer((tx) => categoriasDe(tx, "oficina"))).map((x) => x.nombre);
  for (const n of Object.values(CATEGORIAS_FISCALES)) assert.ok(nombres.includes(n), n);
  await leer((tx) => sembrarCategorias(tx, empresa));
  assert.equal((await leer((tx) => categoriasDe(tx, "oficina"))).length, nombres.length, "no se repiten");
});

test("con retención, al suplidor cuenta lo entregado y la retención al pagarla, sin contarse dos veces", conBase, async () => {
  const { proveedorId, compraId, retencion } = await leer(async (tx) => {
    const [{ id: proveedorId }] = await tx`
      INSERT INTO proveedores (empresa_id, nombre, tipo_identificacion, rnc) VALUES (${empresa}, 'Abogada', 'cedula', '00100000001') RETURNING id`;
    const [{ id: exento }] = await tx`SELECT id FROM impuestos WHERE tipo = 'exento' LIMIT 1`;
    const [{ id: retencion }] = await tx`SELECT id FROM retenciones WHERE impuesto = 'isr' AND tasa = 10 LIMIT 1`;
    const compraId = await guardarBorradorCompra(tx, {
      empresaId: empresa, usuarioId: ana, proveedorId, tipo: "B01", ncf: "B0100000009", fecha: "2026-04-02", vence: "2026-04-30", moneda: "DOP",
      tasa: 10000n, tipoGasto: "02", itbisAlCosto: false, notas: null,
      lineas: [{ cuentaId: c["610206"], descripcion: "Servicio", clase: "servicio", cantidad: 10000n, precio: 1000000n, impuestoIds: [exento] }],
    });
    await registrarCompra(tx, { empresaId: empresa, usuarioId: ana, compraId });
    return { proveedorId, compraId, retencion };
  });
  await leer((tx) => registrarPago(tx, {
    empresaId: empresa, usuarioId: ana, proveedorId, fecha: "2026-04-10", moneda: "DOP", tasa: 10000n, cuentaOrigenId: c["110103"], formaPago: "02",
    referencia: null, notas: null, pagado: 900000n, retenciones: [{ retencionId: retencion, monto: 100000n }], aplicaciones: [{ compraId, monto: 1000000n }],
  }));
  assert.deepEqual(await gastado(4), { "Material gastable": 900000n });
  await asiento("2026-05-10", [["210203", 100000n, 0n], ["110103", 0n, 100000n]]);
  assert.deepEqual(await gastado(5), { "ISR retenido (DGII)": 100000n });
});

test("el IT-1 cuenta por el dinero que salió, y la reversión lo deshace", conBase, async () => {
  // ITBIS por pagar de 1,800 menos 800 adelantado: del banco salen 1,000.
  const p = await asiento("2026-06-15", [["210201", 180000n, 0n], ["110401", 0n, 80000n], ["110103", 0n, 100000n]]);
  assert.deepEqual(await gastado(6), { "ITBIS (DGII)": 100000n });
  await leer((tx) => revertirAsiento(tx, { empresaId: empresa, asientoId: p.id, usuarioId: ana, fecha: "2026-06-20", motivo: "error" }));
  assert.deepEqual(await gastado(6), {});
  // Solo compensar, sin mover dinero, no es un pago; cobrar una venta con ITBIS tampoco.
  await asiento("2026-06-22", [["210201", 80000n, 0n], ["110401", 0n, 80000n]]);
  await asiento("2026-06-23", [["110103", 118000n, 0n], ["210201", 0n, 18000n], ["110201", 0n, 100000n]]);
  assert.deepEqual(await gastado(6), {});
});

test("en una nómina lo retenido no ha salido: cuenta cuando se paga a la TSS", conBase, async () => {
  const nomina = await asiento("2026-07-30", [["610101", 1000000n, 0n], ["210302", 0n, 60000n], ["210204", 0n, 40000n], ["110103", 0n, 900000n]]);
  assert.deepEqual(await gastado(7), { "Nómina": 900000n });
  await asiento("2026-08-03", [["210302", 60000n, 0n], ["110103", 0n, 60000n]]);
  assert.deepEqual(await gastado(8), { TSS: 60000n });
  await leer((tx) => revertirAsiento(tx, { empresaId: empresa, asientoId: nomina.id, usuarioId: ana, fecha: "2026-09-01", motivo: "error" }));
  assert.deepEqual(await gastado(9), { "Nómina": -900000n });
});

test("la TSS se puede pagar como salida, y con la regla encendida pide estar en el presupuesto", conBase, async () => {
  const pagar = () => leer(async (tx) => {
    await autorizaPresupuesto(tx, true, null);
    return registrarSalida(tx, empresa, ana, {
      tipo: "oficina", fecha: "2026-10-03", origenId: c["110103"], destinoId: "", categoria: "TSS", monto: 50000n,
    });
  });
  await sql`UPDATE firmas SET regla_presupuesto_desde = '2026-10-01' WHERE id = ${firma}`;
  await assert.rejects(pagar(), /«TSS» no tiene monto/);
  await assert.rejects(asiento("2026-10-05", [["210201", 50000n, 0n], ["110103", 0n, 50000n]]), /no está en el presupuesto/);
  await sql`UPDATE firmas SET regla_presupuesto_desde = NULL WHERE id = ${firma}`;
  const s = await pagar();
  assert.deepEqual(await gastado(10), { TSS: 50000n });
  const [a] = await leer((tx) => tx`SELECT a.concepto FROM salidas x JOIN asientos a ON a.id = x.asiento_id WHERE x.id = ${s.id}`);
  assert.match(a.concepto, /^Pago de impuestos o TSS: TSS por pagar/);
});
