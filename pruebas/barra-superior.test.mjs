// Reconstrucción, entrega 1: los dos íconos de alertas, el buscador global y la marca «sin negocio» de la persona.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { grupoDeAlerta } from "../lib/alertas.ts";
import { MAX_ITEMS, resumir } from "../lib/alertas-resumen.ts";
import { buscar, buscarClientes, comoLike, leerConsulta, normalizar } from "../lib/buscar.ts";
import { PESTANAS_FACTURACION_EMPIRE, TODAS_LAS_PESTANAS } from "../lib/pestanas.ts";

test("las alertas se reparten en dos íconos: las declaraciones son «Impuestos del mes» y todo lo demás «Pendientes»", () => {
  assert.equal(grupoDeAlerta("declaracion"), "impuestos");
  for (const t of ["comprobantes", "tramite", "documentos", "notificacion", "cita", "reporte", "normas"]) assert.equal(grupoDeAlerta(t), "pendientes", t);
});

test("el resumen cuenta cada grupo, cuenta lo urgente y muestra primero lo urgente, sin pasar de ocho", () => {
  const a = (tipo, nivel, n) => ({ tipo, nivel, texto: `t${n}`, enlace: `/x/${n}`, cliente: `c${n}` });
  const r = resumir([a("declaracion", "aviso", 1), a("tramite", "aviso", 2), a("cita", "urgente", 3), a("declaracion", "urgente", 4), a("documentos", "aviso", 5)]);
  assert.deepEqual([r.impuestos.total, r.impuestos.urgentes, r.pendientes.total, r.pendientes.urgentes], [2, 1, 3, 1]);
  assert.deepEqual(r.impuestos.items.map((x) => x.texto), ["t4", "t1"]);
  assert.deepEqual(r.pendientes.items.map((x) => x.texto), ["t3", "t2", "t5"]);
  const muchas = resumir(Array.from({ length: 20 }, (_, i) => a("tramite", i === 15 ? "urgente" : "aviso", i)));
  assert.equal(muchas.pendientes.total, 20);
  assert.equal(muchas.pendientes.items.length, MAX_ITEMS);
  assert.equal(muchas.pendientes.items[0].texto, "t15", "lo urgente sube aunque llegue tarde");
  assert.deepEqual(resumir([]), { impuestos: { total: 0, urgentes: 0, items: [] }, pendientes: { total: 0, urgentes: 0, items: [] } });
});

test("la consulta del buscador: sin acentos ni mayúsculas, con límites y con % y _ tal cual", () => {
  assert.equal(normalizar("  Rodríguez   SRL "), "rodriguez srl");
  assert.equal(leerConsulta("a"), null);
  assert.equal(leerConsulta("  ab  "), "ab");
  assert.equal(leerConsulta("x".repeat(61)), null);
  assert.equal(leerConsulta(null), null);
  assert.equal(comoLike("50%_a\\b"), "%50\\%\\_a\\\\b%");
});

test("los clientes se buscan por nombre (sin acentos) o por RNC (con o sin guiones) y salen hasta seis", () => {
  const lista = [
    { id: "1", nombre: "Ferretería Rodríguez SRL", rnc: "130-00004-1" }, { id: "2", nombre: "Panadería Luz", rnc: "131000042" },
    { id: "3", nombre: "Empire Tax & Legal", rnc: "133097346", propia: true }, { id: "4", nombre: "Sin RNC SA", rnc: null },
  ];
  assert.deepEqual(buscarClientes(lista, "rodriguez").map((r) => r.href), ["/e/1"]);
  assert.deepEqual(buscarClientes(lista, "130000041").map((r) => r.href), ["/e/1"]);
  assert.deepEqual(buscarClientes(lista, "131-00004").map((r) => r.href), ["/e/2"]);
  assert.match(buscarClientes(lista, "empire")[0].detalle, /contabilidad/);
  assert.equal(buscarClientes(lista, "sin rnc")[0].detalle, "Sin RNC");
  assert.equal(buscarClientes(Array.from({ length: 20 }, (_, i) => ({ id: String(i), nombre: `Cliente ${i}`, rnc: null })), "cliente").length, 6);
  assert.deepEqual(buscarClientes(lista, "zzz"), []);
});

test("quien lleva «sin negocio» conserva en Empire solo la facturación: nada de libros, bancos, compras ni lo personal", () => {
  for (const r of ["/asientos", "/diario", "/mayor", "/balanza", "/bancos", "/catalogo", "/cierres", "/compras", "/pagos", "/cxp", "/proveedores", "/estados", "/salidas", "/socia", "/configuracion"]) {
    assert.equal(PESTANAS_FACTURACION_EMPIRE.includes(r), false, r);
  }
  for (const r of ["/facturas", "/servicios", "/igualas", "/cobros", "/cxc", "/propuestas"]) assert.ok(PESTANAS_FACTURACION_EMPIRE.includes(r), r);
  assert.deepEqual(PESTANAS_FACTURACION_EMPIRE.filter((r) => !TODAS_LAS_PESTANAS.includes(r)), [], "todas son pestañas que existen");
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, otraFirma, e1, e2, ajena;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-barra-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma barra ${marca}`}) RETURNING id`;
  [{ id: otraFirma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Otra firma barra ${marca}`}) RETURNING id`;
  [{ id: e1 }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Taller Barra Uno', '130000063', ${firma}) RETURNING id`;
  [{ id: e2 }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Taller Barra Dos', '130000071', ${firma}) RETURNING id`;
  [{ id: ajena }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id) VALUES ('Taller Barra Ajeno', '130000080', ${otraFirma}) RETURNING id`;
  for (const [emp, tipo] of [[e1, "Activación de RNC barra"], [e2, "Cambio de domicilio barra"], [ajena, "Activación ajena barra"]]) {
    await sql`INSERT INTO tramites (empresa_id, institucion, tipo, numero, fecha, plazo, creado_por) VALUES (${emp}, 'dgii', ${tipo}, 'V-123', '2026-12-01', '2026-12-31', ${ana})`;
  }
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM tramites WHERE empresa_id IN (${e1}, ${e2}, ${ajena})`;
    await sql`DELETE FROM empresas WHERE id IN (${e1}, ${e2}, ${ajena})`;
    await sql`DELETE FROM firmas WHERE id IN (${firma}, ${otraFirma})`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("el buscador solo encuentra trámites de los clientes que la persona ve", conBase, async () => {
  const visibles = [{ id: e1, nombre: "Taller Barra Uno", rnc: "130000063" }];
  const r = await buscar(firma, visibles, "barra");
  assert.deepEqual(r.filter((x) => x.grupo === "Trámites").map((x) => x.titulo), ["Activación de RNC barra"], "el de e2 no la persona no lo ve, y el de otra firma menos");
  assert.deepEqual(r.filter((x) => x.grupo === "Clientes").map((x) => x.titulo), ["Taller Barra Uno"]);
  assert.match(r.find((x) => x.grupo === "Trámites").href, new RegExp(`^/firma/${firma}/tramites/${e1}/`));
  assert.deepEqual(await buscar(firma, [], "barra"), [], "sin clientes visibles no hay nada");
  assert.equal((await buscar(firma, [...visibles, { id: e2, nombre: "Taller Barra Dos", rnc: null }], "V-123")).filter((x) => x.grupo === "Trámites").length, 2, "por número de volante");
});

test("la marca «sin negocio» existe en cada miembro y por defecto está apagada", conBase, async () => {
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${ana}, true)`;
  const [m] = await sql`SELECT sin_negocio FROM miembros_firma WHERE firma_id = ${firma} AND usuario_id = ${ana}`;
  assert.equal(m.sin_negocio, false);
  await sql`UPDATE miembros_firma SET sin_negocio = true WHERE firma_id = ${firma} AND usuario_id = ${ana}`;
  assert.equal((await sql`SELECT sin_negocio FROM miembros_firma WHERE firma_id = ${firma} AND usuario_id = ${ana}`)[0].sin_negocio, true);
  await sql`DELETE FROM miembros_firma WHERE firma_id = ${firma} AND usuario_id = ${ana}`;
});
