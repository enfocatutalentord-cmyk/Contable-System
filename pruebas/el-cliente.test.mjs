// Reconstrucción, entrega 2a (el cliente): tipo y cómo llegó, día de pago, cambios de monto programados, «solo los fijos generan iguala»,
// «Pasar a fijo» y los documentos legales en un solo lugar. Crea su firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { crearClienteCompleto, leerClienteCompleto } from "../lib/cliente-nuevo.ts";
import { leerCondiciones, pasarAFijo, tieneIgualaActiva } from "../lib/condiciones.ts";
import { conEmpresa, conEmpresas, db } from "../lib/db.ts";
import { crearEmpresa, crearFirma, leerFicha } from "../lib/empresas.ts";
import { guardarArchivos } from "../lib/expediente.ts";
import { leerLlegada } from "../lib/ficha.ts";
import { avisosAcuerdo, fechaPago, igualaDelMes, leerCambios, montoEn, sumarMeses } from "../lib/igualas.ts";
import { listarAcuerdos, prepararIgualas } from "../lib/igualas-db.ts";
import { clasificarLegal, documentosLegales, subirLegales } from "../lib/legales.ts";
import { filtrarClientes, leerFiltrosLista } from "../lib/lista-maestra.ts";
import { pestanaDeRuta } from "../lib/pestanas.ts";
import { armarMenus } from "../lib/menu.ts";

const fd = (o) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) for (const x of [v].flat()) f.append(k, x); return f; };
const SERVICIO = "11111111-1111-4111-8111-111111111111";

test("al crear: tipo y cómo llegó; referido pide quién; con iguala el tipo tiene que ser fijo", () => {
  assert.deepEqual(leerLlegada(fd({ llegada_tipo: "por_trabajo", llegada_como: "instagram", llegada_referido: "Pedro" })),
    { tipo_cliente: "por_trabajo", como_llego: "instagram", referido_por: null });
  assert.deepEqual(leerLlegada(fd({ llegada_como: "referido", llegada_referido: "Pedro Díaz" })), { tipo_cliente: null, como_llego: "referido", referido_por: "Pedro Díaz" });
  assert.match(leerLlegada(fd({ llegada_como: "referido" })), /quién lo refirió/);
  assert.match(leerLlegada(fd({ llegada_tipo: "otro" })), /Tipo de cliente/);
  const d = { cli_nombre: "X", llegada_tipo: "por_trabajo", cond_monto: "5000", cond_servicio: SERVICIO };
  assert.match(leerClienteCompleto(fd(d), true, "2026-12-01"), /tiene que ser «Fijo»/);
  assert.equal(leerClienteCompleto(fd(d), false, "2026-12-01").llegada.tipo_cliente, "por_trabajo", "sin administración no hay condiciones que choquen");
});

test("día de pago y cambios de monto programados", () => {
  assert.equal(fechaPago("202612", 10), "2027-01-10");
  assert.equal(fechaPago("202701", 30), "2027-02-28");
  assert.equal(sumarMeses("202612", 6), "202706");
  const a = { tipo: "normal", monto: "6000.00", tarifa_especial: null, tarifa_hasta: null, cuota: null, deuda_hasta: null, inicio: "2026-12-01", dia_facturacion: 25,
    cambios: [{ periodo: "202706", monto: "8000.00" }, { periodo: "202801", monto: "9000.00" }] };
  assert.deepEqual(["202612", "202705", "202706", "202712", "202801"].map((p) => montoEn(a, p)), ["6000.00", "6000.00", "8000.00", "8000.00", "9000.00"]);
  assert.equal(igualaDelMes(a, "202705").total, 600000n);
  assert.equal(igualaDelMes(a, "202706").total, 800000n);
  assert.match(avisosAcuerdo(a, "2027-05-10", []).map((x) => x.texto).join(" | "), /Desde junio 2027 la iguala pasa a RD\$8,000.00/);
  assert.deepEqual(leerCambios(fd({ cambio1_mes: "2027-06", cambio1_monto: "8,000" }), "2026-12-01"), [{ periodo: "202706", monto: "8000.00" }]);
  assert.match(leerCambios(fd({ cambio0_mes: "2027-06" }), "2026-12-01"), /necesita el mes/);
  assert.match(leerCambios(fd({ cambio0_mes: "2026-12", cambio0_monto: "1" }), "2026-12-01"), /después del primer mes/);
  assert.match(leerCambios(fd({ cambio0_mes: "2027-06", cambio0_monto: "1", cambio1_mes: "2027-06", cambio1_monto: "2" }), "2026-12-01"), /mismo mes/);
});

test("condiciones: día de pago del 1 al 30 y el cambio después de tantos meses", () => {
  const base = { cond_monto: "6000", cond_servicio: SERVICIO };
  assert.match(leerCondiciones(fd({ ...base, cond_dia_pago: "31" }), "2026-12-01"), /del 1 al 30/);
  assert.match(leerCondiciones(fd({ ...base, cond_cambio_meses: "6" }), "2026-12-01"), /monto nuevo/);
  assert.match(leerCondiciones(fd({ ...base, cond_cambio_monto: "7000" }), "2026-12-01"), /cuántos meses/);
  const c = leerCondiciones(fd({ ...base, cond_dia_pago: "10", cond_cambio_meses: "6", cond_cambio_monto: "8,000" }), "2026-12-01");
  assert.deepEqual([c.iguala.diaPago, c.iguala.cambio], [10, { meses: 6, monto: "8000.00" }]);
});

test("la lista filtra por cómo llegó", () => {
  const c = (nombre, como_llego) => ({ nombre, como_llego, propia: false, activa: true, rnc: null, responsable_id: null, categoria: null, tipo_cliente: null, estado_cliente: "activo", modalidad: null, formalizado: false, creada: "2026-12-01", fecha_inicio_contrato: null });
  const lista = [c("A", "web"), c("B", "referido"), c("C", null)];
  const f = (sp) => filtrarClientes(lista, leerFiltrosLista(sp)).map((x) => x.nombre);
  assert.deepEqual([f({ llego: "web" }), f({ llego: "ninguno" }), f({})], [["A"], ["C"], ["A", "B", "C"]]);
});

test("en el menú, «Documentos del cliente» lleva a lo legal y lo cuida la pestaña Expediente", () => {
  const menu = (pestanas) => armarMenus({ firmaId: "f", empresaId: "c", admin: false, crearClientes: false, sinNegocio: false, auditoria: false, propias: [], pestanas, pestanasPropia: false });
  const enlaces = (p) => menu(p).flatMap((s) => s.grupos.flatMap((g) => g.enlaces));
  // Los documentos del cliente son una pestaña de su ficha (rediseño, entrega 9): ya no van en el menú.
  assert.equal(enlaces(null).some((x) => x.href === "/e/c/expediente/legales"), false);
  assert.equal(enlaces(null).some((x) => x.href === "/e/c/recepcion"), false, "lo recibido se atiende en Facturas y documentos");
  assert.equal(pestanaDeRuta("/expediente/legales"), "/expediente");
});

// ───── Con la base ─────

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, servicio, fijo, clienteFac;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-cliente-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => crearFirma(tx, { nombre: `Firma cliente ${marca}`, rnc: null, usuarioId: ana }));
  propia = await crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: leerFicha(fd({ nombre: "Empire El Cliente SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await conEmpresa(propia, async (tx) => {
    const [{ id: itbis }] = await tx`SELECT id FROM impuestos WHERE nombre = 'ITBIS 18 %'`;
    [{ id: servicio }] = await tx`INSERT INTO servicios (empresa_id, nombre, precio, impuesto_id) VALUES (${propia}, 'Registros contables', 0, ${itbis}) RETURNING id`;
  });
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

const ficha = async (id) => (await sql`SELECT tipo_cliente, como_llego, referido_por FROM empresas WHERE id = ${id}`)[0];
const facturar = (periodo, hoy) => conEmpresa(propia, (tx) => prepararIgualas(tx, { empresaId: propia, usuarioId: ana, periodo, hoy, soloHastaHoy: false }));
const facturaDe = async (periodo) => (await conEmpresa(propia, (tx) => tx`
  SELECT subtotal::text, to_char(vence, 'YYYY-MM-DD') AS vence FROM facturas WHERE periodo = ${periodo} AND cliente_id = ${clienteFac}`))[0];

test("el cliente nuevo queda con su tipo, cómo llegó y sus condiciones; la iguala cambia sola en su mes y vence en su día de pago", conBase, async () => {
  const datos = leerClienteCompleto(fd({
    cli_nombre: "Cliente Fijo SRL", llegada_tipo: "iguala", llegada_como: "referido", llegada_referido: "Pedro Díaz",
    cond_monto: "6,000", cond_servicio: servicio, cond_inicio: "2026-12-01", cond_dia_pago: "10", cond_cambio_meses: "2", cond_cambio_monto: "8,000",
  }), true, "2026-12-01");
  fijo = await crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: propia, ...datos });
  assert.deepEqual({ ...(await ficha(fijo)) }, { tipo_cliente: "iguala", como_llego: "referido", referido_por: "Pedro Díaz" });
  [{ id: clienteFac }] = await conEmpresa(propia, (tx) => tx`SELECT id FROM clientes WHERE empresa_vinculada_id = ${fijo}`);
  const [a] = await conEmpresa(propia, (tx) => listarAcuerdos(tx));
  assert.deepEqual([a.monto, a.dia_pago, a.cambios, a.cliente_no_fijo], ["6000.00", 10, [{ periodo: "202702", monto: "8000.00" }], false]);
  assert.equal(await tieneIgualaActiva(propia, fijo), true);
  await facturar("202701", "2027-01-30");
  await facturar("202702", "2027-02-26");
  assert.deepEqual({ ...(await facturaDe("202701")) }, { subtotal: "6000.00", vence: "2027-02-10" });
  assert.deepEqual({ ...(await facturaDe("202702")) }, { subtotal: "8000.00", vence: "2027-03-10" });
});

test("el aumento del aniversario parte del monto que rige y respeta los cambios programados", conBase, async () => {
  await facturar("202712", "2027-12-28");
  assert.equal((await facturaDe("202712")).subtotal, "7200.00", "diciembre es el mes del aniversario: 8,000 con 10 % de descuento y sin aumento todavía");
  await facturar("202801", "2028-01-28");
  assert.equal((await facturaDe("202801")).subtotal, "8800.00", "desde el mes siguiente entra el aumento solo");
  const [d] = await conEmpresa(propia, (tx) => listarAcuerdos(tx));
  assert.deepEqual([d.monto, d.cambios], ["6000.00", [{ periodo: "202702", monto: "8000.00" }, { periodo: "202801", monto: "8800.00" }]]);
});

test("solo los fijos generan iguala; pasar a fijo la vuelve a facturar y una iguala nueva marca al cliente como fijo", conBase, async () => {
  await sql`UPDATE empresas SET tipo_cliente = 'esporadico' WHERE id = ${fijo}`;
  const r = await facturar("202703", "2027-03-28");
  assert.deepEqual([r.creadas, r.noFijos], [0, ["Cliente Fijo SRL"]]);
  await conEmpresas((tx, en) => pasarAFijo(tx, en, { clienteEmpresaId: fijo, propiaId: propia, condiciones: null, yaTieneIguala: true }));
  assert.equal((await ficha(fijo)).tipo_cliente, "iguala");
  assert.equal((await facturar("202703", "2027-03-28")).creadas, 1);

  // Un esporádico que contrata la iguala.
  const otro = await crearClienteCompleto({ firmaId: firma, usuarioId: ana, administrador: true, propiaId: propia,
    ficha: leerFicha(fd({ nombre: "Cliente Esporádico SRL" })), condiciones: null, llegada: { tipo_cliente: "por_trabajo", como_llego: "web", referido_por: null } });
  await assert.rejects(conEmpresas((tx, en) => pasarAFijo(tx, en, { clienteEmpresaId: otro, propiaId: propia, condiciones: { iguala: null, usaAplicacion: false }, yaTieneIguala: false })), /monto de la iguala/);
  const condiciones = leerCondiciones(fd({ cond_monto: "5000", cond_servicio: servicio }), "2027-03-01");
  await conEmpresas((tx, en) => pasarAFijo(tx, en, { clienteEmpresaId: otro, propiaId: propia, condiciones, yaTieneIguala: false }));
  assert.deepEqual({ ...(await ficha(otro)) }, { tipo_cliente: "iguala", como_llego: "web", referido_por: null });

  // Reactivar un acuerdo también lo marca como fijo; editarlo sin reactivarlo no cambia la ficha.
  await sql`UPDATE empresas SET tipo_cliente = 'por_trabajo' WHERE id = ${otro}`;
  const mover = (activo) => conEmpresa(propia, (tx) => tx`UPDATE acuerdos_cliente a SET activo = ${activo} FROM clientes c WHERE c.id = a.cliente_id AND c.empresa_vinculada_id = ${otro}`);
  await mover(true);
  assert.equal((await ficha(otro)).tipo_cliente, "por_trabajo");
  await mover(false);
  await mover(true);
  assert.equal((await ficha(otro)).tipo_cliente, "iguala");
});

test("documentos del cliente: lo que ya estaba en la carpeta 01 aparece sin clasificar; cada uno queda con su nombre y qué es", conBase, async () => {
  const png = (n) => new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, n]);
  await conEmpresa(fijo, (tx) => guardarArchivos(tx, { empresaId: fijo, usuarioId: ana, archivos: [{ nombre: "viejo.png", bytes: png(1) }], carpeta: "01", anio: null, descripcion: null }));
  await conEmpresa(fijo, (tx) => guardarArchivos(tx, { empresaId: fijo, usuarioId: ana, archivos: [{ nombre: "acuerdo.png", bytes: png(2) }], carpeta: "02", anio: null, descripcion: null }));
  const subir = (archivos, clase, nombre) => conEmpresa(fijo, (tx) => subirLegales(tx, { empresaId: fijo, usuarioId: ana, archivos, clase, nombre }));
  await assert.rejects(subir([{ nombre: "a.png", bytes: png(3) }], "inventada", ""), /qué documento es/);
  await subir([{ nombre: "a.png", bytes: png(3) }], "estatutos", "Estatutos vigentes");
  assert.equal(await subir([{ nombre: "ced1.png", bytes: png(4) }, { nombre: "ced2.png", bytes: png(5) }], "cedula", "no se usa"), 2);
  const lista = () => conEmpresa(fijo, (tx) => documentosLegales(tx, fijo));
  const ver = async () => (await lista()).map((d) => [d.descripcion ?? d.nombre, d.clase_legal]).sort();
  assert.deepEqual(await ver(), [["Estatutos vigentes", "estatutos"], ["ced1.png", "cedula"], ["ced2.png", "cedula"], ["viejo.png", null]].sort());
  const viejo = (await lista()).find((d) => !d.clase_legal);
  await conEmpresa(fijo, (tx) => clasificarLegal(tx, { empresaId: fijo, documentoId: viejo.id, clase: "registro", nombre: "Registro mercantil 2026" }));
  assert.ok((await ver()).some(([n, c]) => n === "Registro mercantil 2026" && c === "registro"));
});
