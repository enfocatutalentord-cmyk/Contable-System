// Fase 3, entrega 17: cerrar una edición de taller (gastos, fondo, reparto, pago a la socia con retención), deshacerlo y los reportes.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, caja, banco, corriente, personal, t, ins, cie, rep, calc, pendientes, db, taller, edicion;

const en = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${propia}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const fd = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const hoy = "2027-01-15";

before(async () => {
  if (!sql) return;
  const m = await import("../lib/empresas.ts");
  [t, ins, cie, rep, calc, pendientes] = await Promise.all(["talleres", "talleres-inscripciones", "talleres-cierre", "talleres-reportes", "talleres-calculo", "presupuesto-pendientes"]
    .map((x) => import(`../lib/${x}.ts`)));
  const { cuentaBajo } = await import("../lib/empresa-propia.ts");
  const { crearCuentaPersonal } = await import("../lib/personal.ts");
  ({ db } = await import("../lib/db.ts"));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`cie-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => m.crearFirma(tx, { nombre: `Firma cierre ${marca}`, rnc: null, usuarioId: ana }));
  propia = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Empire Cierre SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(async (tx) => {
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    banco = await cuentaBajo(tx, propia, "1101", "Banco de prueba", []);
    corriente = await cuentaBajo(tx, propia, "1102", "Cuenta corriente – Ana", []);
    personal = await crearCuentaPersonal(tx, propia, ana, { nombre: "Personal", banco: "", numero: "", paraQue: "", saldo: 0n, fecha: "2026-12-01" });
    for (const tipo of ["B02", "B11"]) await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, ${tipo}, 1, 100, 1, '2028-12-31')`;
    taller = await t.guardarTaller(tx, propia, null, fd({ nombre: "Finanzas", sesiones: "1", cupo: "10", precio_base: "4,000" }));
    edicion = await t.crearEdicion(tx, propia, taller, fd({ fecha: ["2026-12-05"], cupo: "10", reserva: "1,000" }));
    for (const [nombre, monto] of [["María", "4,000"], ["Pedro", "4,000"], ["Luisa", "1,000"]]) {
      const id = await ins.registrarInteresado(tx, propia, ana, fd({ nombre, edicion }));
      await ins.cobrarTaller(tx, {
        empresaId: propia, usuarioId: ana, inscripcionId: id, edicionId: edicion, precio: "", monto, fecha: "2026-12-01", forma: "efectivo",
        cuentaId: caja, referencia: null, comprobante: "B02", aLaEmpresa: false,
      });
    }
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

const datos = (mas = {}) => ({
  edicionId: edicion, fecha: "2027-01-10", hoy,
  gastos: [
    { concepto: "Material", monto: "300", como: "pagado", nombre: "", cedula: "" },
    { concepto: "Apoyo", monto: "500", como: "pendiente", nombre: "Carlos", cedula: "" },
    { concepto: "Facilitación", monto: "1,000", como: "factura", nombre: "Rosa Díaz", cedula: "00112345678" },
  ],
  motivoDeuda: "Paga en febrero", propiaOrigen: `e:${caja}`, propiaDestino: `p:${personal}`, sociaCuentaId: corriente, fondoDestino: `e:${banco}`,
  socia: { nombre: "Socia Prueba", cedula: "00187654321", ncf: "", origen: `e:${caja}`, formaPago: "02", referencia: "TR-1" },
  ...mas,
});
const intentar = (mas = {}) => en((tx) => cie.cerrarEdicion(tx, propia, ana, datos(mas)));

test("el reparto: fondo sobre la ganancia, 60/40 y retención; sin ganancia no se reparte nada", () => {
  return import("../lib/talleres-calculo.ts").then(({ repartoDeCierre }) => {
    const base = { fondoPct: "5.00", fondoBase: "ganancia", repartoPct: "60.00", retencionPct: "15.00" };
    const r = repartoDeCierre({ cobrado: 1_000_000n, itbis: 0n, gastos: 200_000n, ...base });
    assert.deepEqual([r.ganancia, r.fondo, r.propia, r.socia, r.retencion, r.netoSocia], [800_000n, 40_000n, 456_000n, 304_000n, 45_600n, 258_400n]);
    const p = repartoDeCierre({ cobrado: 100_000n, itbis: 0n, gastos: 200_000n, ...base, fondoBase: "cobrado" });
    assert.deepEqual([p.ganancia, p.fondo, p.propia, p.socia], [-100_000n, 0n, 0n, 0n]);
  });
});

test("no se cierra antes de la última fecha, ni con deudas sin explicar", conBase, async () => {
  await assert.rejects(intentar({ hoy: "2026-12-01", fecha: "2026-12-01" }), /cuando ya pasó su última fecha/);
  await assert.rejects(intentar({ motivoDeuda: "" }), /deben RD\$3,000.00/);
  await assert.rejects(intentar({ socia: { ...datos().socia, cedula: "" } }), /cédula/);
  assert.equal((await en((tx) => cie.cierresDe(tx))).length, 0, "nada queda a medias");
});

test("cerrar crea lo por pagar, la transferencia, el fondo y el pago a la socia con su retención", conBase, async () => {
  const p = await en((tx) => cie.preparacionDeCierre(tx, edicion));
  assert.deepEqual([p.cobrado, p.estudiantes, p.deudores.length], [900_000n, 3, 1]);
  await intentar();
  const [c] = await en((tx) => cie.cierresDe(tx));
  const r = calc.repartoDeCierre({ cobrado: 900_000n, itbis: p.itbis, gastos: 180_000n, fondoPct: "5.00", fondoBase: "ganancia", repartoPct: "60.00", retencionPct: "15.00" });
  const plata = (n) => (Number(n) / 100).toFixed(2);
  assert.deepEqual([c.gastos, c.ganancia, c.fondo, c.parte_propia, c.parte_socia, c.retencion],
    ["1800.00", plata(r.ganancia), plata(r.fondo), plata(r.propia), plata(r.socia), plata(r.retencion)]);
  const [ret] = await en((tx) => tx`SELECT r.monto::text, r.codigo_606, g.pagado::text FROM retenciones_pago r JOIN pagos g ON g.id = r.pago_id WHERE NOT g.anulado`);
  assert.deepEqual([ret.monto, ret.codigo_606, ret.pagado], [plata(r.retencion), 2, plata(r.netoSocia)]);
  const compras = await en((tx) => tx`SELECT c.total::text, c.tipo_comprobante, s.saldo::text FROM compras c JOIN saldos_compra s ON s.compra_id = c.id WHERE NOT c.anulada ORDER BY c.total`);
  assert.deepEqual(compras.map((x) => [x.total, x.tipo_comprobante, x.saldo]), [["1000.00", "B11", "1000.00"], [plata(r.socia), "B11", "0.00"]]);
  const [pend] = await en((tx) => tx`SELECT monto::text, estado FROM gastos_pendientes`);
  assert.deepEqual([pend.monto, pend.estado], ["500.00", "pendiente"]);
  const salidas = await en((tx) => tx`SELECT tipo, monto::text FROM salidas WHERE NOT anulada ORDER BY tipo`);
  assert.deepEqual(salidas.map((s) => [s.tipo, s.monto]), [["ahorro", plata(r.fondo)], ["personal", plata(r.propia)]]);
  const [mov] = await en((tx) => tx`SELECT monto::text FROM movimientos_personales WHERE NOT anulado AND monto > 0`);
  assert.equal(mov.monto, plata(r.propia));
  await assert.rejects(intentar(), /ya está cerrada/);
});

test("los reportes y el resumen salen del cierre", conBase, async () => {
  const f = { tallerId: null, edicionId: null, desde: null, hasta: null };
  for (const r of Object.keys(rep.REPORTES_TALLER)) {
    const tabla = await en((tx) => rep.tablaDeTaller(tx, r, f, hoy));
    for (const fila of tabla.filas) assert.equal(fila.length, tabla.columnas.length, r);
  }
  const cobrar = await en((tx) => rep.tablaDeTaller(tx, "cobrar", f, hoy));
  assert.deepEqual(cobrar.totales.slice(-1), ["3000.00"]);
  const [c] = await en((tx) => cie.cierresDe(tx));
  const res = await en((tx) => rep.resumenDeTalleres(tx, hoy));
  assert.equal(res.deben, 300_000n);
  assert.equal((Number(res.fondo) / 100).toFixed(2), c.fondo);
});

test("deshacer anula todo y se puede volver a cerrar; con algo ya pagado no cambia nada", conBase, async () => {
  const [c] = await en((tx) => cie.cierresDe(tx));
  await en((tx) => cie.deshacerCierre(tx, propia, ana, c.id));
  const [n] = await en((tx) => tx`
    SELECT (SELECT count(*) FROM compras WHERE NOT anulada)::int AS compras, (SELECT count(*) FROM pagos WHERE NOT anulado)::int AS pagos,
           (SELECT count(*) FROM salidas WHERE NOT anulada)::int AS salidas, (SELECT count(*) FROM gastos_pendientes WHERE estado = 'pendiente')::int AS pendientes`);
  assert.deepEqual([n.compras, n.pagos, n.salidas, n.pendientes], [0, 0, 0, 0]);
  await intentar();
  const [g] = await en((tx) => tx`SELECT id FROM gastos_pendientes WHERE estado = 'pendiente'`);
  await en((tx) => pendientes.marcarPagado(tx, propia, ana, g.id, { origenId: caja, fecha: "2027-01-11" }));
  const [otro] = await en((tx) => cie.cierresDe(tx));
  await assert.rejects(en((tx) => cie.deshacerCierre(tx, propia, ana, otro.id)), /ya se pagó/);
  assert.equal((await en((tx) => cie.cierresDe(tx))).length, 1);
  const [p] = await en((tx) => tx`SELECT count(*)::int AS n FROM pagos WHERE NOT anulado`);
  assert.equal(p.n, 1, "el pago a la socia sigue en pie");
});
