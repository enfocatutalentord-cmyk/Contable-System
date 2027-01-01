// Fase 2, entrega 12: nombres normales de los datos y el Word convertido a PDF.
import assert from "node:assert/strict";
import { test } from "node:test";
import { docxDeParrafos } from "../lib/cartas-trabajo.ts";
import { formatosDe } from "../lib/formatos-empresa.ts";
import { armarMenus } from "../lib/menu.ts";
import { nombreDeCampo } from "../lib/nombres-campos.ts";
import { docDeWord } from "../lib/word-pdf.ts";

const textos = (n) => (Array.isArray(n) ? n.flatMap(textos) : typeof n === "string" ? [n] : n && typeof n === "object" ? Object.values(n).flatMap(textos) : []);

test("los datos se piden con nombres normales, nunca con códigos", () => {
  assert.equal(nombreDeCampo("mes_del_acto"), "Mes del acto");
  assert.equal(nombreDeCampo("socio_1"), "Socio 1");
  assert.equal(nombreDeCampo("direccion"), "Dirección");
  assert.equal(nombreDeCampo("cedula_firmante"), "Cédula firmante");
  assert.equal(nombreDeCampo("anio_en_letras"), "Año en letras");
});

test("un párrafo centrado en negrita sale así, y las casillas se ven", () => {
  const doc = docDeWord(docxDeParrafos([{ texto: "Título ☐", negrita: true, alinear: "center", tam: 14 }, { texto: "Línea", alinear: "left" }]));
  const [titulo, linea] = doc.content;
  assert.equal(titulo.alignment, "center");
  assert.equal(titulo.text[0].bold, true);
  assert.equal(titulo.text[0].fontSize, 14);
  assert.equal(titulo.text[0].text, "Título [ ]");
  assert.equal(linea.alignment, "left");
});

test("todos los formatos de la firma se convierten, con su texto y sin caracteres perdidos", () => {
  for (const g of ["documentos", "cartas", "empire"]) {
    for (const f of formatosDe(g)) {
      const doc = docDeWord(f.bytes());
      const t = textos(doc.content).join(" ");
      assert.ok(t.length > 100, f.nombre);
      assert.ok(!/(^| )\?(?=[A-ZÁÉÍÓÚ])/.test(t), `${f.nombre} tiene un carácter que no se dibuja`);
    }
  }
});

test("el menú de Documentos: generar, plantillas (solo administradoras) y firma digital", () => {
  const base = { firmaId: "f", empresaId: null, crearClientes: false, auditoria: false, pestanas: null, propias: [], pestanasPropia: false };
  const de = (admin) => armarMenus({ ...base, admin }).find((s) => s.clave === "documentos").grupos[0].enlaces.map((x) => x.nombre);
  assert.deepEqual(de(true), ["Generar documento", "Plantillas", "Firma digital"]);
  assert.deepEqual(de(false), ["Generar documento", "Firma digital"]);
});
