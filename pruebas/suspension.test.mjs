// Reconstrucción, entrega 3b: a la tercera factura de iguala vencida el cliente queda suspendido, se prepara el cargo de activación, no se
// le factura ni se le abren trabajos, y la suspensión se quita al pagar todo o por autorización. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { listaDeCobros } from "../lib/cobranza.ts";
import { conEmpresa, db, permitirSuspendido } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { generarDelDia } from "../lib/generar-igualas.ts";
import { prepararIgualas, revisarYEmitir } from "../lib/igualas-db.ts";
import {
  avisosDeSuspension, crearCargoDeActivacion, empresasSuspendidas, levantarSuspension, listarSuspensiones, revisarSuspensiones,
} from "../lib/suspensiones.ts";
import { anularCobro, emitir, registrarCobro, saldoFactura } from "../lib/ventas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, banco, moroso, otro;
const empresas = [];

async function clienteConIguala(nombre) {
  const empresa = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre })) });
  empresas.push(empresa);
  const cliente = await conEmpresa(propia, async (tx) => {
    const [{ id }] = await tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${empresa}`;
    const [{ id: servicio }] = await tx`SELECT id FROM servicios WHERE nombre = 'Registros contables'`;
    await tx`INSERT INTO acuerdos_cliente (empresa_id, cliente_id, tipo, servicio_id, monto, inicio, dia_facturacion)
             VALUES (${propia}, ${id}, 'normal', ${servicio}, 10000, '2026-12-01', 25)`;
    return id;
  });
  return { empresa, cliente };
}

// Prepara y emite las igualas de un mes (vencen el 5 del mes siguiente).
const facturar = (periodo, hoy) => conEmpresa(propia, async (tx) => {
  const r = await prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo, hoy, soloHastaHoy: true });
  for (const f of await tx`SELECT id FROM facturas WHERE periodo = ${periodo} AND estado = 'borrador'`) {
    await revisarYEmitir(tx, { empresaId: propia, usuarioId: ana, facturaId: f.id });
  }
  return r;
});

const revisar = (hoy) => conEmpresa(propia, (tx) => revisarSuspensiones(tx, { empresaId: propia, usuarioId: ana, hoy }));
const abiertas = () => conEmpresa(propia, (tx) => listarSuspensiones(tx, { abiertas: true }));

const pagar = (clienteId, facturaIds, fecha) => conEmpresa(propia, async (tx) => {
  const aplicaciones = [];
  for (const id of facturaIds) aplicaciones.push({ facturaId: id, monto: await saldoFactura(tx, id) });
  return registrarCobro(tx, {
    empresaId: propia, usuarioId: ana, clienteId, fecha, moneda: "DOP", tasa: 10000n, cuentaDestinoId: banco, formaPago: "transferencia",
    referencia: null, notas: null, recibido: aplicaciones.reduce((s, a) => s + a.monto, 0n), retenciones: [], aplicaciones,
  });
});
const pendientes = (clienteId) => conEmpresa(propia, async (tx) => (await tx`
  SELECT f.id FROM facturas f JOIN saldos_factura s ON s.factura_id = f.id WHERE f.cliente_id = ${clienteId} AND NOT f.anulada AND s.saldo > 0
   ORDER BY f.vence`).map((f) => f.id));

const pedirTrabajo = (empresa, autorizado = false) => conEmpresa(empresa, async (tx) => {
  if (autorizado) await permitirSuspendido(tx);
  await tx`INSERT INTO solicitudes (empresa_id, origen, descripcion, creado_por) VALUES (${empresa}, 'llamada', 'Certificación', ${ana})`;
});

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-susp-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma suspension ${marca}`, rnc: null, usuarioId: ana }));
  await sql`UPDATE firmas SET fecha_arranque = '2026-12-01' WHERE id = ${firma}`;
  propia = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre: "Empire Suspension SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await conEmpresa(propia, async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Registros contables', 0, ${itbis})`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
    [{ id: banco }] = await tx`SELECT id FROM cuentas WHERE codigo LIKE '1101%' AND de_detalle ORDER BY codigo LIMIT 1`;
  });
  moroso = await clienteConIguala(`Moroso ${marca}`);
  otro = await clienteConIguala(`Otro ${marca}`);
  await facturar("202612", "2026-12-30");
  await facturar("202701", "2027-01-30");
  await facturar("202702", "2027-02-28");
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE id = ${propia}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("se suspende al vencer la tercera factura de iguala, no antes, y con su cargo de activación", conBase, async () => {
  assert.deepEqual((await revisar("2027-03-05")).suspendidos, [], "el día 5 la tercera todavía no está vencida");
  const r = await revisar("2027-03-06");
  assert.equal(r.suspendidos.length, 2);
  assert.deepEqual(r.errores, []);
  assert.deepEqual((await revisar("2027-03-06")).suspendidos, [], "no se repite");

  const s = (await abiertas()).find((x) => x.cliente_id === moroso.cliente);
  assert.match(s.detalle, /3 facturas de iguala vencidas por RD\$35,400\.00/);
  assert.equal(s.cargo_estado, "borrador");
  assert.equal(s.cargo_total, "1180.00", "10 % de la iguala de 10,000 más ITBIS");
  await assert.rejects(conEmpresa(propia, (tx) => crearCargoDeActivacion(tx, { empresaId: propia, usuarioId: ana, suspensionId: s.id, hoy: "2027-03-06" })), /ya está hecho/);

  assert.ok((await empresasSuspendidas(firma)).has(moroso.empresa));
  const [fila] = await conEmpresa(propia, (tx) => listaDeCobros(tx, "2027-03-06", moroso.cliente));
  assert.equal(fila.situacion, "suspendido");
  assert.equal((await conEmpresa(propia, avisosDeSuspension)).length, 2);
});

test("al suspendido no se le prepara iguala ni se le abren trabajos, salvo que lo autoricen", conBase, async () => {
  const r = await conEmpresa(propia, (tx) => prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo: "202703", hoy: "2027-03-30", soloHastaHoy: true }));
  assert.equal(r.creadas, 0);
  assert.equal(r.suspendidos.length, 2);

  await assert.rejects(pedirTrabajo(moroso.empresa), /suspendido por falta de pago/);
  await assert.rejects(conEmpresa(moroso.empresa, (tx) => tx`
    INSERT INTO tramites (empresa_id, institucion, tipo, fecha, plazo, creado_por) VALUES (${moroso.empresa}, 'dgii', 'Certificación', '2027-03-10', '2027-04-09', ${ana})`), /suspendido/);
  await pedirTrabajo(moroso.empresa, true);
});

test("se quita sola al pagar todo, incluido el cargo, y vuelve si se anula el pago", conBase, async () => {
  await pagar(moroso.cliente, await pendientes(moroso.cliente), "2027-03-10");
  assert.equal((await abiertas()).length, 2, "falta el cargo de activación");

  const s = (await abiertas()).find((x) => x.cliente_id === moroso.cliente);
  await conEmpresa(propia, (tx) => emitir(tx, { empresaId: propia, usuarioId: ana, facturaId: s.cargo_id }));
  const numero = await pagar(moroso.cliente, [s.cargo_id], "2027-03-11");
  let historia = await conEmpresa(propia, (tx) => listarSuspensiones(tx, { clienteId: moroso.cliente }));
  assert.equal(historia[0].como, "pago");
  assert.ok(!(await empresasSuspendidas(firma)).has(moroso.empresa));
  await pedirTrabajo(moroso.empresa);

  await conEmpresa(propia, (tx) => anularCobro(tx, { empresaId: propia, usuarioId: ana, numero, motivo: "se registró mal" }));
  historia = await conEmpresa(propia, (tx) => listarSuspensiones(tx, { clienteId: moroso.cliente }));
  assert.equal(historia.length, 1);
  assert.equal(historia[0].levantada, null, "vuelve a estar suspendido con el mismo cargo");
  await pagar(moroso.cliente, [s.cargo_id], "2027-03-12");
  assert.equal((await abiertas()).length, 1);
  assert.deepEqual((await revisar("2027-03-13")).suspendidos, []);
});

test("la autorización la quita con motivo y solo se repite cuando vence otra iguala", conBase, async () => {
  const [s] = await abiertas();
  assert.equal(s.cliente_id, otro.cliente);
  const levantar = (motivo) => conEmpresa(propia, (tx) => levantarSuspension(tx, { usuarioId: ana, suspensionId: s.id, motivo, hoy: "2027-03-15" }));
  await assert.rejects(levantar("ok"), /Escribe por qué/);
  await levantar("Firmó un acuerdo de pago");
  await assert.rejects(levantar("otra vez más"), /ya no está abierta/);
  assert.deepEqual((await revisar("2027-03-16")).suspendidos, []);

  // Ya reactivado, la iguala de marzo se prepara en el recorrido diario y, al vencer sin pagar, se vuelve a suspender.
  await generarDelDia(propia, ana, "2027-03-30", true);
  await conEmpresa(propia, async (tx) => {
    const [f] = await tx`SELECT id FROM facturas WHERE periodo = '202703' AND estado = 'borrador' AND cliente_id = ${otro.cliente}`;
    await revisarYEmitir(tx, { empresaId: propia, usuarioId: ana, facturaId: f.id });
  });
  assert.deepEqual((await revisar("2027-04-05")).suspendidos, []);
  assert.equal((await revisar("2027-04-06")).suspendidos.length, 1);
  const historia = await conEmpresa(propia, (tx) => listarSuspensiones(tx, { clienteId: otro.cliente }));
  assert.equal(historia.length, 2);
});
