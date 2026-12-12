import { test } from "node:test";
import assert from "node:assert/strict";
import { listaDe, saludoDe, tarjetasDe } from "../lib/inicio-tarjetas.ts";

const p = (tipo, orden, nivel = "aviso", texto = tipo) => ({ tipo, nivel, texto, orden, enlace: "/x", clienteId: "1", cliente: "Cliente" });

test("solo salen las tarjetas de lo que es para hoy o está vencido", () => {
  const lista = [p("cobro", "2026-12-10"), p("cobro", "2026-12-20"), p("declaracion", "2026-12-20", "urgente"), p("contrato", "2026-12-30")];
  assert.deepEqual(tarjetasDe(lista, "2026-12-12").map((t) => [t.clave, t.total]), [["cobros", 1], ["impuestos", 1]]);
  assert.equal(listaDe("cobros", lista, "2026-12-12").length, 1);
  assert.equal(listaDe("despues", lista, "2026-12-12").length, 2);
  assert.deepEqual(tarjetasDe([], "2026-12-12"), []);
});

test("el saludo usa la hora de República Dominicana", () => {
  assert.deepEqual(saludoDe(new Date("2026-12-12T18:00:00Z"), "Ana María Pérez"), { fecha: "Sábado, 12 de diciembre", saludo: "Buenas tardes, Ana" });
  assert.equal(saludoDe(new Date("2026-12-12T13:00:00Z"), "Ana").saludo, "Buenos días, Ana");
});
