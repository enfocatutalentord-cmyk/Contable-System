// El historial de cambios se lee en palabras: lo guardado como grupo de campos o lista no sale como «[object Object]».
import assert from "node:assert/strict";
import { test } from "node:test";
import { describir, TABLAS } from "../lib/auditoria.ts";

const cambio = (accion, antes, despues, tabla = "analisis_datos") => ({ id: 1, tabla, registro_id: null, padre_id: null, accion, antes, despues, fecha: new Date(), usuario: null });

test("un grupo de campos se muestra campo por campo, sin los vacíos", () => {
  const [linea] = describir(cambio("insert", null, { datos: { ingresos: "1500.00", costo_ventas: "", nota: "Primer año" } }));
  assert.equal(linea, "datos: ingresos: 1500.00; Nota: Primer año");
});

test("al modificar se ve lo que había y lo que quedó; las listas van separadas por comas y los textos largos se cortan", () => {
  const [linea] = describir(cambio("update", { servicios: ["606", "607"] }, { servicios: ["606"] }));
  assert.equal(linea, "servicios: 606, 607 → 606");
  const [larga] = describir(cambio("insert", null, { datos: { nota: "x".repeat(500) } }));
  assert.ok(larga.length < 230 && larga.endsWith("…"));
  assert.deepEqual(describir(cambio("update", { datos: {} }, { datos: { a: null } })), ["datos: — → —"]);
});

test("las tablas que guardan historial tienen su nombre en español", () => {
  for (const t of ["analisis_datos", "facturas_subidas", "tramites", "propuestas", "salidas"]) assert.ok(TABLAS[t], t);
});
