// Pendientes 10-dic · B: la nómina y las cartas salen con el logo y los datos del cliente.
import test from "node:test";
import assert from "node:assert/strict";
import { deflateSync, crc32 } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";
import ExcelJS from "exceljs";
import { imagenLegible, medidasImagen } from "../lib/imagenes-pdf.ts";
import { ajustar } from "../lib/membrete.ts";
import { aXlsx } from "../lib/exportar.ts";
import { docxDeParrafos } from "../lib/cartas-trabajo.ts";
import { llenarDocx, ponerMembrete } from "../lib/plantillas-word.ts";

function png(ancho, alto) {
  const trozo = (tipo, datos) => {
    const largo = Buffer.alloc(4); largo.writeUInt32BE(datos.length);
    const cuerpo = Buffer.concat([Buffer.from(tipo), datos]);
    const suma = Buffer.alloc(4); suma.writeUInt32BE(crc32(cuerpo));
    return Buffer.concat([largo, cuerpo, suma]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(ancho, 0); ihdr.writeUInt32BE(alto, 4); ihdr[8] = 8; ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), trozo("IHDR", ihdr), trozo("IDAT", deflateSync(Buffer.alloc(alto * (ancho * 3 + 1)))), trozo("IEND", Buffer.alloc(0))]));
}
const logo = { tipo: "image/png", bytes: png(300, 100), ancho: 300, alto: 100 };
const membrete = { logo, datos: ["Calle Uno & Dos", "Tel. 809-555-0000"] };

test("se leen las medidas del logo y se ajusta sin deformarlo", () => {
  assert.equal(imagenLegible("image/png", logo.bytes), true);
  assert.deepEqual(medidasImagen("image/png", logo.bytes), { ancho: 300, alto: 100 });
  assert.deepEqual(ajustar(logo, 150, 80), { ancho: 150, alto: 50 });
});

test("la carta lleva el logo y los datos arriba y sigue siendo un Word válido", () => {
  const base = llenarDocx(docxDeParrafos([{ texto: "Hola {{empleado}}" }]), { empleado: "Ana" }).bytes;
  const partes = unzipSync(ponerMembrete(base, membrete));
  const doc = strFromU8(partes["word/document.xml"]);
  assert.ok(partes["word/media/membrete.png"]);
  assert.match(strFromU8(partes["word/_rels/document.xml.rels"]), /Id="rIdMembrete"[^>]*media\/membrete\.png"\/><\/Relationships>/);
  assert.match(strFromU8(partes["[Content_Types].xml"]), /Extension="png"/);
  assert.ok(doc.indexOf("r:embed") < doc.indexOf("Hola"));
  assert.match(doc, /Calle Uno &amp; Dos/);
});

test("sin logo ni datos el Word no cambia", () => {
  const base = docxDeParrafos([{ texto: "Hola" }]);
  assert.equal(ponerMembrete(base, { logo: null, datos: [] }), base);
});

test("el Excel lleva el logo y los datos del cliente", async () => {
  const libro = new ExcelJS.Workbook();
  await libro.xlsx.load(await aXlsx({ titulo: "Nómina", empresa: "Salón Rosa", detalle: "d", generado: "g", columnas: [{ titulo: "A" }], filas: [["x"]], membrete }));
  const hoja = libro.worksheets[0];
  assert.equal(hoja.getImages().length, 1);
  assert.equal(hoja.getCell("A5").value, "Salón Rosa");
  assert.equal(hoja.getCell("A6").value, "Calle Uno & Dos");
});
