// Formatos de Patricia, entrega 5: documentos de empresa y cartas sin datos de terceros.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { formatosDe } from "../lib/formatos-empresa.ts";
import { leerEspacios, llenarDocx } from "../lib/plantillas-word.ts";

const todos = [...formatosDe("documentos"), ...formatosDe("cartas"), ...formatosDe("empire")];
const texto = (b) => Object.entries(unzipSync(b)).filter(([n]) => n.endsWith(".xml")).map(([, x]) => strFromU8(x)).join(" ").replace(/<[^>]+>/g, " ");

test("son 23 y ninguno trae cédulas, RNC ni correos de nadie", () => {
  assert.equal(todos.length, 23);
  for (const f of todos) {
    const malos = (texto(f.bytes()).match(/\b\d{3}-\d{7}-\d\b|\b\d-\d\d-\d{5}-\d\b|\b[\w.]+@[\w.]+\.[a-z]+\b/g) ?? []).filter((x) => /[1-9]|@/.test(x) && !/empiretaxnlegal@gmail\.com|^1-?33-?09734|133-09734-6/.test(x));
    assert.deepEqual(malos, [], f.nombre);
  }
});

test("los datos del cliente se llenan y los de terceros quedan para escribir", () => {
  for (const f of todos) {
    const campos = leerEspacios(f.bytes());
    assert.ok(campos.some((c) => c.startsWith("nombre_empresa")), f.nombre);
    const r = llenarDocx(f.bytes(), { nombre_empresa: "Muestra SRL", nombre_empresa_sin_tipo: "Muestra" });
    assert.ok(texto(r.bytes).includes("Muestra"), f.nombre);
    assert.ok(r.sinValor.length > 0, f.nombre);
  }
});
