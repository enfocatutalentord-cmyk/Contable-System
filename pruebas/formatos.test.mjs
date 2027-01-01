// Rediseño por menú, entrega H: «Cargar formatos» (cualquier formato guardado como respaldo; un Word con espacios sirve de plantilla) y
// buscar al empleado por su cédula. Crea su propia firma y la borra al final.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { strToU8, zipSync } from "fflate";
import postgres from "postgres";
import { db } from "../lib/db.ts";
import { buscarPorCedula, soloDigitos } from "../lib/empleados.ts";
import {
  agregarTipo, cambiarActivoTipo, devolverFormato, ErrorFormato, formatoArchivo, formatoComoPlantilla, formatosDeFirma, formatosParaElegir, guardarFormatos, quitarFormato, renombrarTipo,
  tipoDeFormato, tiposDeFormato,
} from "../lib/formatos.ts";
import { armarMenus } from "../lib/menu.ts";
import { agregarCartasDeEjemplo } from "../lib/cartas-trabajo.ts";
import { cambiarTipoPlantilla, plantillasDeFirma } from "../lib/plantillas-documento.ts";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';
const docx = (texto) => zipSync({
  "[Content_Types].xml": strToU8('<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>'),
  "word/document.xml": strToU8(`<?xml version="1.0"?><w:document ${W}><w:body><w:p><w:r><w:t>${texto}</w:t></w:r></w:p></w:body></w:document>`),
});
const PDF = strToU8("%PDF-1.4 prueba");

test("se acepta lo de oficina por su contenido; un programa disfrazado no", () => {
  assert.equal(tipoDeFormato(PDF, "estado.pdf"), "application/pdf");
  assert.match(tipoDeFormato(docx("x"), "carta.docx"), /wordprocessingml/);
  assert.match(tipoDeFormato(docx("x"), "libro.XLSX"), /spreadsheetml/);
  assert.equal(tipoDeFormato(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]), "viejo.xls"), "application/vnd.ms-excel");
  assert.equal(tipoDeFormato(strToU8("a;b\n1;2"), "lista.csv"), "text/csv");
  assert.equal(tipoDeFormato(docx("x"), "cosa.zip"), null);
  assert.equal(tipoDeFormato(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3]), "programa.docx"), null);
  assert.equal(tipoDeFormato(new Uint8Array([0x4d, 0x5a, 0x90, 0, 3]), "programa.txt"), null, "con bytes nulos no es texto");
  assert.equal(tipoDeFormato(strToU8("hola"), "pagina.html"), null);
});

test("con la cédula completa sale el empleado; si no, dice por qué", () => {
  const lista = [{ nombre: "Ana", cedula: "402-2036492-1" }, { nombre: "Sin cédula", cedula: null }];
  assert.equal(soloDigitos("402-2036492-1"), "40220364921");
  assert.equal(buscarPorCedula(lista, "").aviso, null);
  assert.match(buscarPorCedula(lista, "402-20").aviso, /Sigue escribiendo/);
  assert.equal(buscarPorCedula(lista, "40220364921").empleado.nombre, "Ana");
  assert.match(buscarPorCedula(lista, "00112345678").aviso, /dígito verificador|no está en la ficha/);
  assert.match(buscarPorCedula(lista, "402203649211").aviso, /11 números/);
  assert.equal(buscarPorCedula(lista, "00000000000").empleado, null, "nunca toma al que no tiene cédula");
});

test("el menú «Documentos» lleva a generar y a las plantillas", () => {
  const m = armarMenus({ firmaId: "f", empresaId: null, admin: true, crearClientes: true, auditoria: true, pestanas: null, propias: [], pestanasPropia: null });
  const s = m.find((x) => x.clave === "documentos");
  const rutas = s.grupos.flatMap((g) => g.enlaces.map((e) => e.href));
  for (const r of ["/firma/f/plantillas", "/firma/f/plantillas/configuracion"]) assert.ok(rutas.includes(r), r);
});

const url = process.env.DATABASE_URL;
const sql = url ? postgres(url, { max: 1, onnotice: () => {} }) : null;
const conBase = { skip: !sql && "sin DATABASE_URL" };
const marca = Date.now();
let ana, firma, otra;

before(async () => {
  if (!sql) return;
  [{ id: ana }] = await sql`INSERT INTO usuarios (email, nombre, clave_hash) VALUES (${`ana-formatos-${marca}@x.do`}, 'Ana', 'x') RETURNING id`;
  [{ id: firma }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Firma formatos ${marca}`}) RETURNING id`;
  [{ id: otra }] = await sql`INSERT INTO firmas (nombre) VALUES (${`Otra formatos ${marca}`}) RETURNING id`;
});

after(async () => {
  if (!sql) return;
  try {
    await sql`DELETE FROM firmas WHERE id IN (${firma}, ${otra})`;
    await sql`DELETE FROM usuarios WHERE id = ${ana}`;
  } finally {
    await sql.end();
    await db().end();
  }
});

const tipoId = async (nombre, f = firma) => (await tiposDeFormato(f, true)).find((t) => t.nombre === nombre).id;
const guardar = async (d) => guardarFormatos(firma, ana, { tipoId: await tipoId("Cartas"), nombre: null, descripcion: null, ...d });

test("se guardan uno o varios, sin repetir el mismo archivo, y cada firma ve los suyos", conBase, async () => {
  assert.equal(await guardar({ nombre: "Carta de ingresos", archivos: [{ nombre: "ingresos.docx", bytes: docx("Hola {{nombre_empresa}}, {{gerente}}") }] }), 1);
  assert.equal(await guardar({ tipoId: await tipoId("Estados financieros"), archivos: [{ nombre: "balance 2026.pdf", bytes: PDF }, { nombre: "lista.csv", bytes: strToU8("a;b") }] }), 2);
  await assert.rejects(guardar({ archivos: [{ nombre: "otro.pdf", bytes: PDF }] }), /ya está guardado como «balance 2026»/);
  await assert.rejects(guardar({ tipoId: "nada", archivos: [{ nombre: "a.pdf", bytes: PDF }] }), /Elige el tipo/);
  await assert.rejects(guardar({ archivos: [] }), /Elige el archivo/);
  await assert.rejects(guardar({ archivos: [{ nombre: "x.exe", bytes: new Uint8Array([0x4d, 0x5a, 0]) }] }), /no se puede guardar/);
  await assert.rejects(guardar({ archivos: [{ nombre: "grande.pdf", bytes: new Uint8Array(25 * 1024 * 1024 + 1).fill(37) }] }), /25 MB/);

  const todos = await formatosDeFirma(firma);
  assert.deepEqual(todos.map((f) => [f.tipo_nombre, f.nombre, f.espacios]), [["Estados financieros", "balance 2026", 0], ["Estados financieros", "lista", 0], ["Cartas", "Carta de ingresos", 2]]);
  assert.equal((await formatosDeFirma(firma, { tipoId: await tipoId("Estados financieros") })).length, 2);
  assert.equal((await formatosDeFirma(firma, { texto: "INGRESOS" })).length, 1);
  assert.equal((await formatosDeFirma(firma, { texto: "%" })).length, 0, "el texto se busca tal cual");
  assert.equal((await formatosDeFirma(otra)).length, 0);
  assert.equal(await formatoArchivo(otra, todos[0].id), null, "otra firma no lo baja");
  assert.deepEqual((await formatoArchivo(firma, todos[0].id)).archivo, PDF);
});

test("quitar lo esconde y se puede devolver", conBase, async () => {
  const [pdf] = await formatosDeFirma(firma, { texto: "balance" });
  await quitarFormato(firma, ana, pdf.id);
  await assert.rejects(quitarFormato(firma, ana, pdf.id), /ya no está/);
  assert.equal((await formatosDeFirma(firma)).length, 2);
  assert.equal((await formatosDeFirma(firma, { quitados: true })).length, 1);
  // Mientras está quitado se puede volver a subir; entonces ya no se devuelve el viejo.
  await guardar({ tipoId: await tipoId("Estados financieros"), archivos: [{ nombre: "balance nuevo.pdf", bytes: PDF }] });
  await assert.rejects(devolverFormato(firma, pdf.id), /ya está guardado/);
  const [nuevo] = await formatosDeFirma(firma, { texto: "balance nuevo" });
  await quitarFormato(firma, ana, nuevo.id);
  await devolverFormato(firma, pdf.id);
  assert.equal((await formatosDeFirma(firma, { texto: "balance" })).length, 1);
});

test("un Word con espacios pasa a plantilla una sola vez", conBase, async () => {
  const [carta] = await formatosDeFirma(firma, { tipoId: await tipoId("Cartas") });
  await assert.rejects(formatoComoPlantilla(firma, ana, carta.id, { codigo: "1", carpeta: "06" }), /código/);
  const r = await formatoComoPlantilla(firma, ana, carta.id, { codigo: "ca", carpeta: "06" });
  assert.deepEqual(r.campos, ["nombre_empresa", "gerente"]);
  assert.deepEqual((await plantillasDeFirma(firma)).map((p) => [p.nombre, p.codigo]), [["Carta de ingresos", "CA"]]);
  assert.ok((await formatosDeFirma(firma, { tipoId: await tipoId("Cartas") }))[0].plantilla_id);
  await assert.rejects(formatoComoPlantilla(firma, ana, carta.id, { codigo: "CA", carpeta: "06" }), /ya es una plantilla/);
  const [lista] = await formatosDeFirma(firma, { texto: "lista" });
  await assert.rejects(formatoComoPlantilla(firma, ana, lista.id, { codigo: "CA", carpeta: "06" }), /no tiene espacios/);
});

// ───── 8b · Tipos de formato ─────

test("cada firma empieza con los tipos sugeridos y los formatos de antes quedaron en el que se llamaba igual", conBase, async () => {
  const tipos = await tiposDeFormato(otra);
  assert.deepEqual(tipos.map((t) => t.nombre), [
    "Estados financieros", "Levantamientos", "Cartas laborales", "Cartas comerciales", "Actas y estatutos", "Contratos y acuerdos",
    "Impuestos", "Laboral", "Auditoría", "Inventario", "Cartas", "Otros",
  ]);
  assert.equal((await tiposDeFormato(otra)).length, tipos.length, "pedirlos otra vez no los duplica");
  assert.notEqual(await tipoId("Cartas", firma), await tipoId("Cartas", otra), "son de cada firma");
});

test("agregar, cambiar el nombre y esconder un tipo: no se repiten y los formatos conservan el suyo", conBase, async () => {
  await agregarTipo(firma, "  Poderes   y autorizaciones ");
  await assert.rejects(agregarTipo(firma, "poderes y autorizaciones"), /Ya hay un tipo con ese nombre/);
  await assert.rejects(agregarTipo(firma, "X"), /2 a 60/);
  const id = await tipoId("Poderes y autorizaciones");
  await guardar({ tipoId: id, nombre: "Poder general", archivos: [{ nombre: "poder.pdf", bytes: new Uint8Array([...PDF, 7]) }] });
  await renombrarTipo(firma, id, "Poderes");
  await assert.rejects(renombrarTipo(firma, id, "Cartas"), /Ya hay un tipo/);
  await assert.rejects(renombrarTipo(otra, id, "Algo"), /no existe/, "otra firma no cambia el tipo");
  assert.equal((await formatosDeFirma(firma, { tipoId: id }))[0].tipo_nombre, "Poderes", "el formato sigue en su tipo con el nombre nuevo");
  // Escondido: no se ofrece para formatos nuevos, pero el que ya lo tenía lo conserva.
  await cambiarActivoTipo(firma, id, false);
  assert.ok(!(await tiposDeFormato(firma)).some((t) => t.id === id));
  assert.ok((await tiposDeFormato(firma, true)).some((t) => t.id === id && !t.activo));
  await assert.rejects(guardar({ tipoId: id, archivos: [{ nombre: "otro-poder.pdf", bytes: new Uint8Array([...PDF, 8]) }] }), /Elige el tipo/);
  assert.equal((await formatosDeFirma(firma, { tipoId: id })).length, 1);
  await cambiarActivoTipo(firma, id, true);
  assert.ok((await tiposDeFormato(firma)).some((t) => t.id === id && t.formatos === 1));
});

test("un tipo de otra firma no se acepta al guardar un formato", conBase, async () => {
  await assert.rejects(guardarFormatos(firma, ana, { tipoId: await tipoId("Otros", otra), nombre: null, descripcion: null, archivos: [{ nombre: "z.pdf", bytes: new Uint8Array([...PDF, 9]) }] }), ErrorFormato);
});

test("la plantilla hereda el tipo del formato y se puede cambiar; los selectores traen solo los tipos que se usan", conBase, async () => {
  const [carta] = await plantillasDeFirma(firma);
  assert.deepEqual([carta.tipo, carta.nombre], ["Cartas", "Carta de ingresos"], "nació de un formato de tipo «Cartas»");
  let { formatos, tipos } = await formatosParaElegir(firma);
  assert.deepEqual(formatos, [{ id: carta.id, nombre: "Carta de ingresos", tipoId: await tipoId("Cartas") }]);
  assert.deepEqual(tipos.map((t) => t.nombre), ["Cartas"]);
  await cambiarTipoPlantilla(firma, carta.id, await tipoId("Cartas comerciales"));
  assert.equal((await plantillasDeFirma(firma))[0].tipo, "Cartas comerciales");
  await assert.rejects(cambiarTipoPlantilla(firma, carta.id, await tipoId("Otros", otra)), /no existe/);
  await cambiarTipoPlantilla(firma, carta.id, null);
  assert.equal((await plantillasDeFirma(firma))[0].tipo, null, "sin tipo");
  ({ formatos, tipos } = await formatosParaElegir(firma));
  assert.deepEqual([formatos[0].tipoId, tipos.length], [null, 0]);
  await assert.rejects(cambiarTipoPlantilla(otra, carta.id, null), /ya no está/, "otra firma no la cambia");
});

test("las cartas de trabajo de ejemplo nacen con el tipo «Cartas laborales»", conBase, async () => {
  assert.equal((await agregarCartasDeEjemplo(otra, ana)).length, 3);
  const plantillas = await plantillasDeFirma(otra);
  assert.deepEqual([...new Set(plantillas.map((p) => p.tipo))], ["Cartas laborales"]);
});
