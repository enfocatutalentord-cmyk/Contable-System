// Envío del set de pruebas a CerteCF en el orden de la DGII, con la DGII simulada: grupos que esperan al anterior, rechazos con su
// mensaje, errores de conexión que se reintentan, resultados en proceso y resúmenes que se contestan al momento.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import ExcelJS from "exceljs";
import forge from "node-forge";
import postgres from "postgres";
import { leerP12 } from "../lib/ecf-certificado.ts";
import { nuevaLlave } from "../lib/ecf-cifrado.ts";
import { guardarCertificado } from "../lib/ecf-emision.ts";
import { cargarSet, casosDelSet } from "../lib/ecf-set-db.ts";
import { consultarSet, enviarGrupo, grupoDe, grupoPendiente } from "../lib/ecf-set-envio.ts";

process.env.ECF_LLAVE = nuevaLlave();

function p12(clave) {
  const k = forge.pki.rsa.generateKeyPair(2048), c = forge.pki.createCertificate();
  c.publicKey = k.publicKey; c.serialNumber = "0D"; c.validity.notBefore = new Date("2026-01-01"); c.validity.notAfter = new Date("2028-01-01");
  c.setSubject([{ name: "commonName", value: "FIRMANTE" }]); c.setIssuer([{ name: "commonName", value: "CA de prueba" }]);
  c.sign(k.privateKey, forge.md.sha256.create());
  return Buffer.from(forge.asn1.toDer(forge.pkcs12.toPkcs12Asn1(k.privateKey, [c], clave, { algorithm: "3des" })).getBytes(), "binary");
}
const P12 = p12("c");
leerP12(P12, "c");

const marca = Date.now();
const RNC = `6${String(marca).slice(-8)}`;

async function excel() {
  const l = new ExcelJS.Workbook();
  const fila = (tipo, encf, monto, extra = {}) => ({
    CasoPrueba: `${RNC}${encf}`, Version: "1.0", TipoeCF: tipo, ENCF: encf, TipoPago: "1", TipoIngresos: "01", RNCEmisor: RNC, RazonSocialEmisor: "EMPRESA", DireccionEmisor: "CALLE 1",
    FechaEmision: "01-04-2020", RazonSocialComprador: "COMPRADOR", RNCComprador: "131880681", MontoTotal: monto,
    "NumeroLinea[1]": "1", "IndicadorFacturacion[1]": "1", "NombreItem[1]": "Servicio", "IndicadorBienoServicio[1]": "2", "CantidadItem[1]": "1", "PrecioUnitarioItem[1]": monto, "MontoItem[1]": monto, ...extra,
  });
  const ecf = [fila("31", "E310000000001", "1000.00"), fila("34", "E340000000001", "500.00", { NCFModificado: "E310000000001" }), fila("32", "E320000000012", "40000.00")];
  const rfce = [{ CasoPrueba: `${RNC}E320000000012`, Version: "1.0", TipoeCF: "32", ENCF: "E320000000012", TipoIngresos: "01", TipoPago: "1", RNCEmisor: RNC, RazonSocialEmisor: "EMPRESA",
    FechaEmision: "01-04-2020", MontoTotal: "40000.00" }];
  for (const [nombre, filas] of [["ECF", ecf], ["RFCE", rfce]]) {
    const h = l.addWorksheet(nombre); const c = [...new Set(filas.flatMap((f) => Object.keys(f)))];
    h.addRow(c); for (const f of filas) h.addRow(c.map((k) => f[k] ?? "#e"));
  }
  return new Uint8Array(await l.xlsx.writeBuffer());
}

// La DGII simulada. `reglas` decide qué pasa con cada e-NCF.
function dgii(reglas = {}) {
  const llamadas = [];
  const pedir = async (url, init) => {
    const u = new URL(url);
    const f = init.body instanceof FormData ? init.body.get("xml") : null;
    const archivo = f?.name ?? "";
    const encf = /(E\d{12})\.xml$/.exec(archivo)?.[1];
    llamadas.push(`${init.method} ${u.host}${u.pathname.toLowerCase()}${u.search ? "?" + u.search.slice(1, 8) : ""}`);
    if (u.pathname.endsWith("/autenticacion/semilla")) return new Response(`<SemillaModel><valor>abc</valor><fecha>2026-12-22T10:00:00Z</fecha></SemillaModel>`);
    if (u.pathname.endsWith("/validarsemilla")) return Response.json({ token: "TOKEN", expira: "2026-12-22T11:00:00Z" });
    if (u.host === "fc.dgii.gov.do") {
      if (reglas[encf] === "red") throw Object.assign(new Error("x"), { cause: { code: "ECONNRESET" } });
      return Response.json(reglas[encf] === "rechazar" ? { estado: "Rechazado", mensajes: [{ codigo: 1, valor: "Código de seguridad no coincide" }] } : { estado: "Aceptado", mensajes: [] });
    }
    if (u.pathname.endsWith("/facturaselectronicas")) {
      if (reglas[encf] === "red") throw Object.assign(new Error("x"), { cause: { code: "ECONNRESET" } });
      return Response.json({ trackId: `TR-${encf}` });
    }
    if (u.pathname.endsWith("/consultas/estado")) {
      const t = u.searchParams.get("trackid").slice(3);
      const r = reglas[t];
      if (r === "rechazar") return Response.json({ estado: "Rechazado", codigo: 2, mensajes: [{ codigo: 613, valor: "Monto no cuadra" }] });
      if (r === "proceso") return Response.json({ estado: "En proceso", codigo: 3, mensajes: [] });
      return Response.json({ estado: "Aceptado", codigo: 1, mensajes: [] });
    }
    return new Response("no", { status: 404 });
  };
  return { pedir, llamadas, reglas };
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
const estados = async () => Object.fromEntries((await leer((tx) => casosDelSet(tx))).map((c) => [`${c.clase}:${c.encf}`, c.estado]));

before(async () => {
  if (!sql) return;
  [{ id: usuario }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`env-${marca}@x.do`}, 'Env', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma Env ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, firma_id, rnc) VALUES ('Envío de prueba SRL', ${firma}, ${RNC}) RETURNING id`;
  await leer((tx) => guardarCertificado(tx, { empresaId: empresa, usuarioId: usuario, bytes: P12, clave: "c", hoy: "2026-12-22", principal: true }));
  const datos = await excel();
  await leer((tx) => cargarSet(tx, { empresaId: empresa, usuarioId: usuario, datos, ahora: new Date() }));
});
after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${usuario}`;
  } finally { await sql.end(); }
});

test("grupos: a cuál pertenece cada caso", () => {
  assert.equal(grupoDe({ clase: "ecf", tipo: "31", monto_total: "10.00" }), 1);
  assert.equal(grupoDe({ clase: "ecf", tipo: "32", monto_total: "250000.00" }), 1);
  assert.equal(grupoDe({ clase: "ecf", tipo: "32", monto_total: "249999.99" }), 4);
  assert.equal(grupoDe({ clase: "ecf", tipo: "34", monto_total: "0.00" }), 2);
  assert.equal(grupoDe({ clase: "rfce", tipo: "32", monto_total: "10.00" }), 3);
});

test("el orden de la DGII: cada grupo espera a que el anterior esté aceptado", conBase, async () => {
  const sim = dgii({ E340000000001: "rechazar" });
  const o = { pedir: sim.pedir, tiempo: 5000 };
  const d = { empresaId: empresa, usuarioId: usuario };

  const r1 = await leer((tx) => enviarGrupo(tx, d, o));
  assert.deepEqual([r1.grupo, r1.enviados, r1.aceptados], [1, 1, 1]);
  assert.ok(sim.llamadas.some((l) => l.includes("recepcion/api/facturaselectronicas")));
  assert.ok(sim.llamadas.some((l) => l.includes("/certecf/")), "usa los servicios de certificación");
  assert.ok(!sim.llamadas.some((l) => l.includes("fc.dgii")), "los resúmenes esperan");

  const r2 = await leer((tx) => enviarGrupo(tx, d, o));
  assert.deepEqual([r2.grupo, r2.rechazados, r2.aceptados], [2, 1, 0]);
  const [nota] = (await leer((tx) => casosDelSet(tx))).filter((c) => c.tipo === "34");
  assert.equal(nota.estado, "rechazado");
  assert.match(nota.mensaje, /Monto no cuadra/);

  // Sigue en el grupo 2 hasta que se acepte: los resúmenes no salen.
  const r2b = await leer((tx) => enviarGrupo(tx, d, o));
  assert.equal(r2b.grupo, 2);
  assert.ok(!sim.llamadas.some((l) => l.includes("fc.dgii")));

  sim.reglas.E340000000001 = "ok";
  const r2c = await leer((tx) => enviarGrupo(tx, d, o));
  assert.deepEqual([r2c.grupo, r2c.aceptados], [2, 1]);

  const r3 = await leer((tx) => enviarGrupo(tx, d, o));
  assert.deepEqual([r3.grupo, r3.aceptados], [3, 1]);
  assert.ok(sim.llamadas.some((l) => l.includes("fc.dgii.gov.do/certecf/recepcionfc")));

  const fin = await leer((tx) => enviarGrupo(tx, d, o));
  assert.equal(fin.grupo, null);
  assert.match(fin.aviso, /facturas de consumo íntegras/);
  const e = await estados();
  assert.equal(e["ecf:E320000000012"], "generado", "la factura íntegra menor a RD$250,000 se carga en el portal, no se envía aquí");
  assert.equal(grupoPendiente(await leer((tx) => casosDelSet(tx))), null);
});

test("un corte de conexión deja el caso con error y se reintenta; lo que queda en proceso se consulta después", conBase, async () => {
  await sql`UPDATE ecf_set_pruebas SET estado = 'generado', track_id = NULL, mensaje = NULL WHERE empresa_id = ${empresa}`;
  const d = { empresaId: empresa, usuarioId: usuario };
  const sim = dgii({ E310000000001: "red" });
  const o = { pedir: sim.pedir, tiempo: 5000 };
  const r = await leer((tx) => enviarGrupo(tx, d, o));
  assert.deepEqual([r.grupo, r.errores, r.aceptados], [1, 1, 0]);
  assert.equal((await estados())["ecf:E310000000001"], "error");
  const [c] = (await leer((tx) => casosDelSet(tx))).filter((x) => x.tipo === "31");
  assert.match(c.mensaje, /no aceptó la conexión/);

  sim.reglas.E310000000001 = "proceso";
  const r2 = await leer((tx) => enviarGrupo(tx, d, o));
  assert.deepEqual([r2.grupo, r2.enProceso, r2.errores], [1, 1, 0]);
  assert.equal((await estados())["ecf:E310000000001"], "enviado");
  assert.equal(await leer((tx) => consultarSet(tx, d, o)), 1, "sigue en proceso");

  sim.reglas.E310000000001 = "ok";
  assert.equal(await leer((tx) => consultarSet(tx, d, o)), 0);
  assert.equal((await estados())["ecf:E310000000001"], "aceptado");
  const [ok] = (await leer((tx) => casosDelSet(tx))).filter((x) => x.tipo === "31");
  assert.equal(ok.track_id, "TR-E310000000001");
});

test("sin set cargado no hay qué enviar", conBase, async () => {
  await sql`DELETE FROM ecf_set_pruebas WHERE empresa_id = ${empresa}`;
  await assert.rejects(leer((tx) => enviarGrupo(tx, { empresaId: empresa, usuarioId: usuario }, { pedir: dgii().pedir })), /carga el Excel/);
});
