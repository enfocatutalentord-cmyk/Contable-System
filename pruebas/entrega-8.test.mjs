import assert from "node:assert/strict";
import { after, test } from "node:test";
import postgres from "postgres";
import { porEnviarDe } from "../lib/bandeja.ts";
import { conEmpresa, conUsuario, db } from "../lib/db.ts";
import { generarReporte } from "../lib/reporte-generar.ts";
import { generarTareas, marcarTarea, tareasDelMes } from "../lib/tareas.ts";
import { enCuadro } from "../lib/tareas.ts";
import { contar, resultadoDe } from "../lib/tareas-reporte.ts";
import { clientesDelMensaje, cuandoSale, enviarAutomaticos, programacionesDe, programar, tocaHoy } from "../lib/mensajes-programados.ts";
import { actividadesDelMes, tablaActividades, vaEnElReporte } from "../lib/reporte-mensual.ts";

const t = (desde, hasta, estado = "pendiente", responsable_id = "u") => ({ desde, hasta, estado, responsable_id });

test("cuadros de Tareas del mes: atrasadas, hoy, semana, en proceso, hechas y sin responsable", () => {
  const hoy = "2026-12-23"; // miércoles; la semana va del 21 al 27
  assert.equal(enCuadro(t("2026-12-01", "2026-12-10"), "atrasadas", hoy), true);
  assert.equal(enCuadro(t("2026-12-20", "2026-12-23"), "hoy", hoy), true);
  assert.equal(enCuadro(t("2026-12-27", "2026-12-28"), "semana", hoy), true);
  assert.equal(enCuadro(t("2026-12-28", "2026-12-30"), "semana", hoy), false);
  assert.equal(enCuadro(t("2026-12-01", "2026-12-10", "hecha"), "atrasadas", hoy), false);
  assert.equal(enCuadro(t("2026-12-01", "2026-12-10", "hecha"), "hechas", hoy), true);
  assert.equal(enCuadro(t("2026-12-28", "2026-12-30", "en_proceso"), "proceso", hoy), true);
  assert.equal(enCuadro(t("2026-12-28", "2026-12-30", "pendiente", null), "nadie", hoy), true);
});

test("reporte de tareas: a tiempo, tarde, atrasada y por vencer", () => {
  const hoy = "2026-12-23";
  const filas = [{ vence: "2026-12-10", hecha: "2026-12-10" }, { vence: "2026-12-10", hecha: "2026-12-11" }, { vence: "2026-12-10", hecha: null }, { vence: "2026-12-30", hecha: null }];
  assert.deepEqual(filas.map((f) => resultadoDe(f, hoy)), ["a_tiempo", "tarde", "atrasada", "por_vencer"]);
  assert.deepEqual(contar(filas, hoy), { total: 4, a_tiempo: 1, tarde: 1, atrasada: 1, por_vencer: 1 });
});

test("reporte mensual: los comentarios internos no van salvo que se marquen", () => {
  const interna = { clave: "g1", interna: true }, normal = { clave: "g2", interna: false };
  assert.equal(vaEnElReporte(interna, null), false);
  assert.equal(vaEnElReporte(normal, null), true);
  assert.equal(vaEnElReporte(interna, []), true);
  assert.equal(vaEnElReporte(normal, ["g2"]), false);
  const tabla = tablaActividades([{ clave: "g2", grupo: "tareas", fecha: "2026-12-10", que: "606", quien: "Ana" }], { empresa: "F", generado: "hoy" }, { cliente: "C", desde: "2026-10-01", hasta: "2026-12-31" });
  assert.deepEqual(tabla.filas, [["Tareas fijas del mes (1)", ""], ["10/12/2026 · Ana", "606"]]);
  assert.equal(typeof actividadesDelMes, "function");
});

test("mensajes: cuándo toca cada uno", () => {
  assert.equal(tocaHoy({ cuando: "semanal", dia: 1 }, "2026-12-21"), true); // lunes
  assert.equal(tocaHoy({ cuando: "semanal", dia: 1 }, "2026-12-22"), false);
  assert.equal(tocaHoy({ cuando: "mensual", dia: 31 }, "2026-11-30"), true); // mes corto: el último día
  assert.equal(tocaHoy({ cuando: "mensual", dia: 10 }, "2026-12-10"), true);
  assert.equal(tocaHoy({ cuando: "cumpleanos", dia: null }, "2026-12-22"), true);
  assert.equal(tocaHoy({ cuando: "al_emitir", dia: null }, "2026-12-22"), false);
  assert.equal(cuandoSale({ cuando: "semanal", dia: 1 }), "Cada lunes");
  assert.equal(cuandoSale({ cuando: "mensual", dia: 5 }), "Cada mes, el día 5");
});

const url = process.env.DATABASE_URL;
const conBase = { skip: !url && "sin DATABASE_URL" };

test("tarea fija → bitácora → reporte; mensaje automático por correo, con su falla avisada", conBase, async () => {
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  const marca = Date.now();
  const hoy = "2026-12-21"; // lunes
  const [{ id: usuario }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`e8-${marca}@x.do`}, 'Ana Ocho', 'x') RETURNING id`;
  const [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma ocho ${marca}`}) RETURNING id`;
  await sql`INSERT INTO miembros_firma (firma_id, usuario_id, administrador) VALUES (${firma}, ${usuario}, true)`;
  await sql`SELECT crear_plantillas_mensaje(${firma})`;
  const [{ id: conCorreo }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_cliente, correo) VALUES ('Con Correo SRL', ${firma}, 'iguala', 'cliente@x.do') RETURNING id`;
  const [{ id: sinCorreo }] = await sql`INSERT INTO empresas (nombre, firma_id, tipo_cliente) VALUES ('Sin Correo SRL', ${firma}, 'iguala') RETURNING id`;
  try {
    // Una tarea fija de un cliente se crea una vez y, hecha, entra al reporte del mes.
    await sql`INSERT INTO plantillas_tarea (firma_id, titulo, alcance, empresa_id, categoria, dia_desde, dia_hasta, responsable_id)
              VALUES (${firma}, 'Presentar ITBIS', 'cliente', ${conCorreo}, 'impuestos', 1, 20, ${usuario})`;
    const fijas = await db().begin(async (tx) => {
      await tx`SELECT set_config('app.usuario_id', ${usuario}, true)`;
      await generarTareas(tx, firma, "2026-12");
      await generarTareas(tx, firma, "2026-12");
      return tareasDelMes(tx, firma, "2026-12", "firma", false);
    });
    assert.equal(fijas.length, 1);
    await conUsuario(usuario, (tx) => marcarTarea(tx, { firmaId: firma, tareaId: fijas[0].id, hecha: true, usuarioId: usuario, hoy: "2026-12-15" }));
    // La gestión nace con la fecha de hoy de verdad; la prueba la deja en el mes del reporte.
    await sql`UPDATE gestiones SET fecha = '2026-12-15' WHERE empresa_id = ${conCorreo}`;
    assert.equal(await conEmpresa(conCorreo, (tx) => generarReporte(tx, conCorreo, "202612", usuario, hoy)), true);
    const [r] = await sql`SELECT estado, datos FROM reportes_mensuales WHERE empresa_id = ${conCorreo}`;
    assert.equal(r.estado, "aprobado");
    assert.match(JSON.stringify(r.datos.actividades), /Presentar ITBIS/);

    // El saludo de la semana: nace en manual para los de iguala; en automático sale por correo y el que no tiene correo falla y avisa.
    const saludo = (await programacionesDe(firma)).find((p) => p.clave === "saludo_lunes");
    assert.deepEqual([saludo.cuando, saludo.dia, saludo.grupo, saludo.modo], ["semanal", 1, "iguala", "manual"]);
    assert.equal((await clientesDelMensaje(saludo)).filter((c) => c.enGrupo).length, 2);
    await sql`UPDATE plantillas_mensaje SET modo = 'automatico', medio = 'correo', desde_fecha = '2026-12-01' WHERE id = ${saludo.id}`;
    assert.equal(await programar(firma, hoy), 2);
    assert.equal(await programar(firma, hoy), 0, "no repite");
    const enviados = [];
    const res = await enviarAutomaticos(firma, hoy, async (d) => (enviados.push(d), { ok: true }));
    assert.deepEqual(res, { enviados: 1, fallos: 1 });
    assert.equal(enviados[0].para, "cliente@x.do");
    const estados = await sql`SELECT empresa_id, estado, error FROM mensajes_programados WHERE firma_id = ${firma}`;
    assert.equal(estados.find((e) => e.empresa_id === conCorreo).estado, "enviado");
    assert.match(estados.find((e) => e.empresa_id === sinCorreo).error, /no tiene correo/);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM avisos_usuario WHERE usuario_id = ${usuario} AND titulo = 'Un mensaje automático no salió'`;
    assert.equal(n, 1);
    const pendientes = await conEmpresa(sinCorreo, (tx) => porEnviarDe(tx, { empresaId: sinCorreo, firmaId: firma, hoy, propia: false }));
    assert.match(pendientes.find((p) => p.grupo === "programado").detalle, /^No salió/);

    // Si el correo falla, no queda como enviado. Quitado del grupo, ya no le toca.
    await sql`UPDATE empresas SET correo = 'otro@x.do' WHERE id = ${sinCorreo}`;
    await sql`UPDATE mensajes_programados SET estado = 'pendiente' WHERE firma_id = ${firma} AND empresa_id = ${sinCorreo}`;
    assert.deepEqual(await enviarAutomaticos(firma, hoy, async () => ({ ok: false, error: "Gmail no respondió" })), { enviados: 0, fallos: 1 });
    const [{ m }] = await sql`SELECT count(*)::int AS m FROM mensajes_enviados WHERE empresa_id = ${sinCorreo}`;
    assert.equal(m, 0);
    await sql`INSERT INTO mensaje_clientes (plantilla_id, empresa_id, incluido) VALUES (${saludo.id}, ${sinCorreo}, false)`;
    assert.equal((await clientesDelMensaje(saludo)).filter((c) => c.enGrupo).length, 1);
  } finally {
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${usuario}`.catch(() => {});
    await sql.end();
  }
});

after(async () => { if (url) await db().end(); });
