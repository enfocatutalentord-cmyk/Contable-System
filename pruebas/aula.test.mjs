// Fase 3, entrega 16: asistencia, tareas, encuestas y certificados de un taller.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import postgres from "postgres";

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, propia, t, ins, aula, enc, cert, db, taller, edicion, maria, pedro, tarea;

const en = (fn) => sql.begin(async (tx) => {
  await tx`SELECT set_config('app.empresa_id', ${propia}, true), set_config('app.usuario_id', ${ana}, true)`;
  await tx`SET LOCAL ROLE contable_app`;
  return fn(tx);
});
const fd = (o) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(o)) for (const x of Array.isArray(v) ? v : [v]) f.append(k, x);
  return f;
};
const pdf = () => new File([Buffer.from("%PDF-1.4 trabajo")], "trabajo.pdf", { type: "application/pdf" });

before(async () => {
  if (!sql) return;
  const m = await import("../lib/empresas.ts");
  [t, ins, aula, enc, cert] = await Promise.all(["talleres", "talleres-inscripciones", "talleres-aula", "talleres-encuestas", "certificado"].map((x) => import(`../lib/${x}.ts`)));
  ({ db } = await import("../lib/db.ts"));
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`aula-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  firma = await db().begin((tx) => m.crearFirma(tx, { nombre: `Firma aula ${marca}`, rnc: null, usuarioId: ana }));
  propia = await m.crearEmpresa({ firmaId: firma, usuarioId: ana, ficha: m.leerFicha(fd({ nombre: "Empire Aula SRL" })) });
  await sql`UPDATE firmas SET empresa_propia_id = ${propia} WHERE id = ${firma}`;
  await en(async (tx) => {
    const [{ id: caja }] = await tx`SELECT id FROM cuentas WHERE codigo = '110101'`;
    taller = await t.guardarTaller(tx, propia, null, fd({ nombre: "Finanzas", sesiones: "2", cupo: "10", precio_base: "1000", descripcion_certificado: "Finanzas básicas" }));
    edicion = await t.crearEdicion(tx, propia, taller, fd({ fecha: ["2026-12-05", "2026-12-12"], cupo: "10", reserva: "0", modalidad: "virtual" }));
    const inscribir = async (nombre) => {
      const id = await ins.registrarInteresado(tx, propia, ana, fd({ nombre, edicion }));
      await ins.cobrarTaller(tx, { empresaId: propia, usuarioId: ana, inscripcionId: id, edicionId: edicion, precio: "", monto: "1000", fecha: "2026-12-01", forma: "efectivo", cuentaId: caja, referencia: null, comprobante: "SC", aLaEmpresa: false });
      return id;
    };
    maria = await inscribir("María Pérez");
    pedro = await inscribir("Pedro Gómez");
  });
});

after(async () => {
  if (!sql) return;
  try {
    await sql`UPDATE firmas SET empresa_propia_id = NULL WHERE id = ${firma}`;
    await sql`DELETE FROM empresas WHERE firma_id = ${firma}`;
    await sql`DELETE FROM firmas WHERE id = ${firma}`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

test("las fechas y el texto del certificado", async () => {
  const c = await import("../lib/certificado.ts");
  assert.equal(c.fechasEnPalabras(["2026-10-31", "2026-10-24"]), "24 y 31 de octubre de 2026");
  assert.equal(c.fechasEnPalabras(["2027-01-30", "2027-02-06"]), "30 de enero y 6 de febrero de 2027");
  assert.equal(c.fechasEnPalabras(["2026-12-26", "2027-01-02"]), "26 de diciembre de 2026 y 2 de enero de 2027");
  assert.equal(c.textoCertificado({ taller: "Finanzas", descripcion: "Lo básico.", fechas: ["2026-12-05"], lugar: "modalidad virtual" }).map((x) => x.t).join(""),
    "por haber completado satisfactoriamente el taller Finanzas: Lo básico, realizado el 5 de diciembre de 2026 en modalidad virtual.");
});

test("sin asistencia ni la tarea aprobada no hay certificado", conBase, async () => {
  await en(async (tx) => {
    await aula.marcarAsistencia(tx, propia, edicion, "2026-12-05", [maria, pedro]);
    await aula.marcarAsistencia(tx, propia, edicion, "2026-12-12", [maria]);
    await aula.guardarFormato(tx, propia, taller, null, fd({ nombre: "Plan de acción", puntos: "20" }));
    const [f] = await aula.formatosDe(tx, taller);
    await aula.asignarTarea(tx, propia, edicion, fd({ formato: f.id, entrega: "2030-01-01", requerida: "on" }));
    [tarea] = await aula.tareasDe(tx, { edicionId: edicion });
  });
  await assert.rejects(en((tx) => aula.marcarAsistencia(tx, propia, edicion, "2026-12-06", [])), /no es una sesión/);
  const antes = await en((tx) => aula.cumplimientoDe(tx, edicion, 75));
  assert.deepEqual([antes.get(maria).falta, antes.get(pedro).falta], ["Falta aprobar «Plan de acción»", "Le falta asistencia"]);
  await assert.rejects(en((tx) => cert.generarCertificado(tx, propia, edicion, maria)), /todavía no cumple/);
});

test("el trabajo se carga, se califica y con eso sale el certificado", conBase, async () => {
  await en((tx) => aula.cargarEntrega(tx, propia, tarea.id, maria, fd({ archivo: pdf() })));
  const [x] = await en((tx) => aula.entregasDe(tx, { edicionId: edicion }));
  assert.deepEqual([x.calificada, x.tarde], [false, false]);
  await assert.rejects(en((tx) => aula.calificar(tx, x.id, fd({ puntos: "25", aprobado: "si" }))), /de 0 a 20/);
  await en((tx) => aula.calificar(tx, x.id, fd({ puntos: "18", aprobado: "si", comentario: "Muy bien" })));
  const id = await en((tx) => cert.generarCertificado(tx, propia, edicion, maria));
  assert.equal(await en((tx) => cert.generarCertificado(tx, propia, edicion, maria)), id, "no se repite");
  const c = await en((tx) => cert.certificadoDe(tx, id));
  assert.deepEqual([c.nombre, c.lugar, c.descripcion, c.fechas.length], ["María Pérez", "modalidad virtual", "Finanzas básicas", 2]);
  const a = await en((tx) => cert.archivoDeCertificado(tx, id));
  assert.equal(Buffer.from(a.bytes).subarray(0, 4).toString(), "%PDF");
  const token = await en((tx) => cert.enlaceDeCertificado(tx, id));
  assert.equal((await cert.certificadoPublico(sql, token)).id, id);
  assert.equal(await cert.certificadoPublico(sql, "otro"), null);
});

test("en equipo: una entrega y la nota vale para todos", conBase, async () => {
  await en(async (tx) => {
    await aula.guardarFormato(tx, propia, taller, null, fd({ nombre: "Trabajo final", puntos: "10" }));
    const f = (await aula.formatosDe(tx, taller)).find((x) => x.nombre === "Trabajo final");
    await aula.asignarTarea(tx, propia, edicion, fd({ formato: f.id, entrega: "2026-01-01", en_equipo: "on" }));
    const equipo = (await aula.tareasDe(tx, { edicionId: edicion })).find((x) => x.en_equipo);
    await aula.formarEquipos(tx, propia, equipo.id, fd({ [`equipo_${maria}`]: "1", [`equipo_${pedro}`]: "1" }));
    await aula.cargarEntrega(tx, propia, equipo.id, "1", fd({ archivo: pdf() }));
    const entregas = await aula.entregasDe(tx, { edicionId: edicion });
    const equipos = await aula.equiposDe(tx, equipo.id);
    const de = [maria, pedro].map((p) => aula.entregaDe(equipo, p, entregas, equipos));
    assert.equal(de[0].id, de[1].id);
    assert.equal(de[0].tarde, true, "después de la fecha se marca");
  });
});

test("la encuesta: la letra que más se repite decide y el seguimiento queda en la agenda", conBase, async () => {
  await en((tx) => enc.guardarEncuesta(tx, propia, taller, {
    titulo: "¿Cómo manejas tu dinero?",
    preguntas: [1, 2, 3].map((n) => enc.limpiarPregunta(`Pregunta ${n}`, { A: "Sí", B: "No" })),
    resultados: [enc.limpiarResultado("b", "La Constructora", "Planifica.", "Llamar en una semana; Enviar guía")],
  }));
  const token = await en((tx) => enc.enlaceDeEncuesta(tx, propia, edicion, maria));
  await assert.rejects(db().begin((tx) => enc.responder(tx, token, ["A"])), /todas las preguntas/);
  const r = await db().begin((tx) => enc.responder(tx, token, ["B", "B", "A"]));
  assert.equal(r.nombre, "La Constructora");
  await assert.rejects(db().begin((tx) => enc.responder(tx, token, ["B", "B", "A"])), /ya fue respondida/);
  await assert.rejects(en((tx) => enc.enlaceDeEncuesta(tx, propia, edicion, maria)), /ya respondió/);
  const tareas = await sql`SELECT titulo, responsable_id FROM tareas WHERE firma_id = ${firma} AND comentario LIKE 'Encuesta de %' ORDER BY titulo`;
  assert.deepEqual(tareas.map((x) => [x.titulo, x.responsable_id]), [["Enviar guía · María Pérez", ana], ["Llamar en una semana · María Pérez", ana]]);
});
