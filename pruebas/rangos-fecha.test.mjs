import assert from "node:assert/strict";
import { test } from "node:test";
import { rangoDe } from "../lib/rangos-fecha.ts";

test("atajos de fechas: este mes, mes pasado, este año y año pasado", () => {
  assert.deepEqual(rangoDe("mes", "2026-12-22"), { desde: "2026-12-01", hasta: "2026-12-31" });
  assert.deepEqual(rangoDe("mes_pasado", "2026-12-22"), { desde: "2026-11-01", hasta: "2026-11-30" });
  assert.deepEqual(rangoDe("anio", "2026-12-22"), { desde: "2026-01-01", hasta: "2026-12-31" });
  assert.deepEqual(rangoDe("anio_pasado", "2026-12-22"), { desde: "2025-01-01", hasta: "2025-12-31" });
});

test("el mes pasado de enero es diciembre del año anterior, y febrero termina donde toca", () => {
  assert.deepEqual(rangoDe("mes_pasado", "2027-01-05"), { desde: "2026-12-01", hasta: "2026-12-31" });
  assert.deepEqual(rangoDe("mes_pasado", "2028-03-31"), { desde: "2028-02-01", hasta: "2028-02-29" });
});
