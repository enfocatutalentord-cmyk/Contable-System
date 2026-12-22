// Servicios propios de factura electrónica (postulación de Facturador Electrónico): semilla y token, recepción de e-CF con su
// acuse firmado (ARECF) y aprobación comercial (ACECF). Usa certificados de prueba generados aquí; nunca uno real.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import forge from "node-forge";
import postgres from "postgres";
import { leerP12 } from "../lib/ecf-certificado.ts";
import { nuevaLlave } from "../lib/ecf-cifrado.ts";
import { guardarCertificado } from "../lib/ecf-emision.ts";
import { firmaValida, firmarXml } from "../lib/ecf-firma.ts";
import { db } from "../lib/db.ts";
import { fechaHoraRD, nuevaSemilla, recibirAprobacion, recibirEcf, revisarFirma, tokenValido, validarSemilla } from "../lib/ecf-servicios.ts";

process.env.ECF_LLAVE = nuevaLlave();

function p12DePrueba(clave, nombre, vence = "2028-01-01") {
  const k = forge.pki.rsa.generateKeyPair(2048);
  const c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "0B";
  c.validity.notBefore = new Date("2026-01-01"); c.validity.notAfter = new Date(vence);
  c.setSubject([{ name: "commonName", value: nombre }, { type: "2.5.4.5", value: "IDCDO-00100000002" }]);
  c.setIssuer([{ name: "commonName", value: "CA de prueba" }]);
  c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], clave, { algorithm: "3des" })).getBytes(), "binary");
}
const P_EMISOR = leerP12(p12DePrueba("a", "EMISOR LEJANO"), "a");
const P_NUESTRO = p12DePrueba("b", "PATRICIA DE PRUEBA");

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
const NUESTRO = `9${String(marca).slice(-8)}`;   // RNC de nuestra empresa de prueba
const OTRO = `8${String(marca).slice(-8)}`;      // RNC del emisor que nos manda
let usuario, firma, empresa;

before(async () => {
  if (!sql) return;
  [{ id: usuario }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`fe-${marca}@x.do`}, 'Fe', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma FE ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id, rnc) VALUES ('Receptora de prueba SRL', ${firma}, ${NUESTRO}) RETURNING id`;
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    await tx`SELECT set_config('app.usuario_id', ${usuario}, true)`;
    await tx`SET LOCAL ROLE contable_app`;
    await guardarCertificado(tx, { empresaId: empresa, usuarioId: usuario, bytes: P_NUESTRO, clave: "b", hoy: "2026-12-22", principal: true });
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${usuario}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

const ecf = (o = {}) => `<?xml version="1.0" encoding="utf-8"?><ECF><Encabezado><Version>1.0</Version><IdDoc><TipoeCF>31</TipoeCF><eNCF>${o.encf ?? "E310000000001"}</eNCF></IdDoc><Emisor><RNCEmisor>${OTRO}</RNCEmisor></Emisor><Comprador><RNCComprador>${o.comprador ?? NUESTRO}</RNCComprador></Comprador></Encabezado></ECF>`;
const aprob = (o = {}) => `<?xml version="1.0" encoding="utf-8"?><ACECF><DetalleAprobacionComercial><Version>1.0</Version><RNCEmisor>${o.emisor ?? NUESTRO}</RNCEmisor><eNCF>E310000000005</eNCF><FechaEmision>15-11-2026</FechaEmision><MontoTotal>1180.00</MontoTotal><RNCComprador>${OTRO}</RNCComprador><Estado>${o.estado ?? 1}</Estado>${o.motivo ? `<DetalleMotivoRechazo>${o.motivo}</DetalleMotivoRechazo>` : ""}<FechaHoraAprobacionComercial>16-11-2026 10:00:00</FechaHoraAprobacionComercial></DetalleAprobacionComercial></ACECF>`;

test("hora de RD: UTC-4", () => {
  assert.equal(fechaHoraRD(new Date("2026-12-22T03:05:09Z")), "21-12-2026 23:05:09");
});

test("semilla y token: se firma, se cambia por un token y no se puede repetir", conBase, async () => {
  const semilla = await nuevaSemilla();
  assert.match(semilla, /<SemillaModel[^>]*><valor>[^<]+<\/valor><fecha>[^<]+<\/fecha><\/SemillaModel>/);
  // Como la DGII la entrega (con saltos de línea y sangría), firmada compacta como hace el cliente.
  const firmada = firmarXml(semilla, P_EMISOR);
  const r = await validarSemilla(firmada);
  assert.ok(r.token.length > 30 && r.expira > r.expedido);
  assert.equal(await tokenValido(`Bearer ${r.token}`), true);
  assert.equal(await tokenValido(`Bearer ${r.token}x`), false);
  assert.equal(await tokenValido(null), false);
  assert.equal(await tokenValido(`Bearer ${r.token}`, new Date(Date.now() + 2 * 3600_000)), false, "el token vence");
  await assert.rejects(validarSemilla(firmada), /ya se usó/);
});

test("semilla: sin firma, firma alterada, certificado vencido y semilla vencida o inventada", conBase, async () => {
  const s = await nuevaSemilla();
  await assert.rejects(validarSemilla(s), /una sola firma/);
  const s2 = await nuevaSemilla();
  const alterada = firmarXml(s2, P_EMISOR).replace(/<valor>(.)/, "<valor>X");
  await assert.rejects(validarSemilla(alterada), /no existe|no es válida/);
  const s3 = await nuevaSemilla();
  const firmada3 = firmarXml(s3, P_EMISOR);
  await assert.rejects(validarSemilla(firmada3, new Date(Date.now() + 10 * 60_000)), /venció|ya se usó|no existe/);
  const s4 = await nuevaSemilla();
  await assert.rejects(validarSemilla(firmarXml(s4, P_EMISOR), new Date("2029-01-01")), /venció|no existe/);
  await assert.rejects(validarSemilla("<SemillaModel><valor>inventada</valor><fecha>2026-12-22T00:00:00Z</fecha></SemillaModel>"), /una sola firma|no existe/);
  await assert.rejects(validarSemilla("esto no es xml"), /bien formado|no es una semilla/);
});

test("firma: un XML firmado al que se le cambia algo deja de valer", () => {
  const f = firmarXml(ecf(), P_EMISOR);
  assert.deepEqual(revisarFirma(f), { ok: true, titular: "EMISOR LEJANO", identificacion: "IDCDO-00100000002" });
  assert.equal(revisarFirma(f.replace("E310000000001", "E310000000002")).ok, false);
});

test("recepción: acuse firmado con el certificado de la empresa, y sin repetir", conBase, async () => {
  const xml = firmarXml(ecf(), P_EMISOR);
  const a = await recibirEcf(xml);
  assert.deepEqual([a.estado, a.motivo], [0, null]);
  assert.match(a.xml, new RegExp(`<ARECF><DetalleAcusedeRecibo><Version>1.0</Version><RNCEmisor>${OTRO}</RNCEmisor><RNCComprador>${NUESTRO}</RNCComprador><eNCF>E310000000001</eNCF><Estado>0</Estado><FechaHoraAcuseRecibo>\\d\\d-\\d\\d-\\d{4} \\d\\d:\\d\\d:\\d\\d</FechaHoraAcuseRecibo>`));
  assert.ok(!/CodigoMotivoNoRecibido/.test(a.xml));
  const propio = leerP12(P_NUESTRO, "b");
  assert.equal(firmaValida(a.xml, propio.certPem), true, "el acuse lo firma la empresa receptora");
  const otra = await recibirEcf(xml);
  assert.deepEqual([otra.estado, otra.motivo], [1, 3]);
  const [n] = await sql`SELECT count(*)::int AS n FROM ecf_recibidos WHERE empresa_id = ${empresa}`;
  assert.equal(n.n, 2);
});

test("recepción: comprador que no es nuestro (4), firma mala (2) y XML que no es e-CF", conBase, async () => {
  const ajeno = await recibirEcf(firmarXml(ecf({ comprador: "100000009" }), P_EMISOR));
  assert.deepEqual([ajeno.estado, ajeno.motivo], [1, 4]);
  const mala = await recibirEcf(firmarXml(ecf({ encf: "E310000000003" }), P_EMISOR).replace("E310000000003", "E310000000004"));
  assert.deepEqual([mala.estado, mala.motivo], [1, 2]);
  assert.match(mala.xml, /<CodigoMotivoNoRecibido>2<\/CodigoMotivoNoRecibido>/);
  const sinFirma = await recibirEcf(ecf({ encf: "E310000000008" }));
  assert.deepEqual([sinFirma.estado, sinFirma.motivo], [1, 2]);
  await assert.rejects(recibirEcf("<Otra/>"), /no es un e-CF/);
  await assert.rejects(recibirEcf("<ECF><Encabezado/></ECF>"), /RNC del emisor/);
});

test("aprobación comercial: se guarda lo aceptado y lo rechazado con su motivo", conBase, async () => {
  const r = await recibirAprobacion(firmarXml(aprob(), P_EMISOR));
  assert.deepEqual([r.empresaId, r.encf, r.estado], [empresa, "E310000000005", 1]);
  const x = await recibirAprobacion(firmarXml(aprob({ estado: 2, motivo: "Monto distinto" }), P_EMISOR));
  assert.equal(x.estado, 2);
  const filas = await sql`SELECT estado, motivo FROM ecf_aprobaciones WHERE empresa_id = ${empresa} ORDER BY estado`;
  assert.deepEqual(filas.map((f) => [f.estado, f.motivo]), [[1, null], [2, "Monto distinto"]]);
});

test("aprobación comercial: rechaza lo mal formado, sin firma o de un RNC que no es nuestro", conBase, async () => {
  await assert.rejects(recibirAprobacion(aprob()), /una sola firma/);
  await assert.rejects(recibirAprobacion(firmarXml(aprob({ estado: 3 }), P_EMISOR)), /estado debe ser/);
  await assert.rejects(recibirAprobacion(firmarXml(aprob({ emisor: "100000009" }), P_EMISOR)), /no corresponde a una empresa/);
  await assert.rejects(recibirAprobacion(firmarXml(aprob({ motivo: "x".repeat(251) }), P_EMISOR)), /250/);
  await assert.rejects(recibirAprobacion(firmarXml(ecf(), P_EMISOR)), /no es una aprobación/);
});
