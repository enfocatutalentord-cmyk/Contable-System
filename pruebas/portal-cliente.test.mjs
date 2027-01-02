// Fase 3, entrega 18b: la aplicación del cliente. Pedir cita en los espacios libres, firmar, ver facturas y avisar un pago.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";
import { turnos, HORARIO_BASE } from "../lib/horario-citas.ts";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let portal, db, conEmpresa, ventas, ana, clara, firma, propia, cliente, otroCliente, enlazado, caja, hoy;

const fd = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const pdf = () => ({ nombre: "voucher.pdf", bytes: new TextEncoder().encode("%PDF-1.4\nprueba\n%%EOF") });
const manana = (n) => new Date(Date.parse(`${hoy}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("los turnos van uno detrás de otro dentro del horario y saltan lo ocupado", () => {
  // 2027-01-08 es viernes: de 5:30 a 8:00 p. m. caben dos turnos de una hora.
  assert.deepEqual(turnos(HORARIO_BASE, "2027-01-08", 60, []), ["17:30", "18:30"]);
  assert.deepEqual(turnos(HORARIO_BASE, "2027-01-08", 60, [{ hora: "17:30", duracion: 30 }]), ["18:30"]);
  assert.deepEqual(turnos(HORARIO_BASE, "2027-01-10", 60, []), [], "el domingo no hay citas");
  assert.deepEqual(turnos(HORARIO_BASE, "2027-01-08", 60, [], [{ desde: "2027-01-01", hasta: "2027-01-31", motivo: null }]), []);
});

before(async () => {
  if (!sql) return;
  const m = await import("../lib/empresas.ts");
  portal = await import("../lib/portal-cliente.ts");
  ventas = await import("../lib/ventas.ts");
  hoy = (await import("../lib/montos.ts")).hoyISO();
  ({ db, conEmpresa } = await import("../lib/db.ts"));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`app-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: clara }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`app-cli-${marca}@x.do`}, 'Clara', 'x') RETURNING id`;
  firma = await db().begin((tx) => m.crearFirma(tx, { nombre: `Firma app ${marca}`, rnc: null, usuarioId: ana }));
  propia = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Empire App SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia}, citas_de = ${ana} WHERE id = ${firma}`;
  await sql`DELETE FROM horario_citas WHERE firma_id = ${firma}`;
  for (let dia = 0; dia < 7; dia++) await sql`INSERT INTO horario_citas (firma_id, dia, desde, hasta) VALUES (${firma}, ${dia}, '09:00', '11:00')`;
  cliente = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Cliente App SRL" })) });
  otroCliente = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Otro App SRL" })) });
  enlazado = await portal.clienteEnEmpire(cliente);
  await conEmpresa(propia, async (tx) => {
    [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ANY (${[ana, clara]})`;
  } finally {
    await sql.end();
    await db().end();
  }
});

const pedir = (empresaId, mas = {}) => portal.pedirCita({
  firmaId: firma, empresaId, usuarioId: clara, nombre: "Clara", hoy, fecha: manana(1), hora: "09:00", modalidad: "virtual", motivo: "Revisar mis impuestos", telefono: null, ...mas,
});

test("el cliente pide una cita: ocupa el espacio, avisa a quien la recibe y no se repite la hora", conBase, async () => {
  const antes = await portal.espaciosLibres(firma, hoy);
  assert.deepEqual(antes[0], { fecha: manana(1), horas: ["09:00", "10:00"] });
  await pedir(cliente);
  assert.deepEqual((await portal.espaciosLibres(firma, hoy))[0].horas, ["10:00"]);
  await assert.rejects(pedir(otroCliente), /ya no está libre/);
  await assert.rejects(pedir(cliente, { fecha: hoy }), /lista/);
  await assert.rejects(pedir(cliente, { hora: "09:30" }), /ya no está libre/);
  await assert.rejects(pedir(cliente, { motivo: " " }), /para qué/);
  const mias = await conEmpresa(cliente, (tx) => portal.misCitas(tx, hoy));
  assert.equal(mias.length, 1);
  assert.equal(mias[0].motivo, "Revisar mis impuestos");
  assert.equal((await conEmpresa(otroCliente, (tx) => portal.misCitas(tx, hoy))).length, 0, "cada quien ve las suyas");
  const [aviso] = await sql`SELECT titulo, texto FROM avisos_usuario WHERE firma_id = ${firma} AND usuario_id = ${ana} ORDER BY creado DESC LIMIT 1`;
  assert.equal(aviso.titulo, "Un cliente pidió una cita");
  assert.match(aviso.texto, /Cliente App SRL/);

  // No más de dos pendientes.
  await pedir(cliente, { fecha: manana(2) });
  await assert.rejects(pedir(cliente, { fecha: manana(3) }), /Ya tienes 2 citas/);

  // Cancelar libera el espacio; la de otro cliente no se puede.
  await assert.rejects(portal.cancelarMiCita(otroCliente, mias[0].id, hoy), /no se puede cancelar/);
  await portal.cancelarMiCita(cliente, mias[0].id, hoy);
  assert.deepEqual((await portal.espaciosLibres(firma, hoy))[0].horas, ["09:00", "10:00"]);
});

test("firmar: solo lo enviado y vigente, sin alargar el plazo", conBase, async () => {
  const { crearSolicitud, ponerEnlaceFirma } = await import("../lib/firma-digital.ts");
  const { PDFDocument } = await import("pdf-lib");
  const doc = await PDFDocument.create();
  doc.addPage();
  const bytes = await doc.save();
  const crear = (titulo) => conEmpresa(cliente, (tx) => crearSolicitud(tx, { empresaId: cliente, usuarioId: ana, titulo, origen: "subido", origenId: null, carpeta: "06", firmante: null, bytes }));
  const enviada = await crear("Contrato");
  await crear("Borrador sin enviar");
  await conEmpresa(cliente, (tx) => ponerEnlaceFirma(tx, { empresaId: cliente, solicitudId: enviada, token: "a".repeat(32), usuarioId: ana }));
  await sql`UPDATE solicitudes_firma SET vence = now() + interval '2 days' WHERE id = ${enviada}`;
  const lista = await conEmpresa(cliente, (tx) => portal.porFirmar(tx));
  assert.deepEqual(lista.map((s) => s.titulo), ["Contrato"]);
  const [{ vence: antes }] = await sql`SELECT vence FROM solicitudes_firma WHERE id = ${enviada}`;
  await conEmpresa(cliente, (tx) => portal.abrirParaFirmar(tx, { empresaId: cliente, solicitudId: enviada, usuarioId: clara, token: "b".repeat(32) }));
  const [{ vence, token_hash }] = await sql`SELECT vence, token_hash FROM solicitudes_firma WHERE id = ${enviada}`;
  assert.equal(vence.getTime(), antes.getTime(), "el plazo es el mismo");
  assert.ok(token_hash);
  await assert.rejects(conEmpresa(otroCliente, (tx) => portal.abrirParaFirmar(tx, { empresaId: otroCliente, solicitudId: enviada, usuarioId: clara, token: "c".repeat(32) })), /ya no se puede firmar/);
});

test("facturas y pago avisado: no toca la contabilidad hasta confirmarlo", conBase, async () => {
  assert.ok(enlazado, "la empresa del cliente está enlazada a su cliente de facturación");
  const factura = await conEmpresa(propia, async (tx) => {
    const [{ id: cuenta }] = await tx`SELECT id FROM cuentas WHERE codigo = '410101'`;
    const [{ id: exento }] = await tx`SELECT id FROM impuestos WHERE tipo IN ('exento', 'itbis') AND tasa = 0 ORDER BY (tipo = 'exento') DESC LIMIT 1`;
    const id = await ventas.guardarBorradorFactura(tx, {
      empresaId: propia, usuarioId: ana, clienteId: enlazado.clienteId, tipo: "SC", fecha: hoy, vence: hoy, moneda: "DOP", tasa: 10000n, notas: null,
      lineas: [{ servicioId: null, descripcion: "Iguala", cantidad: 10000n, precio: 500000n, cuentaId: cuenta, impuestoIds: [exento] }],
    });
    await ventas.emitir(tx, { empresaId: propia, usuarioId: ana, facturaId: id });
    return id;
  });
  const facturas = await conEmpresa(propia, (tx) => portal.misFacturas(tx, enlazado));
  assert.deepEqual(facturas.map((f) => [f.id, f.saldo]), [[factura, "5000.00"]]);
  const otro = await portal.clienteEnEmpire(otroCliente);
  assert.equal((await conEmpresa(propia, (tx) => portal.misFacturas(tx, otro))).length, 0);

  const avisar = (monto, mas = {}) => conEmpresa(propia, (tx) => portal.avisarPago(tx, enlazado, { usuarioId: clara, hoy, monto, fecha: hoy, referencia: "123", voucher: pdf(), ...mas }));
  await assert.rejects(avisar(600000n), /pendiente/i);
  await assert.rejects(avisar(100000n, { voucher: null }), /voucher/);
  await assert.rejects(avisar(100000n, { fecha: manana(1) }), /fecha/);
  await avisar(200000n);
  await avisar(100000n);
  const cobros = () => conEmpresa(propia, async (tx) => (await tx`SELECT count(*)::int AS n FROM cobros`)[0].n);
  assert.equal(await cobros(), 0, "avisar no registra nada");
  const [a, b] = await conEmpresa(propia, (tx) => portal.pagosPorConfirmar(tx));
  assert.equal(a.cliente, "Cliente App SRL");

  const resolver = (avisoId, que, mas = {}) => conEmpresa(propia, (tx) => portal.resolverPagoAvisado(tx, { empresaId: propia, usuarioId: ana, avisoId, que, forma: "transferencia", cuentaId: caja, ...mas }));
  const r = await resolver(a.id, "registrar");
  assert.ok(r.numero);
  assert.equal((await conEmpresa(propia, (tx) => portal.misFacturas(tx, enlazado)))[0].saldo, "3000.00");
  await assert.rejects(resolver(a.id, "registrar"), /ya se resolvió/);
  await assert.rejects(resolver(b.id, "rechazar"), /por qué/);
  await resolver(b.id, "rechazar", { motivo: "No aparece en el banco" });
  assert.equal(await cobros(), 1);
  const avisos = await conEmpresa(propia, (tx) => portal.misAvisosDePago(tx, enlazado));
  assert.deepEqual(avisos.map((x) => x.estado).sort(), ["confirmado", "rechazado"]);
});
