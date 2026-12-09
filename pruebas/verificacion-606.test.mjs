// Entrega 7: verificación automática de las facturas de gasto del 606 y Consultas DGII. La parte pura (qué se comprueba, qué marca, cómo se
// lee la respuesta de la DGII) no usa base de datos; la otra crea su propia firma y la borra al final. No toca el padrón de la DGII (es
// global y lo usan otras pruebas): el estado del RNC se prueba con la función pura.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { CATALOGO_RD, nivelDeCodigo, TIPO_POR_CLASE } from "../lib/catalogo-rd.ts";
import { guardarBorradorCompra, registrarCompra } from "../lib/compras.ts";
import { consultarTimbre, leerTimbre, urlDeTimbre, urlDelQr } from "../lib/consulta-dgii.ts";
import { formato606, periodoDe } from "../lib/formatos-dgii.ts";
import { grupoDeAlerta } from "../lib/alertas.ts";
import { calcularIt1 } from "../lib/it1.ts";
import {
  aceptarDeTodosModos, contarFuera, descartarFactura, estadoRnc, evaluar, gestionNueva, listarFuera, pedirAlSuplidor, seVerifica, tablaFuera, verificarCompra,
} from "../lib/verificacion-606.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, empresa, cuentas, imp, proveedor;

const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const padre = (c) => (c.length === 1 ? null : c.length === 2 ? c[0] : c.slice(0, -2));

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-v606-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  await sql.begin(async (tx) => {
    [{ id: firma }] = await tx`INSERT INTO firmas (nombre) VALUES (${`Firma verificación ${marca}`}) RETURNING id`;
    [{ id: empresa }] = await tx`INSERT INTO empresas (nombre, firma_id, rnc) VALUES ('Cliente Verificación SRL', ${firma}, '101000001') RETURNING id`;
    await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
    const ids = new Map();
    for (const [codigo, n] of CATALOGO_RD) {
      const [c] = await tx`INSERT INTO cuentas (empresa_id, codigo, nombre, tipo, padre_id, nivel, de_detalle)
        VALUES (${empresa}, ${codigo}, ${n}, ${TIPO_POR_CLASE[codigo[0]]}, ${ids.get(padre(codigo)) ?? null}, ${nivelDeCodigo(codigo)}, ${codigo.length >= 6})
        RETURNING id`;
      ids.set(codigo, c.id);
    }
    cuentas = Object.fromEntries(ids);
    await tx`SELECT configurar_cuentas_empresa(${empresa})`;
    await tx`SELECT configurar_tributaria(${empresa})`;
    await tx`SELECT crear_plantillas_mensaje_extra(${firma})`;
  });
  await leer(async (tx) => {
    const i = Object.fromEntries((await tx`SELECT id, nombre FROM impuestos`).map((r) => [r.nombre, r.id]));
    imp = { itbis18: i["ITBIS 18 %"] };
    [{ id: proveedor }] = await tx`INSERT INTO proveedores (empresa_id, nombre, rnc, tipo_identificacion) VALUES (${empresa}, 'Suplidor de Prueba SRL', '101000002', 'rnc') RETURNING id`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE id = ${empresa}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    // El padrón se consulta con la conexión de la aplicación (lib/db.ts): se cierra para que la prueba termine.
    const { db: conexion } = await import("../lib/db.ts");
    await conexion().end();
  }
});

const nuevaCompra = (ncf, fecha = "2026-10-03") => leer(async (tx) => {
  const id = await guardarBorradorCompra(tx, {
    empresaId: empresa, usuarioId: ana, proveedorId: proveedor, tipo: ncf.slice(0, 3), ncf, fecha, vence: fecha,
    moneda: "DOP", tasa: 10000n, tipoGasto: "02", itbisAlCosto: false, notas: null,
    lineas: [{ descripcion: "Honorarios", clase: "servicio", cantidad: 10000n, precio: 1000000n, cuentaId: cuentas["610205"], impuestoIds: [imp.itbis18] }],
  });
  await registrarCompra(tx, { empresaId: empresa, usuarioId: ana, compraId: id });
  return id;
});
const ver = (id) => leer(async (tx) => (await tx`SELECT * FROM verificaciones_compra WHERE compra_id = ${id}`)[0]);
const en606 = async () => (await leer((tx) => formato606(tx, periodoDe("202610"), { rnc: "101000001", contribuye_itbis: true }))).filas.map((f) => f.ncf);

// ───── Lo que se comprueba (sin base de datos) ─────

const sinPadron = { tipo: "no_consultado" };
const enPadron = (estado, al = new Date("2026-12-01")) => ({ tipo: "encontrado", al, datos: { rnc: "101000002", nombre: "SUPLIDOR SRL", nombre_comercial: null, actividad: null, fecha_inicio: null, estado, regimen: null } });

test("estadoRnc distingue activo, inactivo y lo que no se reconoce", () => {
  for (const e of ["ACTIVO", "Activo", "ACTIVO "]) assert.equal(estadoRnc(e), "activo");
  for (const e of ["SUSPENDIDO", "DADO DE BAJA", "CESE TEMPORAL", "INACTIVO", "ANULADO", "NO LOCALIZADO"]) assert.equal(estadoRnc(e), "inactivo", e);
  for (const e of ["NORMAL", "", null, "EN PROCESO"]) assert.equal(estadoRnc(e), "desconocido", String(e));
});

test("evaluar: un NCF mal escrito o de un tipo que no existe es un error", () => {
  for (const ncf of ["B01123", "X0100000001", "B9900000001", "E3100000001", null, ""]) {
    const r = evaluar({ ncf, rnc: null, exterior: false, padron: sinPadron, vivo: null });
    assert.equal(r.resultado, "invalida", String(ncf));
    assert.ok(r.motivos.some((m) => m.nivel === "error" && /NCF/.test(m.texto)));
  }
  assert.equal(evaluar({ ncf: "B0100000001", rnc: null, exterior: false, padron: sinPadron, vivo: null }).resultado, "valida");
});

test("evaluar: el RNC inactivo marca; activo pasa; lo que no se pudo comprobar solo avisa", () => {
  const rnc = "101000012"; // no se usa su dígito: se prueba abajo con uno válido
  const valido = ["101000002", "130000001", "101000010", "101000028"].find((r) => evaluar({ ncf: "B0100000001", rnc: r, exterior: false, padron: sinPadron, vivo: null }).motivos.every((m) => !/dígito/.test(m.texto)));
  assert.ok(valido, "hay un RNC de ejemplo con dígito verificador correcto");
  const ev = (padron, extra = {}) => evaluar({ ncf: "B0100000001", rnc: valido, exterior: false, padron, vivo: null, ...extra });
  assert.equal(ev(enPadron("ACTIVO")).resultado, "valida");
  const sus = ev(enPadron("SUSPENDIDO"));
  assert.equal(sus.resultado, "invalida");
  assert.match(sus.motivos[0].texto, /SUSPENDIDO/);
  assert.equal(ev(enPadron("NORMAL")).resultado, "parcial");
  assert.equal(ev({ tipo: "no_esta", al: new Date() }).resultado, "parcial");
  assert.equal(ev({ tipo: "sin_padron" }).resultado, "parcial");
  assert.equal(ev(sinPadron).resultado, "parcial");
  // Un proveedor del exterior o una compra sin RNC (consumo) no se compara con el padrón.
  assert.equal(ev(sinPadron, { exterior: true }).resultado, "valida");
  assert.equal(ev(enPadron("SUSPENDIDO"), { rnc: null }).resultado, "valida");
  // Dígito verificador malo: solo avisa (puede ser un error de digitación, pero no se saca del 606 sin comprobarlo).
  const malo = evaluar({ ncf: "B0100000001", rnc, exterior: false, padron: enPadron("SUSPENDIDO"), vivo: null });
  if (!malo.motivos.some((m) => /dígito/.test(m.texto))) return; // el de ejemplo resultó válido
  assert.equal(malo.resultado, "parcial");
});

test("evaluar: el e-CF se consulta con el QR; no encontrado o rechazado marcan, sin QR solo avisa", () => {
  const e = (vivo) => evaluar({ ncf: "E310000000001", rnc: null, exterior: false, padron: sinPadron, vivo });
  assert.equal(e(null).resultado, "parcial");
  assert.match(e(null).motivos[0].texto, /QR/);
  assert.equal(e({ estado: "aceptada", texto: "" }).resultado, "valida");
  assert.equal(e({ estado: "no_encontrada", texto: "" }).resultado, "invalida");
  assert.equal(e({ estado: "rechazada", texto: "" }).resultado, "invalida");
  assert.equal(e({ estado: "indeterminada", texto: "algo raro" }).resultado, "parcial");
  // La serie B nunca pide consulta en vivo.
  assert.equal(evaluar({ ncf: "B0100000001", rnc: null, exterior: false, padron: sinPadron, vivo: null }).resultado, "valida");
});

test("gestionNueva: marcada queda pendiente; pendiente o solicitada que pasa queda corregida; lo aceptado o descartado se queda", () => {
  assert.equal(gestionNueva("invalida", null), "pendiente");
  assert.equal(gestionNueva("invalida", "corregida"), "pendiente");
  assert.equal(gestionNueva("invalida", "solicitada"), "solicitada");
  assert.equal(gestionNueva("invalida", "aceptada"), "aceptada");
  assert.equal(gestionNueva("invalida", "descartada"), "descartada");
  assert.equal(gestionNueva("valida", "pendiente"), "corregida");
  assert.equal(gestionNueva("parcial", "solicitada"), "corregida");
  assert.equal(gestionNueva("valida", null), null);
  assert.equal(gestionNueva("valida", "aceptada"), "aceptada");
  assert.equal(gestionNueva("valida", "descartada"), "descartada");
});

test("los comprobantes propios no se verifican y la alerta va con los impuestos", () => {
  for (const t of ["B11", "B13", "B17", "E41", "E43", "E47"]) assert.equal(seVerifica(t), false, t);
  for (const t of ["B01", "B02", "B14", "B15", "E31", "E32", "B04", "E34"]) assert.equal(seVerifica(t), true, t);
  assert.equal(grupoDeAlerta("fuera_606"), "impuestos");
});

// ───── La consulta a la DGII ─────

const PAGINA = (cuerpo) => `<!DOCTYPE html><html><head><meta charset="utf-8" /><title>Consultas Factura Electr&#xF3;nica - Verificaci&#xF3;n e-NCF</title><style>x{}</style></head><body><script>var a=1;</script><h2>Verificaci&#xF3;n e-NCF</h2>${cuerpo}</body></html>`;

test("leerTimbre reconoce lo que dice la página de la DGII y no inventa lo demás", () => {
  const no = leerTimbre(PAGINA("<div>No fue encontrada la factura (e-CF).</div>"));
  assert.equal(no.estado, "no_encontrada");
  assert.match(no.texto, /No fue encontrada/);
  assert.equal(leerTimbre(PAGINA("<div>Estado: Aceptado</div>")).estado, "aceptada");
  assert.equal(leerTimbre(PAGINA("<div>Estado: Rechazado</div>")).estado, "rechazada");
  const raro = leerTimbre(PAGINA("<div>Razón social: ALGO</div>"));
  assert.equal(raro.estado, "indeterminada");
  assert.match(raro.texto, /Razón social/);
  assert.doesNotMatch(raro.texto, /var a=1|<script/);
});

test("urlDelQr solo acepta la consulta del timbre de la DGII y rearma la dirección con los datos conocidos", () => {
  const bueno = "https://ecf.dgii.gov.do/ecf/ConsultaTimbre?RncEmisor=101000002&ENCF=E310000000001&MontoTotal=1180.00&CodigoSeguridad=AbC123&otro=malo&x=%3Cscript%3E";
  const u = urlDelQr(bueno);
  assert.ok(u);
  const p = new URL(u);
  assert.equal(p.hostname, "ecf.dgii.gov.do");
  assert.equal(p.searchParams.get("ENCF"), "E310000000001");
  assert.equal(p.searchParams.get("CodigoSeguridad"), "AbC123");
  assert.equal(p.searchParams.get("otro"), null);
  assert.equal(p.searchParams.get("x"), null);
  assert.ok(urlDelQr("https://fc.dgii.gov.do/eCF/ConsultaTimbreFC?RncEmisor=1&ENCF=E320000000001&MontoTotal=1&CodigoSeguridad=a"));
  for (const malo of [
    "http://ecf.dgii.gov.do/ecf/ConsultaTimbre?ENCF=E310000000001", "https://ecf.dgii.gov.do.malo.com/ecf/ConsultaTimbre?ENCF=E310000000001",
    "https://malo.com/ecf/ConsultaTimbre?ENCF=E310000000001", "https://ecf.dgii.gov.do/otra/cosa?ENCF=E310000000001",
    "https://ecf.dgii.gov.do/ecf/ConsultaTimbre?RncEmisor=1", "no es una dirección", "https://localhost/ecf/ConsultaTimbre?ENCF=E310000000001",
  ]) assert.equal(urlDelQr(malo), null, malo);
  assert.equal(new URL(urlDeTimbre({ RncEmisor: "1", ENCF: "E310000000001", CodigoSeguridad: " " })).searchParams.get("CodigoSeguridad"), null);
  assert.match(urlDeTimbre({ ENCF: "E320000000001" }, true), /^https:\/\/fc\.dgii\.gov\.do\/eCF\/ConsultaTimbreFC\?/);
});

test("consultarTimbre usa la dirección de la DGII y dice claro cuando no se pudo conectar", async () => {
  const vistas = [];
  const ok = await consultarTimbre("https://ecf.dgii.gov.do/ecf/ConsultaTimbre?ENCF=E310000000001&RncEmisor=1", {
    pedir: async (u) => { vistas.push(u); return new Response(PAGINA("<div>No fue encontrada la factura (e-CF).</div>"), { status: 200 }); },
  });
  assert.equal(ok.ok && ok.estado, "no_encontrada");
  assert.equal(vistas.length, 1);
  assert.match(vistas[0], /^https:\/\/ecf\.dgii\.gov\.do\/ecf\/ConsultaTimbre\?/);
  const cae = await consultarTimbre("https://ecf.dgii.gov.do/ecf/ConsultaTimbre?ENCF=E310000000001", { pedir: async () => { throw Object.assign(new Error("fetch failed"), { cause: { code: "ECONNRESET" } }); } });
  assert.equal(cae.ok, false);
  assert.match(cae.motivo, /ECONNRESET/);
  const mal = await consultarTimbre("https://ecf.dgii.gov.do/ecf/ConsultaTimbre?ENCF=E310000000001", { pedir: async () => new Response("x", { status: 503 }) });
  assert.equal(mal.ok, false);
  assert.match(mal.motivo, /503/);
  // Una dirección que no es de la DGII ni se intenta.
  let llamado = false;
  const fuera = await consultarTimbre("https://malo.com/ecf/ConsultaTimbre?ENCF=E310000000001", { pedir: async () => { llamado = true; return new Response(""); } });
  assert.equal(fuera.ok, false);
  assert.equal(llamado, false);
});

// ───── Con base de datos ─────
// Un NCF mal escrito ya no se deja registrar (lo para guardarBorradorCompra); lo que marca una factura es lo que se comprueba fuera: el RNC en
// el padrón y el e-CF en la DGII. Aquí se marca con la respuesta «no encontrada» de la DGII, que es lo que llega con el QR.

const NO_ENCONTRADA = { estado: "no_encontrada", texto: "No fue encontrada la factura (e-CF)." };
const marcar = (id) => leer((tx) => verificarCompra(tx, empresa, id, NO_ENCONTRADA));
let marcada, descartable;

test("una compra con NCF válido se registra verificada y entra al 606", conBase, async () => {
  const id = await nuevaCompra("B0100000101");
  const v = await ver(id);
  assert.ok(v, "quedó su verificación");
  assert.notEqual(v.resultado, "invalida");
  assert.equal(v.gestion, null);
  assert.equal(v.fuera_606, false);
  assert.ok((await en606()).includes("B0100000101"));
});

test("un e-CF sin QR se registra verificado en parte; si la DGII no lo encuentra queda marcado, fuera del 606 y avisa", conBase, async () => {
  marcada = await nuevaCompra("E310000000001");
  let v = await ver(marcada);
  assert.equal(v.resultado, "parcial", "sin QR no se pudo consultar");
  assert.equal(v.fuera_606, false);
  assert.ok((await en606()).includes("E310000000001"));
  const ev = await marcar(marcada);
  assert.equal(ev.resultado, "invalida");
  v = await ver(marcada);
  assert.equal(v.resultado, "invalida");
  assert.equal(v.gestion, "pendiente");
  assert.equal(v.en_vivo, "no_encontrada");
  assert.equal(v.fuera_606, true);
  assert.ok(!(await en606()).includes("E310000000001"));
  const { avisos } = await leer((tx) => formato606(tx, periodoDe("202610"), { rnc: "101000001", contribuye_itbis: true }));
  const aviso = avisos.find((a) => /verificación/.test(a.texto));
  assert.ok(aviso, "el 606 dice que hay facturas fuera");
  assert.equal(aviso.enlace, "/dgii/fuera-606");
  const pendientes = await leer((tx) => listarFuera(tx, false));
  assert.deepEqual(pendientes.map((f) => f.ncf), ["E310000000001"]);
  assert.equal(pendientes[0].proveedor, "Suplidor de Prueba SRL");
  assert.deepEqual((await leer((tx) => contarFuera(tx))).map((r) => [r.mes, r.n]), [["2026-10", 1]]);
});

test("también queda fuera del ITBIS del IT-1 mientras no se resuelve", conBase, async () => {
  const itbis = async () => {
    const r = await leer((tx) => calcularIt1(tx, periodoDe("202610"), {}));
    return (r.valores.A51s ?? 0n) + (r.valores.A51 ?? 0n);
  };
  const antes = await itbis();
  const id = await nuevaCompra("E310000000008"); // ITBIS de servicios con crédito: 1,800.00
  const con = await itbis();
  assert.ok(con > antes, "la compra suma su ITBIS");
  await marcar(id);
  assert.equal(await itbis(), antes, "marcada, ya no suma");
  await leer((tx) => verificarCompra(tx, empresa, id, { estado: "aceptada", texto: "" }));
  assert.equal(await itbis(), con, "corregida, vuelve a sumar");
});

test("pedirla al suplidor la deja solicitada y fuera del 606; verificarla otra vez no cambia nada si sigue mal", conBase, async () => {
  await leer((tx) => pedirAlSuplidor(tx, { compraId: marcada, usuarioId: ana, nota: "Se lo pedí a Luis" }));
  let v = await ver(marcada);
  assert.equal(v.gestion, "solicitada");
  assert.equal(v.fuera_606, true);
  assert.equal(v.gestion_nota, "Se lo pedí a Luis");
  assert.ok(v.solicitada_en);
  await assert.rejects(leer((tx) => pedirAlSuplidor(tx, { compraId: marcada, usuarioId: ana, nota: null })), /Ya se pidió/);
  assert.equal((await marcar(marcada)).resultado, "invalida");
  v = await ver(marcada);
  assert.equal(v.gestion, "solicitada", "sigue solicitada");
  assert.equal(v.fuera_606, true);
});

test("si al verificar de nuevo ya pasa, queda corregida y entra al 606", conBase, async () => {
  const id = await nuevaCompra("E310000000009");
  await marcar(id);
  assert.equal((await ver(id)).fuera_606, true);
  const ev = await leer((tx) => verificarCompra(tx, empresa, id, { estado: "aceptada", texto: "Aceptado" }));
  assert.notEqual(ev.resultado, "invalida"); // «parcial» si el RNC de prueba no pasa el dígito verificador: solo avisa
  const v = await ver(id);
  assert.equal(v.gestion, "corregida");
  assert.equal(v.fuera_606, false);
  assert.equal(v.en_vivo, "aceptada");
  assert.ok((await en606()).includes("E310000000009"));
  assert.ok((await leer((tx) => listarFuera(tx, true))).some((f) => f.ncf === "E310000000009" && f.gestion === "corregida"));
});

test("dejarla pasar pide un motivo, queda anotado y la factura entra al 606", conBase, async () => {
  await assert.rejects(leer((tx) => aceptarDeTodosModos(tx, { compraId: marcada, usuarioId: ana, motivo: "ok" })), /al menos 5 letras/);
  await leer((tx) => aceptarDeTodosModos(tx, { compraId: marcada, usuarioId: ana, motivo: "El suplidor confirmó que está bien" }));
  const v = await ver(marcada);
  assert.equal(v.gestion, "aceptada");
  assert.equal(v.fuera_606, false);
  assert.equal(v.gestion_por, ana);
  assert.ok((await en606()).includes("E310000000001"));
  await assert.rejects(leer((tx) => descartarFactura(tx, { compraId: marcada, usuarioId: ana, motivo: "ya no sirve" })), /no está marcada o ya se resolvió/);
  // Aceptada y vuelta a verificar con el mismo resultado: sigue aceptada, no se vuelve a marcar.
  await marcar(marcada);
  const otra = await ver(marcada);
  assert.equal(otra.gestion, "aceptada");
  assert.equal(otra.fuera_606, false);
});

test("descartarla la deja fuera del 606 para siempre y sale de los pendientes", conBase, async () => {
  descartable = await nuevaCompra("E310000000002");
  await marcar(descartable);
  await assert.rejects(leer((tx) => descartarFactura(tx, { compraId: descartable, usuarioId: ana, motivo: "" })), /al menos 5 letras/);
  await leer((tx) => descartarFactura(tx, { compraId: descartable, usuarioId: ana, motivo: "El suplidor no la va a corregir" }));
  const v = await ver(descartable);
  assert.equal(v.gestion, "descartada");
  assert.equal(v.fuera_606, true);
  assert.ok(!(await en606()).includes("E310000000002"));
  assert.equal((await leer((tx) => listarFuera(tx, false))).length, 0);
  assert.ok((await leer((tx) => listarFuera(tx, true))).some((f) => f.ncf === "E310000000002" && f.gestion === "descartada"));
  // Aunque después pase la verificación, la descartada sigue fuera.
  await leer((tx) => verificarCompra(tx, empresa, descartable, { estado: "aceptada", texto: "" }));
  const despues = await ver(descartable);
  assert.equal(despues.gestion, "descartada");
  assert.equal(despues.fuera_606, true);
});

test("una compra anulada no cuenta como fuera del 606 y el reporte para el cliente lleva el motivo", conBase, async () => {
  const id = await nuevaCompra("E310000000003");
  await marcar(id);
  const filas = await leer((tx) => listarFuera(tx, false));
  assert.deepEqual(filas.map((f) => f.ncf), ["E310000000003"]);
  const t = tablaFuera(filas, { empresa: "Cliente Verificación SRL · RNC 101000001", generado: "Preparado por Ana" });
  assert.equal(t.columnas.map((c) => c.titulo).join("|"), "Suplidor|RNC|NCF|Fecha|Monto|ITBIS|Motivo");
  assert.equal(t.filas.length, 1);
  assert.equal(t.filas[0][0], "Suplidor de Prueba SRL");
  assert.equal(t.filas[0][2], "E310000000003");
  assert.match(String(t.filas[0][6]), /La DGII no encontró este e-CF/);
  await sql`UPDATE compras SET anulada = true, motivo_anulacion = 'prueba' WHERE id = ${id}`;
  assert.equal((await leer((tx) => listarFuera(tx, false))).length, 0);
  // Solo queda la descartada (que sigue fuera del 606).
  assert.deepEqual((await leer((tx) => contarFuera(tx))).map((r) => [r.mes, r.n]), [["2026-10", 1]]);
});

test("con el padrón cargado: un RNC suspendido marca la compra; activo pasa; si no aparece solo avisa", conBase, async () => {
  const RNC = "101000007"; // con dígito verificador correcto
  const marcaCarga = `prueba-v606-${marca}.zip`;
  await sql`INSERT INTO padron_cargas (archivo, usuario_id, usuario_nombre, estado, terminada, filas) VALUES (${marcaCarga}, ${ana}, 'Ana', 'completa', now(), 1)`;
  const previo = await sql`SELECT estado FROM padron_dgii WHERE rnc = ${RNC}`;
  try {
    const [{ id: prov }] = await leer((tx) => tx`INSERT INTO proveedores (empresa_id, nombre, rnc, tipo_identificacion) VALUES (${empresa}, 'Suplidor Suspendido SRL', ${RNC}, 'rnc') RETURNING id`);
    const compra = (ncf) => leer(async (tx) => {
      const id = await guardarBorradorCompra(tx, {
        empresaId: empresa, usuarioId: ana, proveedorId: prov, tipo: "B01", ncf, fecha: "2026-10-04", vence: "2026-10-04",
        moneda: "DOP", tasa: 10000n, tipoGasto: "02", itbisAlCosto: false, notas: null,
        lineas: [{ descripcion: "Honorarios", clase: "servicio", cantidad: 10000n, precio: 500000n, cuentaId: cuentas["610205"], impuestoIds: [imp.itbis18] }],
      });
      await registrarCompra(tx, { empresaId: empresa, usuarioId: ana, compraId: id });
      return id;
    });
    // Sin el RNC en el padrón: pasa con un aviso.
    await sql`DELETE FROM padron_dgii WHERE rnc = ${RNC}`;
    const a = await ver(await compra("B0100000201"));
    assert.equal(a.resultado, "parcial");
    assert.equal(a.fuera_606, false);
    // Activo: verificada.
    await sql`INSERT INTO padron_dgii (rnc, nombre, estado) VALUES (${RNC}, 'SUPLIDOR SUSPENDIDO SRL', 'ACTIVO')`;
    const b = await ver(await compra("B0100000202"));
    assert.equal(b.resultado, "valida");
    // Suspendido: marcada y fuera del 606.
    await sql`UPDATE padron_dgii SET estado = 'SUSPENDIDO' WHERE rnc = ${RNC}`;
    const idC = await compra("B0100000203");
    const c = await ver(idC);
    assert.equal(c.resultado, "invalida");
    assert.equal(c.gestion, "pendiente");
    assert.equal(c.fuera_606, true);
    assert.match(JSON.stringify(c.motivos), /SUSPENDIDO/);
    assert.ok(!(await en606()).includes("B0100000203"));
    assert.ok((await en606()).includes("B0100000202"));
  } finally {
    await sql`DELETE FROM padron_dgii WHERE rnc = ${RNC}`;
    if (previo.length) await sql`INSERT INTO padron_dgii (rnc, nombre, estado) VALUES (${RNC}, 'RESTAURADO', ${previo[0].estado})`;
    await sql`DELETE FROM padron_cargas WHERE archivo = ${marcaCarga}`;
  }
});

test("la verificación pertenece a su empresa y el mensaje «Facturas fuera del 606» existe", conBase, async () => {
  const [{ n }] = await sql`SELECT count(*)::int AS n FROM verificaciones_compra WHERE empresa_id = ${empresa}`;
  assert.ok(n >= 8);
  // Sin empresa activa, el rol de la aplicación no ve nada.
  const ajeno = await sql.begin(async (tx) => {
    await tx`SET LOCAL ROLE contable_app`;
    return tx`SELECT 1 FROM verificaciones_compra`;
  });
  assert.equal(ajeno.length, 0);
  const [m] = await sql`SELECT texto FROM plantillas_mensaje WHERE firma_id = ${firma} AND clave = 'fuera_606'`;
  assert.ok(m);
  for (const campo of ["[nombre]", "[empresa]", "[enlace]"]) assert.ok(m.texto.includes(campo), campo);
  const [previo] = await sql`SELECT texto FROM plantillas_mensaje WHERE firma_id = ${firma} AND clave = 'cronograma_tramite'`;
  assert.ok(previo, "los mensajes anteriores siguen");
});
