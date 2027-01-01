// Fase 3, entrega 15: interesados, reservas y abonos de un taller, cada uno con su factura, su cobro y su asiento.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, caja, t, ins, ventas, db, taller, edicion;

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

before(async () => {
  if (!sql) return;
  const m = await import("../lib/empresas.ts");
  [t, ins, ventas] = await Promise.all([import("../lib/talleres.ts"), import("../lib/talleres-inscripciones.ts"), import("../lib/ventas.ts")]);
  ({ db } = await import("../lib/db.ts"));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ins-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => m.crearFirma(tx, { nombre: `Firma ins ${marca}`, rnc: null, usuarioId: ana }));
  propia = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Empire Ins SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(async (tx) => {
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
    taller = await t.guardarTaller(tx, propia, null, fd({ nombre: "Finanzas", sesiones: "1", cupo: "1", precio_base: "4,000" }));
    edicion = await t.crearEdicion(tx, propia, taller, fd({ fecha: ["2027-02-06"], cupo: "1", reserva: "1,000" }));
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

const hoy = "2027-01-15";
const abono = (inscripcionId, monto, mas = {}) => en((tx) => ins.cobrarTaller(tx, {
  empresaId: propia, usuarioId: ana, inscripcionId, edicionId: edicion, precio: "", monto, fecha: hoy, forma: "efectivo", cuentaId: caja,
  referencia: null, comprobante: "B02", aLaEmpresa: false, ...mas,
}));
const uno = async (id) => (await en((tx) => ins.inscripcionesDe(tx, { id })))[0];
const saldoCaja = () => en(async (tx) => (await tx`
  SELECT COALESCE(sum(l.debe - l.haber), 0)::text AS n FROM lineas_asiento l JOIN asientos a ON a.id = l.asiento_id WHERE a.estado = 'contabilizado' AND l.cuenta_id = ${caja}`)[0].n);

let maria, pedro;

test("un interesado se anota una sola vez y pasa a contactado", conBase, async () => {
  maria = await en((tx) => ins.registrarInteresado(tx, propia, ana, fd({ nombre: "María Pérez", telefono: "809-555-0101", taller })));
  await assert.rejects(en((tx) => ins.registrarInteresado(tx, propia, ana, fd({ nombre: "María Pérez", telefono: "8095550101", taller }))), /ya está en la lista/);
  await assert.rejects(en((tx) => ins.registrarInteresado(tx, propia, ana, fd({ nombre: "Sin taller" }))), /Elige el taller/);
  assert.equal((await uno(maria)).estado, "nuevo");
  await en((tx) => ins.marcarContactado(tx, maria));
  assert.equal((await uno(maria)).estado, "contactado");
});

test("la reserva ocupa el cupo y sale con factura, cobro y asiento por lo pagado", conBase, async () => {
  await assert.rejects(abono(maria, "500"), /reserva de este taller es de RD\$1,000.00/);
  const r = await abono(maria, "1,500");
  assert.equal(r.saldo, "2500.00");
  const i = await uno(maria);
  assert.deepEqual([i.estado, i.precio, i.pagado, i.facturas], ["reservo", "4000.00", "1500.00", 1]);
  const [f] = await en((tx) => tx`SELECT total::text, itbis::text, subtotal::text, tipo_ncf, estado FROM facturas WHERE ncf = ${r.ncf}`);
  assert.deepEqual([f.total, f.subtotal, f.itbis, f.tipo_ncf, f.estado], ["1500.00", "1271.19", "228.81", "B02", "emitida"]);
  assert.equal(await saldoCaja(), "1500.00");
  const [c] = await en((tx) => tx`SELECT codigo, nombre FROM cuentas WHERE nombre = 'Ingresos – Talleres'`);
  assert.ok(c, "los talleres tienen su cuenta de ingreso");
});

test("con el cupo lleno no entra otro; no se pasa del precio; al completar queda inscrito", conBase, async () => {
  pedro = await en((tx) => ins.registrarInteresado(tx, propia, ana, fd({ nombre: "Pedro Gómez", edicion })));
  await assert.rejects(abono(pedro, "4000"), /cupo lleno/);
  await assert.rejects(abono(maria, "3000"), /no puede pasar/);
  await abono(maria, "2500");
  assert.deepEqual([(await uno(maria)).estado, await saldoCaja()], ["inscrito", "4000.00"]);
  await assert.rejects(en((tx) => ins.marcarNoInteresado(tx, maria, "Se fue")), /Ya tiene pagos/);
  await assert.rejects(en((tx) => t.eliminarEdicion(tx, edicion)), /programada|personas anotadas/);
});

test("anular el recibo devuelve el saldo y el estado", conBase, async () => {
  const pagos = await en((tx) => ins.pagosDe(tx, { inscripcionId: maria }));
  assert.equal(pagos.length, 2);
  await en((tx) => ventas.anularCobro(tx, { empresaId: propia, usuarioId: ana, numero: pagos[1].recibo, motivo: "Error" }));
  const i = await uno(maria);
  assert.deepEqual([i.estado, i.pagado], ["reservo", "1500.00"]);
});

test("estudiantes y empresas salen de lo pagado", conBase, async () => {
  const todas = await en((tx) => ins.inscripcionesDe(tx));
  assert.deepEqual(ins.estudiantesDe(todas).map((e) => [e.nombre, e.talleres]), [["María Pérez", ["Finanzas"]]]);
  assert.equal(ins.empresasDe(todas).length, 0);
});
