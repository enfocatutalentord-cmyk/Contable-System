// Formatos de Patricia, entrega 4: estados financieros y dictamen.
import assert from "node:assert/strict";
import { test } from "node:test";
import { strFromU8, unzipSync } from "fflate";
import { armarAnio, cifrasDe, flujoDe, leerInforme, patrimonioDe, revisar } from "../lib/informe-financiero.ts";
import { dictamenDocx, estadosDocx } from "../lib/informe-word.ts";

// Dos años que cuadran: utilidad 2025 = 100, aporte 50, dividendos 30, reserva 5, depreciación 20.
const ANTES = { efectivo: "200", ppe: "300", proveedores: "100", capital: "300", acumulados: "60", ingresos: "90", gastos_generales: "50" };
const ACTUAL = {
  efectivo: "330", cxc: "90", ppe: "330", proveedores: "150", prestamos_lp: "80", capital: "350", reserva: "5", acumulados: "65",
  ingresos: "400", costo: "200", gastos_generales: "80", depreciacion: "20", aportes: "50", dividendos: "30", a_reserva: "5",
};
const informe = (a = ACTUAL, b = ANTES, extra = {}) => {
  const fd = new FormData();
  for (const [k, v] of Object.entries(a)) fd.set(`a_${k}`, v);
  for (const [k, v] of Object.entries(b)) fd.set(`b_${k}`, v);
  for (const [k, v] of Object.entries(extra)) fd.set(k, v);
  const i = leerInforme(fd);
  assert.equal(typeof i, "object", String(i));
  return i;
};
const CLIENTE = { nombre: "Cliente <Uno> SRL", rnc: "1-30-00005-1", direccion: "Calle 1", ciudad: "Verón", actividad: "Servicios", constituida: "01/01/2020", socios: [{ nombre: "Ana", porcentaje: "100" }], capital: "350.00" };
const texto = (bytes) => strFromU8(unzipSync(bytes)["word/document.xml"]);

test("los dos años cuadran: situación, patrimonio y flujo", () => {
  const i = informe();
  const a = armarAnio(i.a), b = armarAnio(i.b);
  assert.deepEqual([a.neta, b.neta, a.diferencia, b.diferencia], [10000n, 4000n, 0n, 0n]);
  assert.ok(patrimonioDe(a, b).cuadra);
  const f = flujoDe(a, b);
  assert.ok(f.cuadra);
  assert.equal(f.filas.at(-1).monto, 33000n);
  assert.deepEqual(revisar(i), []);
  assert.equal(cifrasDe(i, "2025-12-31").length, 2);
});

test("dice lo que no cuadra y no deja pasar montos malos", () => {
  assert.match(revisar(informe({ ...ACTUAL, efectivo: "331" }))[0], /no cuadra por RD\$1\.00/);
  assert.ok(revisar(informe({ ...ACTUAL, aportes: "0" })).some((x) => /patrimonio/.test(x)));
  const fd = new FormData(); fd.set("a_cxc", "-5");
  assert.match(leerInforme(fd), /no puede ser negativo/);
  assert.deepEqual(revisar(informe({}, {})), ["Escribe los montos del año."]);
});

test("los documentos de Word llevan los datos, escapados, y el dictamen sigue el tipo de opinión", () => {
  const estados = texto(estadosDocx(informe(), CLIENTE, "2025-12-31"));
  for (const x of ["Cliente &lt;Uno&gt; SRL", "Estado de Flujos de Efectivo", "Notas a los Estados Financieros", "Razón corriente", "TOTAL ACTIVOS"]) assert.ok(estados.includes(x), x);
  const firma = { nombre: "Empire Tax'N Legal SRL", rnc: "133-09734-6" };
  const favorable = texto(dictamenDocx(informe(), CLIENTE, "2025-12-31", firma));
  assert.ok(favorable.includes("presentan razonablemente") && favorable.includes("[Nombre del socio del encargo]") && !favorable.includes("Párrafo de énfasis"));
  const adversa = texto(dictamenDocx(informe(ACTUAL, ANTES, { opinion: "desfavorable", enfasis: "Hay un litigio.", socio: "Ana Pérez" }), CLIENTE, "2025-12-31", firma));
  assert.ok(adversa.includes("no presentan razonablemente") && adversa.includes("Hay un litigio.") && adversa.includes("Lic. Ana Pérez, CPA"));
});
