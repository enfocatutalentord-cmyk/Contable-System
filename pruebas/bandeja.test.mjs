// Reconstrucción 10a: la bandeja de envíos. Lo terminado aparece, y al enviarlo (por WhatsApp o por correo) sale de la lista.
// Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
const hoy = "2026-12-09";
let ana, firma, empresa, bandeja, md, notificacion, solicitud;
const leer = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${empresa}, true)`;
  await tx`SELECT set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const lista = () => leer((tx) => bandeja.porEnviarDe(tx, { empresaId: empresa, firmaId: firma, hoy, propia: false }));
const enviar = (clave, ref, destino, correo = null) => leer((tx) => md.registrarEnvio(tx, {
  empresaId: empresa, usuarioId: ana, clave, nombre: "Aviso de prueba", texto: "Hola", destino, telefono: null, correo, ref, enlace: null, token: null,
}));

before(async () => {
  if (!sql) return;
  bandeja = await import("../lib/bandeja.ts");
  md = await import("../lib/mensajes-db.ts");
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-bandeja-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma bandeja ${marca}`}) RETURNING id`;
  [{ id: empresa }] = await sql`INSERT INTO empresas (nombre, rnc, firma_id, correo) VALUES ('Cliente Bandeja SRL', '130000123', ${firma}, 'ficha@cliente.do') RETURNING id`;
  [{ id: notificacion }] = await leer((tx) => tx`
    INSERT INTO notificaciones_pago (empresa_id, tipo, periodo, concepto, monto, fecha_limite, creado_por)
    VALUES (${empresa}, 'tss', '202611', 'TSS de noviembre', 1500, '2026-12-15', ${ana}) RETURNING id`);
  [{ id: solicitud }] = await leer((tx) => tx`
    INSERT INTO solicitudes (empresa_id, origen, tipo, descripcion, creado_por) VALUES (${empresa}, 'whatsapp', 'requerimiento', 'Carta para el banco', ${ana}) RETURNING id`);
  await leer((tx) => tx`INSERT INTO requisitos_solicitud (empresa_id, solicitud_id, texto, obligatorio, orden) VALUES (${empresa}, ${solicitud}, 'Cédula', true, 1)`);
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    const { db } = await import("../lib/db.ts");
    await db().end();
  }
});

test("en la bandeja sale la notificación por enviar y lo que falta pedirle al cliente", conBase, async () => {
  const l = await lista();
  assert.deepEqual(l.map((x) => [x.grupo, x.texto]), [["pago", "TSS de noviembre"], ["pedido", "Carta para el banco"]]);
  assert.equal(l[0].clave, "notificacion_tss");
  assert.match(l[1].detalle, /Falta 1 requisito · todavía no se le ha pedido/);
});

test("el correo sale de la ficha cuando no hay contacto", conBase, async () => {
  assert.equal(await leer((tx) => md.correoDe(tx, empresa, null)), "ficha@cliente.do");
});

test("enviada por correo, la notificación sale de la bandeja y queda en la bitácora como correo", conBase, async () => {
  await enviar("notificacion_tss", { tipo: "notificacion", id: notificacion }, "correo", "ficha@cliente.do");
  assert.deepEqual((await lista()).map((x) => x.grupo), ["pedido"]);
  const [g] = await leer((tx) => tx`SELECT descripcion FROM gestiones WHERE origen = 'mensaje' AND empresa_id = ${empresa}`);
  assert.equal(g.descripcion, "Correo: Aviso de prueba (a ficha@cliente.do)");
});

test("lo pedido deja de salir y vuelve si pasan tres días laborables sin respuesta", conBase, async () => {
  const envio = await enviar("requisitos_servicio", { tipo: "pedido", id: solicitud }, "elegir");
  await sql`UPDATE mensajes_enviados SET enviado_en = '2026-12-09T15:00:00Z' WHERE id = ${envio}`;
  assert.deepEqual(await lista(), []);
  const despues = await leer((tx) => bandeja.porEnviarDe(tx, { empresaId: empresa, firmaId: firma, hoy: "2026-12-21", propia: false }));
  assert.match(despues[0].detalle, /se le pidió el 09\/12\/2026 y no ha respondido/);
});

test("la empresa que factura también se puede leer con los permisos de la aplicación", conBase, async () => {
  const l = await leer((tx) => bandeja.porEnviarDe(tx, { empresaId: empresa, firmaId: firma, hoy, propia: true }));
  assert.ok(Array.isArray(l));
});

test("lo enviado hoy se lista con quién y por dónde", conBase, async () => {
  const hoyReal = (await sql`SELECT to_char(now() AT TIME ZONE 'America/Santo_Domingo', 'YYYY-MM-DD') AS d`)[0].d;
  const l = await bandeja.enviadosHoy(sql, [empresa], ana, hoyReal);
  assert.ok(l.some((x) => x.destino === "correo" && x.quien === "Ana" && x.mio));
});

test("el historial de enviados trae el comprobante: cuándo, quién, por dónde y a quién, y filtra por medio y fecha", conBase, async () => {
  const todos = { desde: null, hasta: null, medio: "" };
  const l = await leer((tx) => bandeja.enviadosDe(tx, empresa, todos));
  const correo = l.find((x) => x.medio === "correo");
  assert.deepEqual([correo.destino, correo.quien, correo.salio], ["ficha@cliente.do", "Ana", true]);
  assert.match(correo.hora, /^\d\d:\d\d:\d\d (AM|PM)$/);
  assert.ok(l.some((x) => x.medio === "whatsapp"));
  assert.ok((await leer((tx) => bandeja.enviadosDe(tx, empresa, { ...todos, medio: "correo" }))).every((x) => x.medio === "correo"));
  assert.deepEqual(await leer((tx) => bandeja.enviadosDe(tx, empresa, { ...todos, hasta: "2020-01-01" })), []);
});
