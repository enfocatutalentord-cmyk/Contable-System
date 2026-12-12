// Ajustes del 11-dic-2026: la lista de pendientes.
import assert from "node:assert/strict";
import { test } from "node:test";
import { resumir } from "../lib/alertas-resumen.ts";
import { claveDe, grupoDePendiente, paraHoy } from "../lib/pendientes-reglas.ts";

const a = (x) => ({ tipo: "tramite", nivel: "aviso", texto: "Trámite «X» vence el plazo el 20/12/2026 (faltan 3 días)", enlace: "/t/1", orden: "2026-12-20", clienteId: "c", cliente: "C", ...x });

test("un pendiente terminado sigue siendo el mismo al pasar los días, y cambia con el mes", () => {
  assert.equal(claveDe(a({})), claveDe(a({ texto: "Trámite «X» venció sin respuesta el 20/12/2026" })));
  assert.equal(claveDe(a({})), claveDe(a({ texto: "Trámite «X» vence hoy", orden: "2026-12-21" })));
  assert.notEqual(claveDe(a({})), claveDe(a({ orden: "2027-01-02" })));
  assert.notEqual(claveDe(a({})), claveDe(a({ clienteId: "d" })));
});

test("el ícono cuenta solo lo de hoy y lo vencido", () => {
  assert.equal(paraHoy(a({}), "2026-12-17"), false);
  assert.equal(paraHoy(a({}), "2026-12-20"), true);
  assert.equal(paraHoy(a({ nivel: "urgente" }), "2026-12-01"), true);
  assert.equal(paraHoy(a({ tipo: "formalizacion", orden: "2026-12-01" }), "2026-12-17"), false);
  const r = resumir([a({}), a({ orden: "2026-12-17" })], "2026-12-17");
  assert.equal(r.pendientes.total, 1);
});

test("cada tipo cae en su grupo", () => {
  assert.equal(grupoDePendiente("solicitud"), "tramites");
  assert.equal(grupoDePendiente("documentos"), "pedir");
  assert.equal(grupoDePendiente("algo_nuevo"), "otros");
});
