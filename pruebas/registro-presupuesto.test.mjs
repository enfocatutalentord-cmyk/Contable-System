// Correcciones del 12-dic, puntos 4 y 13: el plan de cuotas con frecuencia y aprobación, el ahorro programado y lo comprometido por mes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { alMes, fechaCuota, planDeCuotas } from "../lib/cuotas.ts";
import { fechaLiquidacion } from "../lib/presupuesto-metas.ts";

test("cada frecuencia pone sus fechas, y la última cuota lleva el resto", () => {
  assert.deepEqual([0, 1, 2].map((n) => fechaCuota("2026-12-28", n, "semanal")), ["2026-12-28", "2027-01-04", "2027-01-11"]);
  assert.deepEqual(fechaCuota("2026-12-20", 1, "quincenal"), "2027-01-05");
  const q = (primera) => [0, 1, 2, 3, 4, 5].map((n) => fechaCuota(primera, n, "quincenal"));
  assert.deepEqual(q("2027-01-15"), ["2027-01-15", "2027-01-30", "2027-02-15", "2027-02-28", "2027-03-15", "2027-03-30"]);
  assert.deepEqual(q("2027-01-30").slice(0, 3), ["2027-01-30", "2027-02-15", "2027-02-28"]);
  assert.deepEqual(q("2027-02-28").slice(0, 3), ["2027-02-28", "2027-03-15", "2027-03-30"]);
  assert.deepEqual(q("2027-01-01").slice(0, 3), ["2027-01-01", "2027-01-16", "2027-02-01"]);
  assert.deepEqual(q("2027-01-31").slice(0, 3), ["2027-01-31", "2027-02-16", "2027-02-28"]);
  assert.deepEqual([fechaCuota("2026-11-30", 1, "trimestral"), fechaCuota("2028-02-29", 1, "anual")], ["2027-02-28", "2029-02-28"]);
  assert.deepEqual(planDeCuotas("2027-01-15", 1000n, 300n, "mensual").map((c) => [c.fecha, c.monto]),
    [["2027-01-15", 300n], ["2027-02-15", 300n], ["2027-03-15", 300n], ["2027-04-15", 100n]]);
  assert.deepEqual(planDeCuotas(null, 1000n, 300n), []);
  assert.deepEqual([alMes(1200n, "anual"), alMes(300n, "trimestral"), alMes(100n, "quincenal"), alMes(1200n, "semanal")], [100n, 100n, 200n, 5200n]);
  assert.equal(fechaLiquidacion(1000n, 250n, "2026-12-13", "trimestral"), "2027-12");
});
