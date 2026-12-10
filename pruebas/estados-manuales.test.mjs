// Pendientes 10-dic · D: estados financieros con todos los montos escritos a mano.
import test from "node:test";
import assert from "node:assert/strict";
import { armarEstados, leerMontos, tablaEstados } from "../lib/estados-manuales.ts";

const form = (o) => { const fd = new FormData(); for (const [k, v] of Object.entries(o)) fd.set(k, v); return fd; };
const montos = leerMontos(form({ ingresos: "1,000,000", costo: "400,000", gastos_personal: "200,000", gastos_generales: "100,000", financieros: "10,000", isr: "78,300",
  efectivo: "500,000", cxc: "161,700", activos_fijos: "250,000", cxp: "100,000", capital: "500,000", acumulados: "-900000" }));

test("se leen los montos y solo los resultados anteriores pueden ser negativos", () => {
  assert.equal(montos.ingresos, "1000000.00");
  assert.equal(montos.acumulados, "-900000.00");
  assert.match(leerMontos(form({ efectivo: "-1" })), /no puede ser negativo/);
  assert.match(leerMontos(form({ ingresos: "mucho" })), /no es válido/);
});

test("suma la utilidad y dice por cuánto no cuadra", () => {
  const e = armarEstados(montos);
  assert.equal(e.neta, 21170000n);
  assert.equal(e.activos, 91170000n);
  assert.equal(e.diferencia, 91170000n - (10000000n + 50000000n - 90000000n + 21170000n));
});

test("cuando cuadra, el documento trae los dos estados y las notas", () => {
  const cuadrado = { ...montos, acumulados: "100000.00" };
  assert.equal(armarEstados(cuadrado).diferencia, 0n);
  const t = tablaEstados(cuadrado, { desde: "2025-01-01", hasta: "2025-12-31", empresa: "Salón Rosa", notas: "Una nota", preparadoPor: "Ana", generado: "hoy" });
  const textos = t.filas.map((f) => f[0]);
  assert.ok(textos.some((x) => x.startsWith("Estado de resultados")));
  assert.ok(textos.some((x) => x.startsWith("Estado de situación")));
  assert.ok(textos.includes("Una nota"));
  assert.equal(t.filas.find((f) => f[0] === "Total pasivos y patrimonio")[1], "911700.00");
});
