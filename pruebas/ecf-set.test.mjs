// Set de pruebas de la certificación (portal CerteCF, Paso 2), parte 1: leer el Excel, armar el XML de cada caso en el orden del XSD,
// firmarlo, sacar el código de seguridad de la factura íntegra para su resumen y guardarlo. Usa certificados de prueba.
import assert from "node:assert/strict";
import fs from "node:fs";
import { after, before, test } from "node:test";
import ExcelJS from "exceljs";
import forge from "node-forge";
import postgres from "postgres";
import { leerP12 } from "../lib/ecf-certificado.ts";
import { nuevaLlave } from "../lib/ecf-cifrado.ts";
import { guardarCertificado } from "../lib/ecf-emision.ts";
import { codigoSeguridad, firmaValida } from "../lib/ecf-firma.ts";
import { cargarSet, casosDelSet } from "../lib/ecf-set-db.ts";
import { armarDesdeFila, generarCasos, leerSet } from "../lib/ecf-set-pruebas.ts";

process.env.ECF_LLAVE = nuevaLlave();

function p12(clave) {
  const k = forge.pki.rsa.generateKeyPair(2048), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "0C"; c.validity.notBefore = new Date("2026-01-01"); c.validity.notAfter = new Date("2028-01-01");
  c.setSubject([{ name: "commonName", value: "FIRMANTE DE PRUEBA" }]); c.setIssuer([{ name: "commonName", value: "CA de prueba" }]);
  c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], clave, { algorithm: "3des" })).getBytes(), "binary");
}
const P12 = p12("c");
const CERT = leerP12(P12, "c");

const marca = Date.now();
const RNC = `7${String(marca).slice(-8)}`;

// Excel pequeño con la misma forma que el del portal: una hoja «ECF» y otra «RFCE», «#e» donde no hay dato.
async function excel({ rnc = RNC, extra = {} } = {}) {
  const l = new ExcelJS.Workbook();
  const base = (caso, tipo, encf, monto) => ({
    CasoPrueba: `${rnc}${encf}`, Version: "1.0", TipoeCF: tipo, ENCF: encf, TipoPago: "1", "FormaPago[1]": "1", "MontoPago[1]": monto,
    TipoIngresos: "01", RNCEmisor: rnc, RazonSocialEmisor: "EMPRESA DE PRUEBA & CIA", DireccionEmisor: "CALLE 1", "TelefonoEmisor[1]": "809-111-2222",
    FechaEmision: "01-04-2020", RazonSocialComprador: "COMPRADOR", RNCComprador: "131880681", MontoGravadoTotal: monto, MontoGravadoI1: monto,
    ITBIS1: "18", TotalITBIS: "0.00", TotalITBIS1: "0.00", MontoTotal: monto,
    "NumeroLinea[1]": "1", "IndicadorFacturacion[1]": "1", "NombreItem[1]": "Servicio <uno>", "IndicadorBienoServicio[1]": "2", "CantidadItem[1]": "1",
    "PrecioUnitarioItem[1]": monto, "MontoItem[1]": monto, ...extra,
  });
  const cols = (filas) => [...new Set(filas.flatMap((f) => Object.keys(f)))];
  const ecf = [base("a", "31", "E310000000001", "1000.00"), { ...base("b", "32", "E320000000012", "40000.00"), FechaVencimientoSecuencia: "#e" }];
  const rfce = [{ CasoPrueba: `${rnc}E320000000012`, Version: "1.0", TipoeCF: "32", ENCF: "E320000000012", TipoIngresos: "01", TipoPago: "1", RNCEmisor: rnc,
    RazonSocialEmisor: "EMPRESA DE PRUEBA & CIA", FechaEmision: "01-04-2020", RNCComprador: "131880681", RazonSocialComprador: "COMPRADOR",
    MontoGravadoTotal: "40000.00", MontoGravadoI1: "40000.00", TotalITBIS: "0.00", TotalITBIS1: "0.00", MontoTotal: "40000.00" }];
  for (const [nombre, filas] of [["ECF", ecf], ["RFCE", rfce]]) {
    const h = l.addWorksheet(nombre); const c = cols(filas);
    h.addRow(c);
    for (const f of filas) h.addRow(c.map((k) => f[k] ?? "#e"));
  }
  return new Uint8Array(await l.xlsx.writeBuffer());
}

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
let usuario, firma, empresa;
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${usuario}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});

before(async () => {
  if (!sql) return;
  [{ id: usuario }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`set-${marca}@x.do`}, 'Set', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma Set ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id, rnc) VALUES ('Set de prueba SRL', ${firma}, ${RNC}) RETURNING id`;
  await leer((tx) => guardarCertificado(tx, { empresaId: empresa, usuarioId: usuario, bytes: P12, clave: "c", hoy: "2026-12-22", principal: true }));
});
after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${usuario}`;
  } finally { await sql.end(); }
});

test("lee las dos hojas y deja afuera lo marcado «#e»", async () => {
  const s = await leerSet(await excel());
  assert.equal(s.ecf.length, 2);
  assert.equal(s.rfce.length, 1);
  assert.equal(s.ecf[0].valores.get("encf"), "E310000000001");
  assert.equal(s.ecf[1].valores.has("fechavencimientosecuencia"), false);
  await assert.rejects(leerSet(Buffer.from("no es un excel")), /no es un Excel/);
});

test("XML: orden del esquema, texto escapado y sin etiquetas vacías", async () => {
  const s = await leerSet(await excel());
  const r = armarDesdeFila("31", s.ecf[0], { ahora: new Date("2026-12-22T15:00:00Z") });
  assert.deepEqual(r.sinUsar, []);
  assert.match(r.xml, /^<\?xml version="1\.0" encoding="utf-8"\?><ECF><Encabezado><Version>1\.0<\/Version><IdDoc><TipoeCF>31<\/TipoeCF><eNCF>E310000000001<\/eNCF>/);
  assert.match(r.xml, /<TablaFormasPago><FormaDePago><FormaPago>1<\/FormaPago><MontoPago>1000\.00<\/MontoPago><\/FormaDePago><\/TablaFormasPago>/);
  assert.match(r.xml, /<RazonSocialEmisor>EMPRESA DE PRUEBA &amp; CIA<\/RazonSocialEmisor>/);
  assert.match(r.xml, /<NombreItem>Servicio &lt;uno&gt;<\/NombreItem>/);
  assert.match(r.xml, /<TablaTelefonoEmisor><TelefonoEmisor>809-111-2222<\/TelefonoEmisor><\/TablaTelefonoEmisor>/);
  assert.ok(r.xml.indexOf("<IdDoc>") < r.xml.indexOf("<Emisor>") && r.xml.indexOf("<Totales>") < r.xml.indexOf("<DetallesItems>"));
  assert.match(r.xml, /<FechaHoraFirma>22-12-2026 11:00:00<\/FechaHoraFirma><\/ECF>$/);
  assert.ok(!/<[A-Za-z]+><\/[A-Za-z]+>/.test(r.xml), "no hay etiquetas vacías");
});

test("avisa lo que el set trae y el esquema no tiene, y lo obligatorio que falta", async () => {
  const s = await leerSet(await excel({ extra: { CampoInventado: "x" } }));
  const r = armarDesdeFila("31", s.ecf[0], { ahora: new Date() });
  assert.deepEqual(r.sinUsar, ["CampoInventado"]);
  assert.ok(r.faltan.some((x) => x.endsWith("FechaVencimientoSecuencia")), "el tipo 31 pide la fecha de vencimiento de la secuencia");
});

test("casos firmados: firma válida y el resumen lleva el código de seguridad de su factura íntegra", async () => {
  const casos = generarCasos(await leerSet(await excel()), CERT, new Date());
  assert.equal(casos.length, 3);
  for (const c of casos) assert.equal(firmaValida(c.xmlFirmado, CERT.certPem), true, c.encf);
  const integra = casos.find((c) => c.clase === "ecf" && c.encf === "E320000000012");
  const resumen = casos.find((c) => c.clase === "rfce");
  assert.equal(codigoSeguridad(integra.xmlFirmado), integra.codigoSeguridad);
  assert.equal(resumen.codigoSeguridad, integra.codigoSeguridad);
  assert.ok(resumen.xmlFirmado.includes(`<CodigoSeguridadeCF>${integra.codigoSeguridad}</CodigoSeguridadeCF>`)); // el código puede traer «+»
  assert.equal(resumen.archivo, `${RNC}E320000000012.xml`);
});

test("un resumen sin su factura íntegra se rechaza", async () => {
  const s = await leerSet(await excel());
  s.rfce[0].valores.set("encf", "E320000000099");
  assert.throws(() => generarCasos(s, CERT, new Date()), /no tiene su factura íntegra/);
});

test("guardar: firma con el certificado de la empresa, reemplaza lo generado y respeta lo enviado", conBase, async () => {
  const datos = await excel();
  const r = await leer((tx) => cargarSet(tx, { empresaId: empresa, usuarioId: usuario, datos, ahora: new Date() }));
  assert.equal(r.casos.length, 3);
  assert.equal((await leer((tx) => casosDelSet(tx))).length, 3);
  await leer((tx) => cargarSet(tx, { empresaId: empresa, usuarioId: usuario, datos, ahora: new Date() }));
  assert.equal((await leer((tx) => casosDelSet(tx))).length, 3, "cargarlo otra vez reemplaza, no duplica");
  const ajeno = await excel({ rnc: "123456789" });
  await assert.rejects(leer((tx) => cargarSet(tx, { empresaId: empresa, usuarioId: usuario, datos: ajeno, ahora: new Date() })), /es del RNC 123456789/);
  await sql`UPDATE ecf_set_pruebas SET estado = 'enviado' WHERE empresa_id = ${empresa} AND encf = 'E310000000001'`;
  await assert.rejects(leer((tx) => cargarSet(tx, { empresaId: empresa, usuarioId: usuario, datos, ahora: new Date() })), /ya hay casos del set enviados/i);
});

const REAL = "C:/Users/Manau/Downloads/133097346-22122026113951.xlsx";
test("el set real del portal: 25 comprobantes y 4 resúmenes, sin avisos", { skip: !fs.existsSync(REAL) && "no está el Excel del portal en este equipo" }, async () => {
  const casos = generarCasos(await leerSet(fs.readFileSync(REAL)), CERT, new Date());
  assert.equal(casos.filter((c) => c.clase === "ecf").length, 25);
  assert.equal(casos.filter((c) => c.clase === "rfce").length, 4);
  assert.deepEqual(casos.filter((c) => c.sinUsar.length || c.faltan.length).map((c) => c.encf), []);
});
