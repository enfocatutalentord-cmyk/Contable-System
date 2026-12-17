// Reconstrucción, entrega 3c: el precio del catálogo no se cambia al facturar; el descuento va aparte, solo lo autoriza la dueña y mientras
// tanto la factura no se emite. También el estado «abonada» y el filtro por servicio. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { conEmpresa, db } from "../lib/db.ts";
import { autorizarDescuento, avisosDeDescuentos, descuentosPorAutorizar, leerDescuento, precioDeCatalogo, ajustarPrecios } from "../lib/descuentos.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { estadoFactura, leerFiltrosDocumentos, ESTADOS_FACTURA, listarFacturas } from "../lib/listas.ts";
import { emitir, guardarBorradorFactura, rechazarDescuento, registrarCobro } from "../lib/ventas.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.append(k, v); return f; };

test("el descuento se escribe como monto o como porcentaje y no pasa del importe", () => {
  const importe = 100000n; // RD$1,000.00
  assert.equal(leerDescuento("", importe), 0n);
  assert.equal(leerDescuento("150", importe), 15000n);
  assert.equal(leerDescuento(" 10 % ", importe), 10000n);
  assert.equal(leerDescuento("12.5%", importe), 12500n);
  assert.equal(leerDescuento("100%", importe), importe);
  assert.equal(leerDescuento("101%", importe), null);
  assert.equal(leerDescuento("1000.01", importe), null);
  assert.equal(leerDescuento("-5", importe), null);
  assert.equal(leerDescuento("mucho", importe), null);
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
const hoy = "2026-12-07";
let duena, secretaria, firma, propia, cliente, itbis, caja, conPrecio, sinPrecio;

before(async () => {
  if (!sql) return;
  [{ id: duena }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`duena-desc-${marca}@x.do`}, 'Dueña', 'x') RETURNING id`;
  [{ id: secretaria }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`sec-desc-${marca}@x.do`}, 'Secretaria', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma descuentos ${marca}`, rnc: null, usuarioId: duena }));
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador, sin_negocio) VALUES (${firma}, ${secretaria}, true, true)`;
  propia = await crearEmpresa({ firmaId: firma, usuarioId: duena, ficha: leerFicha(fd({ nombre: "Empire Descuentos SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await conEmpresa(propia, async (tx) => {
    [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    [{ id: conPrecio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Acta de asamblea', 1000, ${itbis}) RETURNING id`;
    [{ id: sinPrecio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Trabajo especial', 0, ${itbis}) RETURNING id`;
    [{ id: cliente }] = await tx`INSERT INTO clientes (empresa_id, nombre) VALUES (${propia}, 'Cliente de prueba') RETURNING id`;
    await tx`INSERT INTO secuencias_ncf (empresa_id, tipo, desde, hasta, siguiente, vence) VALUES (${propia}, 'B02', 1, 100, 1, '2028-12-31')`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id IN (${duena}, ${secretaria})`;
  } finally {
    await sql.end();
    await db().end();
  }
});

const linea = (extra = {}) => ({ servicioId: conPrecio, descripcion: "Acta de asamblea", cantidad: 10000n, precio: 100000n, impuestoIds: [itbis], ...extra });
const guardar = (lineas, extra = {}) => conEmpresa(propia, (tx) => guardarBorradorFactura(tx, {
  facturaId: null, empresaId: propia, usuarioId: secretaria, clienteId: cliente, tipo: "B02", fecha: hoy, vence: "2026-12-22", moneda: "DOP", tasa: 10000n,
  notas: null, lineas, ...extra,
}));
const ver = async (id) => (await conEmpresa(propia, (tx) => tx`
  SELECT f.estado, f.descuento_estado, f.subtotal::numeric(18,2)::text AS subtotal, f.total::numeric(18,2)::text AS total,
         (SELECT sum(l.descuento) FROM lineas_factura l WHERE l.factura_id = f.id)::numeric(18,2)::text AS descuento
    FROM facturas f WHERE f.id = ${id}`))[0];
const emite = (id) => conEmpresa(propia, (tx) => emitir(tx, { empresaId: propia, usuarioId: duena, facturaId: id }));
const revisar = (lineas, extra = {}) => conEmpresa(propia, (tx) => ajustarPrecios(tx, { clienteId: cliente, moneda: "DOP", hoy, autoriza: false, facturaId: null, lineas: lineas.map((l) => ({ cantidad: 10000n, ...l })), ...extra }));

test("el precio es el del catálogo para todos; sin precio en el catálogo se escribe; una línea libre solo la pone quien autoriza", conBase, async () => {
  assert.equal(await conEmpresa(propia, (tx) => precioDeCatalogo(tx, { servicioId: conPrecio, clienteId: cliente, hoy })), 100000n);
  await revisar([{ servicioId: conPrecio, precio: 100000n }, { servicioId: sinPrecio, precio: 777n }]);
  // Más bajo que la lista: queda el precio de lista y la diferencia pasa a descuento (lo autoriza la dueña).
  const baja = await revisar([{ servicioId: conPrecio, precio: 90000n }]);
  assert.equal(baja.rebaja, true);
  assert.deepEqual([baja.lineas[0].precio, baja.lineas[0].descuento], [100000n, 10000n]);
  assert.equal((await revisar([{ servicioId: conPrecio, precio: 90000n, cantidad: 20000n }])).lineas[0].descuento, 20000n);
  // Más alto: pasa tal cual y avisa que hace falta el motivo.
  const alta = await revisar([{ servicioId: conPrecio, precio: 120000n }]);
  assert.deepEqual([alta.aumento, alta.lineas[0].precio], [true, 120000n]);
  assert.equal((await revisar([{ servicioId: conPrecio, precio: 100000n }])).aumento, false);
  await assert.rejects(revisar([{ servicioId: null, precio: 500n }]), /elige el servicio del catálogo/);
  await revisar([{ servicioId: null, precio: 500n }], { autoriza: true });
  await assert.rejects(revisar([{ servicioId: conPrecio, precio: 100000n }], { moneda: "USD" }), /en dólares/);
  // Un precio acordado que ya venía en el borrador se respeta.
  const acordado = await guardar([linea({ precio: 80000n })]);
  await revisar([{ servicioId: conPrecio, precio: 80000n }], { facturaId: acordado });
  assert.equal((await revisar([{ servicioId: conPrecio, precio: 70000n }], { facturaId: acordado })).lineas[0].descuento, 30000n);
});

test("el descuento se pide con motivo, el ITBIS sale sobre lo rebajado y sin autorizar no se emite", conBase, async () => {
  await assert.rejects(guardar([linea({ descuento: 10000n })]), /por qué se pide/);
  await assert.rejects(guardar([linea({ descuento: 100001n })], { motivoDescuento: "x" }), /no puede pasar del importe/);
  const id = await guardar([linea({ descuento: 10000n })], { motivoDescuento: "Cliente de años" });
  assert.deepEqual(await ver(id), { estado: "borrador", descuento_estado: "pedido", subtotal: "900.00", total: "1062.00", descuento: "100.00" });
  await assert.rejects(emite(id), /todavía no está autorizado/);

  const pendientes = await conEmpresa(propia, (tx) => descuentosPorAutorizar(tx));
  assert.deepEqual(pendientes.map((p) => [p.id, Number(p.descuento), p.motivo, p.pedido_por]), [[id, 100, "Cliente de años", "Secretaria"]]);
  const avisos = (usuarioId) => conEmpresa(propia, (tx) => avisosDeDescuentos(tx, { firmaId: firma, usuarioId, base: `/e/${propia}` }));
  assert.match((await avisos(duena))[0].texto, /RD\$100\.00 esperando tu autorización: Cliente de prueba/);
  assert.equal((await avisos(secretaria)).length, 0, "con «sin negocio» no autoriza");

  await conEmpresa(propia, (tx) => autorizarDescuento(tx, { usuarioId: duena, facturaId: id }));
  await assert.rejects(conEmpresa(propia, (tx) => autorizarDescuento(tx, { usuarioId: duena, facturaId: id })), /no tiene un descuento esperando/);
  // Guardar sin cambiar lo autorizado no lo vuelve a pedir; cambiar la cantidad, sí.
  await guardar([linea({ descuento: 10000n })], { facturaId: id, notas: "Con una nota" });
  assert.equal((await ver(id)).descuento_estado, "autorizado");
  await guardar([linea({ descuento: 10000n, cantidad: 20000n })], { facturaId: id, motivoDescuento: "Dos actas" });
  assert.equal((await ver(id)).descuento_estado, "pedido");
  await conEmpresa(propia, (tx) => autorizarDescuento(tx, { usuarioId: duena, facturaId: id }));
  assert.match((await emite(id)).ncf, /^B02/);
});

test("rechazado, la factura vuelve al precio completo y ya se puede emitir; quien autoriza no tiene que pedirlo", conBase, async () => {
  const id = await guardar([linea({ descuento: 25000n })], { motivoDescuento: "Pidió rebaja" });
  await conEmpresa(propia, (tx) => rechazarDescuento(tx, { empresaId: propia, usuarioId: duena, facturaId: id }));
  assert.deepEqual(await ver(id), { estado: "borrador", descuento_estado: "rechazado", subtotal: "1000.00", total: "1180.00", descuento: "0.00" });
  await emite(id);

  const suya = await guardar([linea({ descuento: 25000n })], { usuarioId: duena, autorizaDescuento: true });
  assert.equal((await ver(suya)).descuento_estado, "autorizado");
  await emite(suya);
});

test("una factura con un abono queda «Abonada» y la lista se filtra por servicio", conBase, async () => {
  const id = await guardar([linea({ servicioId: sinPrecio, descripcion: "Trabajo especial" })]);
  await emite(id);
  await conEmpresa(propia, (tx) => registrarCobro(tx, {
    empresaId: propia, usuarioId: duena, clienteId: cliente, fecha: hoy, moneda: "DOP", tasa: 10000n, cuentaDestinoId: caja, formaPago: "efectivo",
    referencia: null, notas: null, recibido: 50000n, retenciones: [], aplicaciones: [{ facturaId: id, monto: 50000n }],
  }));
  const lista = (filtros) => conEmpresa(propia, (tx) => listarFacturas(tx, { ...leerFiltrosDocumentos(filtros, ESTADOS_FACTURA), mes: "2026-12" }));
  const abonadas = await lista({ estado: "abonadas" });
  assert.deepEqual(abonadas.map((f) => f.id), [id]);
  assert.equal(estadoFactura(abonadas[0], hoy), "Abonada");
  assert.equal(estadoFactura(abonadas[0], "2027-01-15"), "Abonada y vencida");
  assert.deepEqual((await lista({ servicio: sinPrecio })).map((f) => f.id), [id]);
  assert.ok((await lista({ servicio: conPrecio })).every((f) => f.id !== id));
});
