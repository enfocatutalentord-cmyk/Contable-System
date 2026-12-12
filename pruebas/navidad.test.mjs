// Formatos de Patricia, entrega 2: salario de Navidad de todos los empleados (arts. 219 a 222).
import assert from "node:assert/strict";
import { test } from "node:test";
import { calcularNavidad, leerNavidad, tablaNavidad } from "../lib/navidad.ts";

const formulario = (personas, extra = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ anio: "2026", n: String(personas.length), ...extra })) fd.set(k, v);
  personas.forEach((p, i) => Object.entries({ incluir: "on", ...p }).forEach(([k, v]) => v !== null && fd.set(`p${i}_${k}`, v)));
  return fd;
};
const calcular = (personas, extra) => { const e = leerNavidad(formulario(personas, extra)); assert.equal(typeof e, "object", String(e)); return calcularNavidad(e); };

test("el año completo da un sueldo; quien entró o salió, su parte", () => {
  const r = calcular([
    { nombre: "Ana", sueldo: "30,000.00", ingreso: "2020-03-01" },
    { nombre: "Beto", sueldo: "24,000", ingreso: "2026-07-01" },
    { nombre: "Cira", sueldo: "24000", ingreso: "2025-01-01", salida: "2026-03-31" },
    { nombre: "Dan", sueldo: "30000", ingreso: "2026-12-16" },
  ]);
  assert.deepEqual(r.filas.map((f) => f.monto), [3000000n, 1200000n, 600000n, 133333n]);
  assert.deepEqual(r.filas.map((f) => f.tiempo), ["12 meses", "6 meses", "3 meses", "16 días"]);
  assert.equal(r.total, 4933333n);
  assert.ok(r.advertencias.some((a) => a.startsWith("Cira: salió")));
});

test("lo devengado manda sobre el sueldo y el tope es de cinco salarios mínimos", () => {
  const r = calcular([{ nombre: "Eva", sueldo: "10000", devengado: "150,000.00" }, { nombre: "Fe", sueldo: "200000", ingreso: "2020-01-01" }], { minimo: "20000" });
  assert.deepEqual(r.filas.map((f) => [f.monto, f.estimado, f.topado]), [[1250000n, false, false], [10000000n, true, true]]);
});

test("solo cuenta las filas marcadas y dice qué falta", () => {
  assert.equal(calcular([{ nombre: "Ana", sueldo: "1200" }, { nombre: "No", sueldo: "1200", incluir: null }]).filas.length, 1);
  assert.match(leerNavidad(formulario([{ nombre: "Ana" }])), /escribe el sueldo/);
  assert.match(leerNavidad(formulario([{ nombre: "Ana", sueldo: "abc" }])), /no es válido/);
  assert.match(leerNavidad(formulario([{ nombre: "Ana", sueldo: "1", salida: "2025-05-05" }])), /no corresponde a 2026/);
  assert.match(leerNavidad(formulario([{ nombre: "Ana", sueldo: "1", ingreso: "2027-01-01" }])), /después de 2026/);
  assert.match(leerNavidad(formulario([])), /al menos un empleado/);
});

test("la hoja lleva el total y la columna de firma", () => {
  const e = leerNavidad(formulario([{ nombre: "Ana", sueldo: "30000" }]));
  const t = tablaNavidad(e, calcularNavidad(e), "Cliente SRL", "hoy");
  assert.equal(t.columnas.at(-1).titulo, "Recibido conforme");
  assert.equal(t.totales[6], "30000.00");
});
