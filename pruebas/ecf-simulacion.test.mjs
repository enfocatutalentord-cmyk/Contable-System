// Paso 4 de la certificación: copias de los casos del Paso 2 con números nuevos, firmadas de nuevo. Usa el Excel real del portal si ECF_SET_XLSX apunta a él.
import assert from "node:assert/strict";
import fs from "node:fs";
import test from "node:test";
import forge from "node-forge";
import { leerP12 } from "../lib/ecf-certificado.ts";
import { codigoSeguridad, firmaValida } from "../lib/ecf-firma.ts";
import { copiasDeSimulacion, encfNuevo } from "../lib/ecf-simulacion.ts";
import { generarCasos, leerSet } from "../lib/ecf-set-pruebas.ts";

function p12(clave) {
  const k = forge.pki.rsa.generateKeyPair(2048), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "0C"; c.validity.notBefore = new Date("2026-01-01"); c.validity.notAfter = new Date("2028-01-01");
  c.setSubject([{ name: "commonName", value: "FIRMANTE DE PRUEBA" }]); c.setIssuer([{ name: "commonName", value: "CA de prueba" }]);
  c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], clave, { algorithm: "3des" })).getBytes(), "binary");
}
const CERT = leerP12(p12("c"), "c");

test("número nuevo: suma 100 y conserva el largo", () => {
  assert.equal(encfNuevo("E310000000001"), "E310000000101");
  assert.equal(encfNuevo("E440000000013"), "E440000000113");
});

test("copias del set real: números nuevos, firmas válidas, notas y resúmenes enlazados", { skip: !process.env.ECF_SET_XLSX }, async () => {
  const set = await leerSet(fs.readFileSync(process.env.ECF_SET_XLSX));
  const base = generarCasos(set, CERT, new Date()).map((c) => ({ caso: c.caso, clase: c.clase, tipo: c.tipo, encf: c.encf, monto_total: c.montoTotal, archivo: c.archivo, xml: c.xmlFirmado }));
  const copias = copiasDeSimulacion(base, CERT, new Date());
  assert.equal(copias.length, base.length);
  assert.equal(copias.filter((c) => c.clase === "rfce").length, 4);
  for (const c of copias) {
    assert.ok(firmaValida(c.xml, CERT.certPem), c.encf);
    assert.equal((c.xml.match(/<Signature[ >]/g) ?? []).length, 1, "una sola firma");
    assert.match(c.xml, new RegExp(`<eNCF>${c.encf}</eNCF>`));
    assert.equal(c.codigo, codigoSeguridad(c.xml));
    assert.ok(!base.some((b) => b.encf === c.encf), "no repite un número del Paso 2");
  }
  for (const r of copias.filter((c) => c.clase === "rfce")) {
    const entera = copias.find((c) => c.clase === "ecf" && c.encf === r.encf);
    assert.match(r.xml, new RegExp(`<CodigoSeguridadeCF>${entera.codigo.replace(/[+/]/g, "\\$&")}</CodigoSeguridadeCF>`));
  }
  const nota = copias.find((c) => c.tipo === "34" || c.tipo === "33");
  const viejo = /<NCFModificado>([^<]*)</.exec(base.find((b) => b.encf === encfNuevo(nota.encf, -100)).xml)?.[1];
  const nuevo = /<NCFModificado>([^<]*)</.exec(nota.xml)?.[1];
  assert.ok(viejo && nuevo);
  if (base.some((b) => b.encf === viejo)) assert.equal(nuevo, encfNuevo(viejo));
});
