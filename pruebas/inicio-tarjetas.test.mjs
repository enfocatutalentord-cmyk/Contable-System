import { test } from "node:test";
import assert from "node:assert/strict";
import { listaDe, saludoDe, tarjetasDe } from "../lib/inicio-tarjetas.ts";

const p = (tipo, orden, nivel = "aviso", texto = tipo) => ({ tipo, nivel, texto, orden, enlace: "/x", clienteId: "1", cliente: "Cliente" });

test("las tarjetas cuentan por clase y marcan lo de hoy y lo vencido", () => {
  const lista = [p("cobro", "2026-12-10"), p("cobro", "2026-12-20"), p("declaracion", "2026-12-20", "urgente")];
  const t = Object.fromEntries(tarjetasDe(lista, "2026-12-12").map((x) => [x.clave, x]));
  assert.equal(t.hoy.total, 2);
  assert.deepEqual([t.cobros.total, t.cobros.detalle, t.cobros.atencion], [2, "1 para hoy o vencido", true]);
  assert.deepEqual([t.agenda.total, t.agenda.detalle, t.agenda.atencion], [0, "Sin nada agendado", false]);
  assert.equal(t.otros, undefined);
  assert.equal(listaDe("impuestos", lista, "2026-12-12").length, 1);
});

test("el saludo usa la hora de República Dominicana", () => {
  assert.deepEqual(saludoDe(new Date("2026-12-12T18:00:00Z"), "Ana María Pérez"), { fecha: "Sábado, 12 de diciembre", saludo: "Buenas tardes, Ana" });
  assert.equal(saludoDe(new Date("2026-12-12T13:00:00Z"), "Ana").saludo, "Buenos días, Ana");
});
