// Reconstrucción, entrega 2b: lista de cobros, notas de cobro con fecha de seguimiento e historial de pago. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { anotarCobro, estadoPromesa, historialDePago, leerNota, listaDeCobros, promedioDias, seguimientos, sigueAbierto } from "../lib/cobranza.ts";
import { crearClienteCompleto, leerClienteCompleto } from "../lib/cliente-nuevo.ts";
import { conEmpresa, db } from "../lib/db.ts";
import { revisarEliminacion } from "../lib/eliminar-cliente.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { prepararIgualas } from "../lib/igualas-db.ts";
import { armarMenus } from "../lib/menu.ts";
import { aCentavos } from "../lib/montos.ts";
import { emitir, registrarCobro, tasaDeTexto } from "../lib/ventas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };

test("la nota pide texto; la fecha no puede haber pasado y una promesa necesita su día", () => {
  assert.deepEqual(leerNota(fd({ nota: "  Deposita el viernes ", seguimiento: "2026-12-11", promesa: "1" }), "2026-12-07"),
    { nota: "Deposita el viernes", seguimiento: "2026-12-11", promesa: true });
  assert.deepEqual(leerNota(fd({ nota: "No contesta" }), "2026-12-07"), { nota: "No contesta", seguimiento: null, promesa: false });
  assert.match(leerNota(fd({ nota: " " }), "2026-12-07"), /lo que dijo/);
  assert.match(leerNota(fd({ nota: "x", seguimiento: "2026-12-06" }), "2026-12-07"), /ya pasó/);
  assert.match(leerNota(fd({ nota: "x", promesa: "1" }), "2026-12-07"), /fecha en que dijo/);
});

test("una promesa se cumple con un pago hasta ese día; cambiada antes no cuenta como incumplida", () => {
  const p = { fecha: "2026-12-01", seguimiento: "2026-12-04", creado: new Date("2026-12-01T14:00:00Z") };
  const pago = (fecha, registrado) => ({ fecha, registrado: new Date(registrado) });
  assert.equal(estadoPromesa(p, [pago("2026-12-04", "2026-12-05T12:00:00Z")], [], "2026-12-07"), "cumplida", "se registró después, con fecha del día prometido");
  assert.equal(estadoPromesa(p, [pago("2026-12-05", "2026-12-05T12:00:00Z")], [], "2026-12-07"), "incumplida", "pagó tarde");
  assert.equal(estadoPromesa(p, [pago("2026-12-01", "2026-12-01T09:00:00Z")], [], "2026-12-07"), "incumplida", "un pago registrado antes de la promesa no la cumple");
  assert.equal(estadoPromesa(p, [], [{ fecha: "2026-12-03" }], "2026-12-07"), "cambiada");
  assert.equal(estadoPromesa(p, [], [{ fecha: "2026-12-04" }], "2026-12-07"), "incumplida", "anotar el mismo día no la borra");
  assert.equal(estadoPromesa(p, [], [], "2026-12-04"), "vigente");
});

test("el seguimiento deja de estar pendiente al anotar otra cosa o al pagar todo; el promedio cuenta desde la factura", () => {
  const n = { seguimiento: "2026-12-11", hecha: false, creado: new Date("2026-12-07T12:00:00Z") };
  const despues = [{ registrado: new Date("2026-12-08T12:00:00Z") }];
  assert.equal(sigueAbierto(n, 100n, despues), true, "pagó una parte: se le sigue");
  assert.equal(sigueAbierto(n, 0n, despues), false);
  assert.equal(sigueAbierto(n, 0n, []), true, "sin deuda y sin pagos: el recordatorio se queda");
  assert.equal(sigueAbierto({ ...n, hecha: true }, 100n, []), false);
  assert.equal(sigueAbierto({ ...n, seguimiento: null }, 100n, []), false);
  assert.equal(promedioDias([{ fecha: "2026-11-30", pagada: "2026-12-05" }, { fecha: "2026-11-30", pagada: "2026-12-10" }]), 8);
  assert.equal(promedioDias([]), null);
});

test("«Por cobrar» está en Facturación y la cuida Cuentas por cobrar", () => {
  const menu = (pestanasPropia) => armarMenus({ firmaId: "f", empresaId: null, admin: false, crearClientes: false, sinNegocio: false, auditoria: false,
    propias: [{ id: "emp", nombre: "Empire", empire: true }], pestanas: null, pestanasPropia });
  const de = (p) => menu(p).find((s) => s.clave === "facturacion")?.grupos.flatMap((g) => g.enlaces).find((x) => x.nombre === "Por cobrar");
  // Con los pagos a la vista, se llega por «Abonos y pagos › Por cobrar» (rediseño, entrega 10); quien no los ve entra directo.
  assert.equal(de(null), undefined);
  assert.equal(de(["", "/cxc"]).href, "/e/emp/cxc/lista");
  assert.equal(de(["", "/cobros"]), undefined);
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, banco, cliente, empresaCliente, facturas;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-cobranza-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma cobranza ${marca}`, rnc: null, usuarioId: ana }));
  propia = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre: "Empire Cobranza SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  let servicio;
  await conEmpresa(propia, async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Registros contables', 0, ${itbis}) RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence, activa) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31', true)`;
    [{ id: banco }] = await tx`SELECT id FROM cuentas WHERE de_detalle AND tipo = 'activo' AND codigo LIKE '1101%' ORDER BY codigo LIMIT 1`;
  });
  // Un cliente fijo con iguala de 1,000 (1,180 con ITBIS) y dos meses facturados.
  const datos = leerClienteCompleto(fd({ cli_nombre: "Cliente Moroso SRL", llegada_tipo: "iguala", llegada_como: "web",
    cond_monto: "1,000", cond_servicio: servicio, cond_inicio: "2026-10-01" }), true, "2026-10-01");
  empresaCliente = await crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: propia, ...datos });
  [{ id: cliente }] = await conEmpresa(propia, (tx) => tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${empresaCliente}`);
  for (const [periodo, hoy] of [["202610", "2026-10-30"], ["202611", "2026-11-30"]]) {
    await conEmpresa(propia, (tx) => prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo, hoy, soloHastaHoy: false }));
  }
  const borradores = await conEmpresa(propia, (tx) => tx`SELECT id FROM facturas WHERE cliente_id = ${cliente} ORDER BY periodo`);
  // Las recurrentes guardan en «periodo» una fecha, no el mes: la de noviembre queda así para comprobar que se lee bien.
  await conEmpresa(propia, (tx) => tx`UPDATE facturas SET periodo = '2026-11-30' WHERE id = ${borradores[1].id}`);
  for (const b of borradores) await conEmpresa(propia, (tx) => emitir(tx, { empresaId: propia, usuarioId: ana, facturaId: b.id }));
  facturas = borradores.map((b) => b.id);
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

const lista = (hoy) => conEmpresa(propia, (tx) => listaDeCobros(tx, hoy));
const fila = async (hoy) => (await lista(hoy)).find((f) => f.clienteId === cliente);
const anotar = (hoy, nota, seguimiento = null, promesa = false) =>
  conEmpresa(propia, (tx) => anotarCobro(tx, { empresaId: propia, usuarioId: ana, clienteId: cliente, hoy, nota, seguimiento, promesa }));
const pagar = (facturaId, fecha, monto) => conEmpresa(propia, (tx) => registrarCobro(tx, {
  empresaId: propia, usuarioId: ana, clienteId: cliente, fecha, moneda: "DOP", tasa: tasaDeTexto("1"), cuentaDestinoId: banco, formaPago: "transferencia", recibido: aCentavos(monto),
  referencia: null, notas: null, aplicaciones: [{ facturaId, monto: aCentavos(monto) }], retenciones: [],
}));

// Las fechas de las notas son relativas a hoy porque la promesa se compara con el momento en que se registra cada pago.
const hoy = new Date().toISOString().slice(0, 10);
const en = (n) => new Date(Date.parse(`${hoy}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

test("la lista muestra lo que debe, de qué meses y su situación", conBase, async () => {
  const f = await fila("2026-12-07");
  assert.deepEqual([f.situacion, f.saldo, f.pagado, f.ultimaNota, f.paraHoy], ["pendiente", 236000n, 0n, null, false]);
  assert.deepEqual(f.meses, [{ periodo: "202610", saldo: 118000n }, { periodo: "202611", saldo: 118000n }]);
  assert.equal(f.diasAtraso, 32, "la de octubre vencía el 5 de noviembre");
});

test("la nota con promesa lo deja «con promesa»; llegado el día sale para hoy; otra nota cierra la anterior", conBase, async () => {
  await anotar("2026-12-07", "Deposita el viernes", "2026-12-11", true);
  assert.deepEqual([(await fila("2026-12-07")).situacion, (await fila("2026-12-07")).paraHoy], ["promesa", false]);
  assert.deepEqual([(await fila("2026-12-11")).situacion, (await fila("2026-12-11")).paraHoy], ["promesa", true]);
  assert.deepEqual([(await fila("2026-12-12")).situacion, (await fila("2026-12-12")).paraHoy], ["pendiente", true], "pasó el día: pendiente y por llamar");
  await anotar("2026-12-12", "Ahora dice que el 18", "2026-12-18", false);
  const f = await fila("2026-12-13");
  assert.deepEqual([f.situacion, f.seguimiento.seguimiento, f.ultimaNota.nota], ["pendiente", "2026-12-18", "Ahora dice que el 18"]);
  const segs = await conEmpresa(propia, (tx) => seguimientos(tx, "2026-12-18", "2026-12-01", "2026-12-31"));
  assert.deepEqual(segs.map((s) => [s.fecha, s.abierto, s.cliente]), [["2026-12-11", false, "Cliente Moroso SRL"], ["2026-12-18", true, "Cliente Moroso SRL"]]);
  const atrasados = await conEmpresa(propia, (tx) => seguimientos(tx, "2027-01-10", "2027-01-10", "2027-01-10"));
  assert.deepEqual(atrasados.map((s) => s.fecha), ["2026-12-18"], "un pendiente viejo no se pierde");
});

test("al pagar: historial con días que tarda, veces cobrada y promesas cumplidas e incumplidas", conBase, async () => {
  await sql`DELETE FROM notas_cobro WHERE cliente_id = ${cliente}`;
  await anotar(hoy, "Paga hoy", hoy, true);
  await pagar(facturas[0], hoy, "1180");
  const h1 = await conEmpresa(propia, (tx) => historialDePago(tx, cliente, en(1)));
  assert.deepEqual(h1.promesas, { cumplidas: 1, incumplidas: 0, vigentes: 0 });
  await anotar(hoy, "El resto mañana", en(1), true);
  const h = await conEmpresa(propia, (tx) => historialDePago(tx, cliente, en(3)));
  assert.deepEqual(h.promesas, { cumplidas: 1, incumplidas: 1, vigentes: 0 });
  const octubre = h.facturas.find((x) => x.id === facturas[0]);
  assert.deepEqual([octubre.pagada, octubre.saldo, octubre.total], [hoy, 0n, 118000n]);
  assert.equal(h.promedio, octubre.dias);
  assert.equal(h.facturas.find((x) => x.id === facturas[1]).pagada, null);
  assert.deepEqual(h.movimientos.map((m) => m.tipo).sort(), ["nota", "nota", "pago"]);
  const f = await fila(en(3));
  assert.deepEqual([f.saldo, f.pagado, f.situacion, f.ultimoPago], [118000n, 118000n, "pendiente", hoy]);
});

test("pagado todo queda al día y el seguimiento viejo deja de avisar", conBase, async () => {
  await anotar(hoy, "Pasa a pagar el resto", en(5), false);
  await pagar(facturas[1], hoy, "1180");
  const f = await fila(en(6));
  assert.deepEqual([f.situacion, f.saldo, f.seguimiento, f.paraHoy], ["al_dia", 0n, null, false]);
  assert.equal((await conEmpresa(propia, (tx) => seguimientos(tx, en(6), en(6), en(6)))).length, 0);
});

test("las notas no se editan ni se borran, no las ve otra empresa y un cliente con notas no se elimina", conBase, async () => {
  await assert.rejects(conEmpresa(propia, (tx) => tx`UPDATE notas_cobro SET nota = 'otra'`), /permission denied|permiso/i);
  await assert.rejects(conEmpresa(propia, (tx) => tx`DELETE FROM notas_cobro`), /permission denied|permiso/i);
  assert.equal((await conEmpresa(empresaCliente, (tx) => tx`SELECT 1 FROM notas_cobro`)).length, 0);
  await assert.rejects(conEmpresa(empresaCliente, (tx) => anotarCobro(tx, { empresaId: empresaCliente, usuarioId: ana, clienteId: cliente, hoy, nota: "x", seguimiento: null, promesa: false })), /no está en la facturación/);
  const { motivos } = await revisarEliminacion(firma, empresaCliente);
  assert.ok(motivos.some((m) => /nota(s)? de cobro/.test(m)), motivos.join(", "));
});
